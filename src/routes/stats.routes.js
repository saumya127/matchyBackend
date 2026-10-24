import { Router } from "express";
import { recordPageView } from "../controllers/stats.controller.js";

const router = Router();

// Public on purpose: the footer counter runs before anyone signs in.
router.post("/page-views", recordPageView);

export default router;
