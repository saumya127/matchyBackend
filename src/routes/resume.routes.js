import { Router } from "express";
import { requireAccessToken } from "../middleware/auth.middleware.js";
import { ResumeController } from "../controllers/resume.controller.js";

export class ResumeRoutes {
  constructor(controller = new ResumeController()) {
    this.controller = controller;
  }

  createRouter() {
    const router = Router();
    router.use(requireAccessToken);
    router.get("/", (request, response) => this.controller.list(request, response));
    router.post("/", (request, response) => this.controller.upload(request, response));
    router.post("/compile", (request, response) => this.controller.compile(request, response));
    router.get("/:resumeId", (request, response) => this.controller.getContent(request, response));
    router.put("/:resumeId", (request, response) => this.controller.update(request, response));
    router.delete("/:resumeId", (request, response) => this.controller.remove(request, response));
    return router;
  }
}

export default new ResumeRoutes().createRouter();
