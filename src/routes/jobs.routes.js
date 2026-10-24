import { Router } from "express";
import { requireAccessToken } from "../middleware/auth.middleware.js";
import { listJobCategories, listJobs } from "../controllers/jobs.controller.js";

const router = Router();

router.use(requireAccessToken);
router.get("/", listJobs);
router.get("/categories", listJobCategories);

export default router;
