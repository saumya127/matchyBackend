import { Router } from "express";
import { createIssueReport } from "../controllers/issue-reports.controller.js";

const router = Router();

router.post("/", createIssueReport);

export default router;
