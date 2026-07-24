import mongoose from "mongoose";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
const userSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
    },
    username: {
      type: String,
      required: true,
      unique: true,
    },
    password: {
      type: String,
      required: false, // Made optional for Google OAuth users
    },
    // Google OAuth fields
    googleId: {
      type: String,
      required: false, // Optional, only for Google-authenticated users
      unique: true, // Ensure no duplicate Google accounts
      sparse: true, // Allows multiple null values for non-Google users
    },
    provider: {
      type: String,
      enum: ["local", "google"],
      default: "local", // Default to local (email/password) authentication
    },
    role: {
      type: String,
      enum: ["job seeker", "recruiter", "pending"],
      default: "pending",
    },
    // Without this field Mongoose strict mode silently drops the write in
    // AccessAndRefreshTokens, making refresh and logout-invalidation impossible.
    refreshToken: {
      type: String,
    },
  },
  { timestamps: true },
);
// Mongoose 9 middleware is promise-based: it no longer passes `next`, so calling
// it throws "next is not a function" and every save fails. An async hook simply
// resolves when it returns.
userSchema.pre("save", async function () {
  // Only hash the password if it changed and exists (Google users have none).
  if (!this.isModified("password") || !this.password) return;
  this.password = await bcrypt.hash(this.password, 10);
});
userSchema.methods.checkPassword = async function (password) {
  // Return false if user has no password (Google user)
  if (!this.password) return false;
  return await bcrypt.compare(password, this.password);
};

userSchema.methods.generateAccessToken = function () {
  return jwt.sign(
    {
      _id: this._id,
      email: this.email,
      username: this.username,
    },
    process.env.ACCESS_TOKEN_SECRET,
    {
      expiresIn: process.env.ACCESS_TOKEN_EXPIRY,
    },
  );
};
userSchema.methods.generateRefreshToken = function () {
  return jwt.sign(
    {
      _id: this._id,
      email: this.email,
      username: this.username,
    },
    process.env.REFRESH_TOKEN_SECRET,
    {
      expiresIn: process.env.REFRESH_TOKEN_EXPIRY,
    },
  );
};

export const User = mongoose.model("User", userSchema);
