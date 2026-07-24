import { job_seeker } from "../models/job_seeker.model.js";
import { recruiter } from "../models/recruiter.model.js";
import { User } from "../models/user.model.js";
import { APIError } from "../utils/APIerror.js";
import { APIresponse } from "../utils/APIresponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { normalizeSkillsArray, calculateSkillMatch } from "../utils/skillNormalizer.js";
import { generateContent, embedContent } from "../utils/gemini.js";
import {
  calculateFinalScore,
  getRecommendation,
  calculateSkillMatchPercentage,
  meetsMinimumCriteria
} from "../utils/candidateScoring.js";

import dotenv from "dotenv";
dotenv.config();

// See job_seeker.controller.js: Gemini's free tier allows 20 generate_content
// calls per DAY, so an unbounded fan-out here would exhaust the quota in one
// search and break resume upload for everyone.
const AI_RANKING_LIMIT = Number(process.env.AI_RANKING_LIMIT) || 3;

async function getEmbedding(text, isQuery = false) {
  const response = await embedContent({
    contents: text,
    config: {
      taskType: isQuery ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT",
      outputDimensionality: 768,
    },
  });
  return response.embeddings[0].values;
}

async function getAICandidateRanking(candidateSkills, recruiterSkills, jobTitle, candidateATS) {
  try {
    const prompt = `
      You are an expert HR recruiter. Evaluate the compatibility between a candidate and a job.
      
      Candidate Skills: ${candidateSkills.join(', ')}
      Recruiter Required Skills: ${recruiterSkills.join(', ')}
      Job Title: ${jobTitle}
      Candidate ATS Score: ${candidateATS}
      
      Provide a JSON response with:
      1. overall_score: A number from 0-100 representing overall compatibility
      2. strengths: Array of key strengths the candidate has for this role
      3. missing_skills: Array of critical skills the candidate is missing
      4. explanation: A brief explanation (max 2 sentences) of why this is a good or bad match
      
      Return ONLY valid JSON, no additional text.
    `;

    const response = await generateContent({
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      },
    });

    return JSON.parse(response.text);
  } catch (error) {
    return null;
  }
}


const search_employees = asyncHandler(async (req, res) => {
  const { skills_req, company_name, job_title, experience_required, job_description } = req.body;

  // Validate required fields
  if (!skills_req || !Array.isArray(skills_req) || skills_req.length === 0) {
    throw new APIError(
      400,
      "Please provide required skills for this job opening.",
    );
  }

  if (!company_name || !job_title) {
    throw new APIError(
      400,
      "Please provide company name and job title for this job opening.",
    );
  }

  const normalizedSkills = normalizeSkillsArray(skills_req); //(node.js, Node.JS => nodejs)
  const skillsString = normalizedSkills.join(", ");

  const documentVector = await getEmbedding(skillsString, false);

  const newJob = await recruiter
    .create({
      user_id: req.user._id,
      company_name: company_name,
      job_title: job_title,
      skills_req: normalizedSkills, 
      requirements_vector: documentVector,
      ...(experience_required && { experience_required }),
      ...(job_description && { job_description }),
    });
  const jobResponse = newJob.toObject();
  delete jobResponse.requirements_vector;

  const potentialCandidates = await job_seeker.aggregate([
    {
      $match: {
        skills: { $in: normalizedSkills }
      }
    },
    {
      $lookup: {
        from: "users",
        localField: "user_id",
        foreignField: "_id",
        as: "userDetails"
      }
    },
    {
      $unwind: "$userDetails"
    }
  ]);

  if (!potentialCandidates || potentialCandidates.length === 0) {
    return res.status(201).json(
      new APIresponse(
        201,
        "Job opening published but no matching candidates found.",
        {
          job: jobResponse,
          message: "No candidates found with matching skills."
        },
      ),
    );
  }

  const scoredCandidates = [];

  for (const candidate of potentialCandidates) {
    const candidateSkills = candidate.skills || [];
    
    const { matchedSkills, missingSkills } = calculateSkillMatch(
      candidateSkills,
      normalizedSkills
    );

    const skillMatchPercentage = calculateSkillMatchPercentage(
      matchedSkills.length,
      normalizedSkills.length
    );

    if (meetsMinimumCriteria(skillMatchPercentage, matchedSkills.length)) {
      const atsScore = candidate.atsScore || 0;
      const finalScore = calculateFinalScore(skillMatchPercentage, atsScore);
      const recommendation = getRecommendation(finalScore);

      scoredCandidates.push({
        username: candidate.userDetails.username,
        email: candidate.userDetails.email,
        skillMatchPercentage: skillMatchPercentage,
        finalScore: finalScore,
        recommendation: recommendation,
        // The AI step below reads these back off the object; omitting them
        // throws on candidate.matchedSkills.concat(...) for every match.
        matchedSkills: matchedSkills,
        missingSkills: missingSkills,
        atsScore: atsScore,
        resume: candidate.resume || null,
        aiScore: null,
        aiExplanation: null,
        aiStrengths: null,
        aiMissingSkills: null,
      });
    }
  }

  if (scoredCandidates.length === 0) {
    return res.status(201).json(
      new APIresponse(
        201,
        "Job opening published but no candidates meet minimum criteria.",
        {
          job: jobResponse,
          eligible_candidates: [],
          message: "No candidates meet the minimum matching criteria (50% match or 4+ skills)."
        },
      ),
    );
  }

  scoredCandidates.sort((a, b) => {
    if (b.finalScore !== a.finalScore) {
      return b.finalScore - a.finalScore;
    }
    if (b.skillMatchPercentage !== a.skillMatchPercentage) {
      return b.skillMatchPercentage - a.skillMatchPercentage;
    }
    return b.atsScore - a.atsScore;
  });

  const topCandidates = scoredCandidates.slice(0, AI_RANKING_LIMIT);

  // Scored concurrently: sequential Gemini calls made this endpoint take
  // 10-60s. A failed call leaves aiScore null and the card still renders.
  await Promise.all(
    topCandidates.map(async (candidate) => {
      const aiResult = await getAICandidateRanking(
        candidate.matchedSkills.concat(candidate.missingSkills),
        normalizedSkills,
        job_title,
        candidate.atsScore
      );

      if (aiResult) {
        candidate.aiScore = aiResult.overall_score;
        candidate.aiExplanation = aiResult.explanation;
        candidate.aiStrengths = aiResult.strengths;
        candidate.aiMissingSkills = aiResult.missing_skills;
      }
    })
  );

  // Rank by AI score where we have one, falling back to the weighted final
  // score so candidates whose AI call failed still sort sensibly.
  scoredCandidates.sort((a, b) => {
    const aRank = a.aiScore ?? a.finalScore;
    const bRank = b.aiScore ?? b.finalScore;
    if (bRank !== aRank) {
      return bRank - aRank;
    }
    return b.atsScore - a.atsScore;
  });

  return res.status(201).json(
    new APIresponse(
      201,
      "Job opening published and eligible candidates matched successfully based on skill compatibility and ATS score.",
      {
        job: jobResponse,
        totalMatches: scoredCandidates.length,
        requiredSkills: normalizedSkills,
        eligible_candidates: scoredCandidates
      },
    ),
  );
});

export { search_employees };