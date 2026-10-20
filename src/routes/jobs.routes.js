import { Router } from "express";
import { requireAccessToken } from "../middleware/auth.middleware.js";
import { listJobs } from "../controllers/jobs.controller.js";

const router = Router();

router.use(requireAccessToken);
router.get("/", listJobs);

export default router;
