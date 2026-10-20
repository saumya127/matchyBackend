import mongoose from "mongoose";

const resumeSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    storageKey: {
      type: String,
      required: true,
      unique: true,
    },
    contentType: {
      type: String,
      default: "application/x-tex",
    },
    sizeBytes: {
      type: Number,
      required: true,
      min: 1,
    },
    isActive: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  { timestamps: true },
);

resumeSchema.index({ userId: 1, createdAt: -1 });

export const Resume = mongoose.model("Resume", resumeSchema);
