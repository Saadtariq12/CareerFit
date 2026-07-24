import passport from "../config/passport.js";
import { APIresponse } from "../utils/APIresponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { User } from "../models/user.model.js";

const isProduction = process.env.NODE_ENV === "production";

const refreshCookieOptions = {
  httpOnly: true,
  secure: isProduction,
  sameSite: isProduction ? "none" : "lax",
  maxAge: 7 * 24 * 60 * 60 * 1000,
  path: "/",
};

// The strategy is only registered when the Google credentials are present, so
// without this guard passport.authenticate() throws "Unknown authentication
// strategy" and the user sees a 500 instead of a usable message.
const isGoogleConfigured = () =>
  Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

const googleAuth = (req, res, next) => {
  if (!isGoogleConfigured()) {
    return res.redirect(
      `${process.env.FRONTEND_URL}/login?error=google_not_configured`,
    );
  }
  passport.authenticate("google", {
    scope: ["profile", "email"],
    session: false,
  })(req, res, next);
};

const googleAuthCallback = (req, res, next) => {
  if (!isGoogleConfigured()) {
    return res.redirect(
      `${process.env.FRONTEND_URL}/login?error=google_not_configured`,
    );
  }

  // The (err, user) callback has to be passport's own third argument. Passing
  // it as the third argument of the returned middleware hands it to Express as
  // `next`, so it never receives (err, user) and the flow silently breaks.
  passport.authenticate("google", { session: false }, async (err, user) => {
    try {
      if (err || !user) {
        return res.redirect(
          `${process.env.FRONTEND_URL}/login?error=google_auth_failed`,
        );
      }

      const accessToken = user.generateAccessToken();
      const refreshToken = user.generateRefreshToken();
      await User.findByIdAndUpdate(user._id, { refreshToken });

      // The refresh token is set as an httpOnly cookie rather than put in the
      // redirect URL: query params leak into browser history, referrer headers
      // and server logs.
      res.cookie("refreshToken", refreshToken, refreshCookieOptions);

      return res.redirect(
        `${process.env.FRONTEND_URL}/auth/callback?accessToken=${encodeURIComponent(
          accessToken,
        )}&userId=${user._id}`,
      );
    } catch (error) {
      console.error("Error in Google auth callback:", error);
      return res.redirect(
        `${process.env.FRONTEND_URL}/login?error=server_error`,
      );
    }
  })(req, res, next);
};

const getCurrentUser = asyncHandler(async (req, res) => {
  const user = req.user;

  // APIresponse is (status, message, data). These arguments were reversed here,
  // which put the user object in `message` and the string in `data` — the
  // frontend reads its payload from response.data.data.
  return res.status(200).json(
    new APIresponse(200, "User retrieved successfully.", {
      _id: user._id,
      username: user.username,
      email: user.email,
      role: user.role,
      provider: user.provider,
    }),
  );
});

export { googleAuth, googleAuthCallback, getCurrentUser };
