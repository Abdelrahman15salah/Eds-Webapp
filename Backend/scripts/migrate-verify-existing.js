// Usage: npm run migrate-verify
// One time, before turning on email verification: marks every account that already exists as verified,
// so nobody who registered earlier is locked out. New accounts must click the emailed link.
import dotenv from "dotenv";
dotenv.config();
import mongoose from "mongoose";
import { User } from "../src/models/User.model.js";

try {
  await mongoose.connect(process.env.MONGODB_URI);
  const res = await User.updateMany({ emailVerified: { $ne: true } }, { $set: { emailVerified: true } });
  console.log(`Marked ${res.modifiedCount} existing account(s) as verified.`);
} finally {
  await mongoose.disconnect();
}
