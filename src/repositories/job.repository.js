import { Job } from "../models/job.model.js";

function withoutEmptyValues(fields) {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value != null));
}

export class JobRepository {
  list(filter, { skip, limit }) {
    return Job.find(filter).sort({ postedAt: -1, _id: -1 }).skip(skip).limit(limit);
  }

  count(filter) {
    return Job.countDocuments(filter);
  }

  // Every stored category with how many jobs have it, most common first.
  async listCategories() {
    const rows = await Job.aggregate([
      { $unwind: "$categories" },
      { $group: { _id: "$categories", count: { $sum: 1 } } },
      { $sort: { count: -1, _id: 1 } },
    ]);
    return rows.map((row) => ({ value: row._id, count: row.count }));
  }

  // One upsert per dedupeKey: the first version of a job is kept, while postedAt, lastSeenAt, sources and categories keep up to date.
  async upsertMany(jobs, seenAt = new Date()) {
    if (!jobs.length) return { inserted: 0, existing: 0 };

    const result = await Job.bulkWrite(
      jobs.map(({ dedupeKey, postedAt, sources, categories, ...fields }) => ({
        updateOne: {
          filter: { dedupeKey },
          update: {
            $setOnInsert: withoutEmptyValues(fields),
            $max: { postedAt },
            $set: { lastSeenAt: seenAt },
            $addToSet: { sources: { $each: sources }, categories: { $each: categories } },
          },
          upsert: true,
        },
      })),
      { ordered: false },
    );
    return { inserted: result.upsertedCount, existing: result.matchedCount };
  }
}
