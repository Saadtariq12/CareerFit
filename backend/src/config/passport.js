import passport from "passport";
import { Strategy as GoogleStrategy } from "passport-google-oauth20";
import { User } from "../models/user.model.js";
import dotenv from "dotenv";
dotenv.config();

if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
  passport.use(
    new GoogleStrategy(
      {
        clientID: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        callbackURL: `${process.env.BACKEND_URL}/auth/google/callback`,
      },
      async (accessToken, refreshToken, profile, done) => {
      try {
        const { id, emails, name, photos } = profile; // extracting user information from Google profile
        const email = emails[0].value;
        const googleId = id;
        const fullName = `${name.givenName} ${name.familyName}`;

        let user = await User.findOne({ googleId: googleId });
        if (user) {
          return done(null, user);
        }

        user = await User.findOne({ email: email }); //if user exists with local email

        if (user) {
          //user already exisyts, just link the google account to the existing user
          user.googleId = googleId;
          user.provider = "google";
          await user.save();
          return done(null, user);
        }

        const username = email.split("@")[0] + Math.floor(Math.random() * 1000); //to generate username from email (remove @domain.com)
        user = await User.create({
          email: email,
          username: username,
          password: null,
          googleId: googleId,
          provider: "google",
          role: "pending", 
        });

        return done(null, user);
      } catch (error) {
        console.error("Error in Google OAuth strategy:", error);
        return done(error, null);
      }
    }
  )
);

// Serialize user into session
// Stores user ID in session for subsequent requests
passport.serializeUser((user, done) => {
  done(null, user._id);
});

// Deserialize user from session
// Retrieves user from database using ID stored in session
passport.deserializeUser(async (id, done) => {
  try {
    const user = await User.findById(id);
    done(null, user);
  } catch (error) {
    done(error, null);
  }
});

}

export default passport;
