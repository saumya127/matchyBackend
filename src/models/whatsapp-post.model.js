import mongoose from "mongoose";

const whatsappPostSchema = new mongoose.Schema(
  {
    channelJid: {
      type: String,
      required: true,
    },
    channelName: String,
    messageId: {
      type: String,
      required: true,
    },
    text: String,
    postedAt: Date,
    status: {
      type: String,
      enum: ["saved", "ignored", "failed"],
      required: true,
    },
    extractedWith: {
      type: String,
      enum: ["llm", "rules"],
    },
    jobCount: {
      type: Number,
      default: 0,
    },
    newJobCount: {
      type: Number,
      default: 0,
    },
    attempts: {
      type: Number,
      default: 0,
    },
    reason: String,
    error: String,
  },
  { timestamps: true },
);

whatsappPostSchema.index({ channelJid: 1, messageId: 1 }, { unique: true });
whatsappPostSchema.index({ createdAt: -1 });

export const WhatsAppPost = mongoose.model("WhatsAppPost", whatsappPostSchema);
