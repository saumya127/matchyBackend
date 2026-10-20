import { Resume } from "../models/resume.model.js";

export class ResumeRepository {
  list(userId) {
    return Resume.find({ userId }).sort({ isActive: -1, createdAt: -1 });
  }

  findById(userId, resumeId) {
    return Resume.findOne({ _id: resumeId, userId });
  }

  deactivateAll(userId) {
    return Resume.updateMany({ userId, isActive: true }, { $set: { isActive: false } });
  }

  create(data) {
    return Resume.create(data);
  }

  updateById(userId, resumeId, data) {
    return Resume.findOneAndUpdate(
      { _id: resumeId, userId },
      { $set: data },
      { new: true, runValidators: true },
    );
  }

  deleteById(userId, resumeId) {
    return Resume.findOneAndDelete({ _id: resumeId, userId });
  }
}
