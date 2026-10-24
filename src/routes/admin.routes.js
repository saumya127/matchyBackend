import { Router } from "express";
import { syncJobs } from "../controllers/jobs.controller.js";
import { requireAdminSyncSecret } from "../middleware/admin-sync.middleware.js";

const router = Router();

router.post("/jobs/sync", requireAdminSyncSecret, syncJobs);

export default router;
