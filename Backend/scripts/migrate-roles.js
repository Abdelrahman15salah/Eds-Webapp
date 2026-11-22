// Usage: npm run migrate-roles
// One-off: converts the old single `role` field into the new `roles` array
// (and renames Lab to LabStaff). Safe to run more than once.
import dotenv from "dotenv";
dotenv.config();
import mongoose from "mongoose";

try {
  await mongoose.connect(process.env.MONGODB_URI);
  const users = mongoose.connection.collection("users");
  const res = await users.updateMany({ role: { $exists: true } }, [
    {
      $set: {
        roles: {
          $cond: [
            { $isArray: "$roles" },
            "$roles",
            [{ $cond: [{ $eq: ["$role", "Lab"] }, "LabStaff", "$role"] }],
          ],
        },
      },
    },
    { $unset: "role" },
  ]);
  console.log(`Migrated ${res.modifiedCount} user(s).`);
} finally {
  await mongoose.disconnect();
}
