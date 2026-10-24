import { JobRepository } from "../repositories/job.repository.js";

export class JobsService {
  constructor({ repository = new JobRepository() } = {}) {
    this.repository = repository;
  }

  async list({ page = 1, limit = 10, jobType, source, category } = {}) {
    const filter = {};
    if (jobType) filter.jobType = jobType;
    if (source) filter["sources.name"] = source;
    if (category) filter.categories = category;

    const [jobs, total] = await Promise.all([
      this.repository.list(filter, { skip: (page - 1) * limit, limit }),
      this.repository.count(filter),
    ]);
    return {
      jobs: jobs.map((job) => job.toPublicJSON()),
      page,
      limit,
      total,
      hasNextPage: page * limit < total,
    };
  }

  async listCategories() {
    return { categories: await this.repository.listCategories() };
  }
}
