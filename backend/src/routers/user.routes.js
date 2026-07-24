import { Router } from "express";
import {
  login,
  registerUser,
  refreshAccessToken,
  choose_role,
  getCurrentUser,
  logoutUser,
} from "../controllers/user.controller.js";
import { verifyJWT } from "../middlewares/auth.middleware.js";
const router = Router();
router.route("/register").post(registerUser);
router.route("/login").post(login);
// Unprotected: the expired access token is exactly why this is being called.
// Authorisation comes from the httpOnly refresh cookie.
router.route("/refresh-token").post(refreshAccessToken);
router.route("/role").post(verifyJWT, choose_role);
router.route("/me").get(verifyJWT, getCurrentUser);
router.route("/logout").post(verifyJWT, logoutUser);
export default router;
