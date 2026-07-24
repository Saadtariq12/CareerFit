import { Router } from "express";
import { googleAuth, googleAuthCallback, getCurrentUser } from "../controllers/googleAuth.controller.js";
import { verifyJWT } from "../middlewares/auth.middleware.js";
import passport from "../config/passport.js";

const router = Router();
router.route("/google").get(googleAuth);
router.route("/google/callback").get(googleAuthCallback);
router.route("/me").get(verifyJWT, getCurrentUser); //to get current authenticated user (protected by JWT)
export default router;
