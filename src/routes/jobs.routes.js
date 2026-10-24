import { Router } from "express";
import { requireAccessToken } from "../middleware/auth.middleware.js";
import { listJobs, syncJobs } from "../controllers/jobs.controller.js";

const router = Router();

router.use(requireAccessToken);
router.get("/", listJobs);
router.post("/sync", syncJobs);

export default router;
