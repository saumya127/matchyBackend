import { randomUUID } from "node:crypto";
import { ResumeRepository } from "../repositories/resume.repository.js";
import { UploadThingResumeStorage } from "../services/resume-storage.service.js";
import { LatexCompiler } from "../services/latex-compiler.service.js";

const DEFAULT_MAX_RESUME_SIZE_BYTES = 1024 * 1024;

function getMaxResumeSize() {
  const configuredSize = Number.parseInt(process.env.MAX_RESUME_SIZE_BYTES, 10);
  return Number.isInteger(configuredSize) && configuredSize > 0
    ? configuredSize
    : DEFAULT_MAX_RESUME_SIZE_BYTES;
}

export class ResumeController {
  constructor({ repository = new ResumeRepository(), storage = null, compiler = new LatexCompiler() } = {}) {
    this.repository = repository;
    this.storage = storage;
    this.compiler = compiler;
  }

  getStorage() {
    if (!this.storage) this.storage = new UploadThingResumeStorage();
    return this.storage;
  }

  toPublic(resume) {
    return {
      id: resume.id,
      name: resume.name,
      contentType: resume.contentType,
      sizeBytes: resume.sizeBytes,
      isActive: resume.isActive,
      createdAt: resume.createdAt,
      updatedAt: resume.updatedAt,
    };
  }

  async list(request, response) {
    const resumes = await this.repository.list(request.user.id);
    return response.json({ resumes: resumes.map((resume) => this.toPublic(resume)) });
  }

  async upload(request, response) {
    const { name, content } = request.body || {};
    if (typeof content !== "string" || !content.trim()) {
      return response.status(400).json({ error: "Pure LaTeX resume content is required." });
    }
    const sizeBytes = Buffer.byteLength(content, "utf8");
    if (sizeBytes > getMaxResumeSize()) {
      return response.status(413).json({ error: `Resume must be smaller than ${Math.floor(getMaxResumeSize() / 1024)} KB.` });
    }

    let storageKey;
    try {
      const uploadedFile = await this.getStorage().upload(
        `resumes/${request.user.id}/${randomUUID()}`,
        content,
      );
      storageKey = uploadedFile.key;
      await this.repository.deactivateAll(request.user.id);
      const resume = await this.repository.create({
        userId: request.user.id,
        name: typeof name === "string" && name.trim() ? name.trim() : "Base resume",
        storageKey: uploadedFile.key,
        sizeBytes,
        isActive: true,
      });
      return response.status(201).json({ resume: this.toPublic(resume) });
    } catch (error) {
      if (storageKey) {
        try {
          await this.getStorage().destroy(storageKey);
        } catch (cleanupError) {
          console.error("Unable to clean up failed resume upload:", cleanupError);
        }
      }
      console.error("Resume upload failed:", error);
      return response.status(502).json({ error: error.message || "Resume storage upload failed." });
    }
  }

  async getContent(request, response) {
    const resume = await this.repository.findById(request.user.id, request.params.resumeId);
    if (!resume) return response.status(404).json({ error: "Resume not found." });
    try {
      return response.json({ resume: this.toPublic(resume), content: await this.getStorage().download(resume.storageKey) });
    } catch (error) {
      return response.status(502).json({ error: error.message });
    }
  }

  async compile(request, response) {
    try {
      const pdf = await this.compiler.compile(request.body?.latex);
      response.type("application/pdf").send(pdf);
    } catch (error) {
      response.status(error.statusCode || 502).send(error.message || "LaTeX compilation failed.");
    }
  }

  async update(request, response) {
    const { name, content } = request.body || {};
    const resume = await this.repository.findById(request.user.id, request.params.resumeId);
    if (!resume) return response.status(404).json({ error: "Resume not found." });
    if (typeof name !== "string" || !name.trim()) {
      return response.status(400).json({ error: "Resume name is required." });
    }
    if (typeof content !== "string" || !content.trim()) {
      return response.status(400).json({ error: "Pure LaTeX resume content is required." });
    }
    const sizeBytes = Buffer.byteLength(content, "utf8");
    if (sizeBytes > getMaxResumeSize()) {
      return response.status(413).json({ error: `Resume must be smaller than ${Math.floor(getMaxResumeSize() / 1024)} KB.` });
    }

    let newStorageKey;
    try {
      const uploadedFile = await this.getStorage().upload(
        `resumes/${request.user.id}/${randomUUID()}`,
        content,
      );
      newStorageKey = uploadedFile.key;
      const updatedResume = await this.repository.updateById(request.user.id, request.params.resumeId, {
        name: name.trim(),
        storageKey: newStorageKey,
        sizeBytes,
      });
      if (!updatedResume) throw new Error("Resume could not be updated.");
      try {
        await this.getStorage().destroy(resume.storageKey);
      } catch (cleanupError) {
        console.error("Unable to remove the previous resume file:", cleanupError);
      }
      return response.json({ resume: this.toPublic(updatedResume) });
    } catch (error) {
      if (newStorageKey) {
        try {
          await this.getStorage().destroy(newStorageKey);
        } catch (cleanupError) {
          console.error("Unable to clean up failed resume update:", cleanupError);
        }
      }
      console.error("Resume update failed:", error);
      return response.status(502).json({ error: error.message || "Resume storage update failed." });
    }
  }

  async remove(request, response) {
    const resume = await this.repository.deleteById(request.user.id, request.params.resumeId);
    if (!resume) return response.status(404).json({ error: "Resume not found." });
    try {
      await this.getStorage().destroy(resume.storageKey);
    } catch (error) {
      return response.status(502).json({ error: error.message });
    }
    return response.status(204).end();
  }
}
