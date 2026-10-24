import mongoose from "mongoose";

const issueReportSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    description: { type: String, required: true, trim: true, maxlength: 5000 },
  },
  { timestamps: true },
);

issueReportSchema.index({ createdAt: -1 });

export const IssueReport = mongoose.model("IssueReport", issueReportSchema);
