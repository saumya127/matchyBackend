import { JobsService } from "../services/jobs.service.js";
import { jobSyncService } from "../services/job-sync.service.js";
import { normalizeJobType } from "../services/job-normalizer.service.js";

const jobsService = new JobsService();

function queryText(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export async function listJobs(request, response) {
  const page = Number.parseInt(request.query.page, 10) || 1;
  const limit = Math.min(Math.max(Number.parseInt(request.query.limit, 10) || 10, 1), 50);
  if (page < 1) return response.status(400).json({ error: "Page must be at least 1." });

  const requestedJobType = queryText(request.query.jobType);
  const jobType = requestedJobType && normalizeJobType(requestedJobType);
  if (requestedJobType && !jobType) return response.status(400).json({ error: "Unknown job type." });

  try {
    return response.json(await jobsService.list({
      page,
      limit,
      jobType,
      source: queryText(request.query.source),
      category: queryText(request.query.category)?.toLowerCase(),
    }));
  } catch (error) {
    console.error("Jobs request failed:", error);
    return response.status(500).json({ error: "Unable to load jobs right now." });
  }
}

export async function listJobCategories(_request, response) {
  try {
    return response.json(await jobsService.listCategories());
  } catch (error) {
    console.error("Job categories request failed:", error);
    return response.status(500).json({ error: "Unable to load job categories right now." });
  }
}

export async function syncJobs(_request, response) {
  try {
    return response.json({ results: await jobSyncService.sync() });
  } catch (error) {
    console.error("Job sync failed:", error);
    return response.status(500).json({ error: "Unable to sync jobs right now." });
  }
}
