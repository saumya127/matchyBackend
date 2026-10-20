const JOBS_API_URL = "https://debugwithshubham-web-page.onrender.com/api/jobs/";

export class JobsService {
  async list({ page = 1, limit = 10, jobType = "FullTime" } = {}) {
    const query = new URLSearchParams({
      page: String(page),
      limit: String(limit),
      jobType,
    });
    const response = await fetch(`${JOBS_API_URL}?${query}`);
    if (!response.ok) {
      throw new Error("Unable to load jobs right now.");
    }
    const jobs = await response.json();
    if (!Array.isArray(jobs)) throw new Error("The jobs service returned an invalid response.");
    return { jobs, page, limit, hasNextPage: jobs.length === limit };
  }
}
