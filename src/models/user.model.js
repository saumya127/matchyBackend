import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    passwordHash: {
      type: String,
      required: false,
      select: false,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    providers: {
      type: [
        {
          type: String,
          enum: ["email", "google"],
        },
      ],
      required: true,
      validate: {
        validator: (providers) => providers.length > 0,
        message: "At least one authentication provider is required.",
      },
    },
    googleId: {
      type: String,
      sparse: true,
      unique: true,
    },
  },
  { timestamps: true },
);

userSchema.methods.toPublicJSON = function toPublicJSON() {
  return {
    id: this.id,
    email: this.email,
    name: this.name,
    providers: this.providers,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

export const User = mongoose.model("User", userSchema);
