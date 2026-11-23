import mongoose from "mongoose";

export const AUTH_TOKEN_TYPES = ["verify", "reset"];

// One-time links sent by email (verify an address, reset a password).
// Only a hash is stored, so a leaked database cannot be used to take over accounts.
const authTokenSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    type: { type: String, enum: AUTH_TOKEN_TYPES, required: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    usedAt: Date,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

authTokenSchema.index({ user: 1, type: 1 });
authTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 }); // Mongo removes expired rows

export const AuthToken = mongoose.model("AuthToken", authTokenSchema);
