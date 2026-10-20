import { JobsService } from "../services/jobs.service.js";

const jobsService = new JobsService();

export async function listJobs(request, response) {
  const page = Number.parseInt(request.query.page, 10) || 1;
  const limit = Math.min(Number.parseInt(request.query.limit, 10) || 10, 50);
  if (page < 1) return response.status(400).json({ error: "Page must be at least 1." });

  try {
    return response.json(await jobsService.list({
      page,
      limit,
      jobType: request.query.jobType || "FullTime",
    }));
  } catch (error) {
    console.error("Jobs request failed:", error);
    return response.status(502).json({ error: error.message });
  }
}
