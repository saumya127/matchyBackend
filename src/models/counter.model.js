import mongoose from "mongoose";

// One document per named counter, e.g. { _id: "page-views", count: 1284 }.
const counterSchema = new mongoose.Schema(
  {
    _id: {
      type: String,
      required: true,
    },
    count: {
      type: Number,
      default: 0,
    },
  },
  { versionKey: false, timestamps: { createdAt: false, updatedAt: true } },
);

export const Counter = mongoose.model("Counter", counterSchema);
