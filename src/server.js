import "dotenv/config";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import passport from "passport";
import { connectDatabase } from "./config/database.js";
import { configurePassport } from "./config/passport.js";
import healthRoutes from "./routes/health.routes.js";
import authRoutes from "./routes/auth.routes.js";
import llmRoutes from "./routes/llm.routes.js";
import resumeRoutes from "./routes/resume.routes.js";
import jobsRoutes from "./routes/jobs.routes.js";
import statsRoutes from "./routes/stats.routes.js";
import { jobSyncService } from "./services/job-sync.service.js";

const app = express();
const port = process.env.PORT || 3000;

app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());
app.use(cors({
  origin: (origin, callback) => {
    const allowedOrigins = [process.env.FRONTEND_URL, process.env.EXTENSION_URL].filter(Boolean);
    if (!origin || allowedOrigins.includes(origin) || origin.startsWith("chrome-extension://")) {
      return callback(null, true);
    }
    return callback(new Error("Origin is not allowed by CORS."));
  },
  credentials: true,
}));
app.use(passport.initialize());
configurePassport();
app.use("/health", healthRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/llm", llmRoutes);
app.use("/api/resumes", resumeRoutes);
app.use("/api/jobs", jobsRoutes);
app.use("/api/stats", statsRoutes);

export async function startServer() {
  await connectDatabase();
  const server = app.listen(port, () => console.log(`Backend listening on port ${port}`));
  jobSyncService.start();
  return server;
}

export default app;

if (process.env.NODE_ENV !== "test") {
  startServer().catch((error) => {
    console.error("Failed to start backend:", error);
    process.exitCode = 1;
  });
}
