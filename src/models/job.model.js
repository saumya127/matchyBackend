import mongoose from "mongoose";

export const JOB_TYPES = Object.freeze(["full-time", "part-time", "internship", "contract"]);
export const WORK_TYPES = Object.freeze(["onsite", "remote", "hybrid"]);

const jobSourceSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
    },
    externalId: {
      type: String,
      required: true,
    },
  },
  { _id: false },
);

const jobSchema = new mongoose.Schema(
  {
    dedupeKey: {
      type: String,
      required: true,
      unique: true,
    },
    title: {
      type: String,
      trim: true,
      maxlength: 300,
    },
    company: {
      type: String,
      trim: true,
      maxlength: 200,
    },
    companyLogo: String,
    location: {
      type: String,
      trim: true,
      maxlength: 200,
    },
    experience: {
      type: String,
      trim: true,
      maxlength: 100,
    },
    salary: {
      type: String,
      trim: true,
      maxlength: 100,
    },
    jobType: {
      type: String,
      enum: JOB_TYPES,
    },
    workType: {
      type: String,
      enum: WORK_TYPES,
    },
    applyUrl: String,
    description: {
      type: String,
      maxlength: 10000,
    },
    postedAt: {
      type: Date,
      required: true,
    },
    lastSeenAt: {
      type: Date,
      required: true,
    },
    sources: [jobSourceSchema],
    // Fields of work, such as "developer" or "legal". A source tags its jobs, and tags from every source are kept.
    categories: [String],
  },
  { timestamps: true },
);

jobSchema.index({ postedAt: -1, _id: -1 });
jobSchema.index({ jobType: 1, postedAt: -1 });
jobSchema.index({ categories: 1, postedAt: -1 });

jobSchema.methods.toPublicJSON = function toPublicJSON() {
  return {
    id: this.id,
    title: this.title ?? null,
    company: this.company ?? null,
    companyLogo: this.companyLogo ?? null,
    location: this.location ?? null,
    experience: this.experience ?? null,
    salary: this.salary ?? null,
    jobType: this.jobType ?? null,
    workType: this.workType ?? null,
    applyUrl: this.applyUrl ?? null,
    description: this.description ?? null,
    postedAt: this.postedAt,
    sources: [...new Set((this.sources || []).map((source) => source.name))],
    categories: this.categories ?? [],
    createdAt: this.createdAt,
  };
};

export const Job = mongoose.model("Job", jobSchema);
