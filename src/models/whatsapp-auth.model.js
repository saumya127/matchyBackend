import mongoose from "mongoose";

// The WhatsApp login (linked-device keys). Anyone who can read this collection can read the linked WhatsApp account.
const whatsappAuthSchema = new mongoose.Schema(
  {
    _id: String,
    value: {
      type: String,
      required: true,
    },
  },
  { timestamps: true, collection: "whatsappauth" },
);

export const WhatsAppAuth = mongoose.model("WhatsAppAuth", whatsappAuthSchema);
