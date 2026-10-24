import { JobRepository } from "../repositories/job.repository.js";
import { normalizeJob } from "./job-normalizer.service.js";
import { ArthaJobSource } from "./job-sources/artha.source.js";
import { DebugWithShubhamJobSource } from "./job-sources/debug-with-shubham.source.js";

const DEFAULT_SYNC_INTERVAL_MINUTES = 60;
const MAX_SYNC_INTERVAL_MINUTES = 7 * 24 * 60;

function getSyncIntervalMinutes() {
  const configured = Number.parseInt(process.env.JOB_SYNC_INTERVAL_MINUTES, 10);
  return Number.isInteger(configured) && configured >= 0 && configured <= MAX_SYNC_INTERVAL_MINUTES
    ? configured
    : DEFAULT_SYNC_INTERVAL_MINUTES;
}

// artha.link is only polled when FROM_ARTHA=true.
function getDefaultSources() {
  const sources = [new DebugWithShubhamJobSource()];
  if (process.env.FROM_ARTHA === "true") sources.push(new ArthaJobSource());
  return sources;
}

function logResult(result) {
  if (result.error) {
    console.error(`Job sync [${result.source}] stopped after ${result.received} jobs:`, result.error);
    return;
  }
  console.log(`Job sync [${result.source}]: ${result.inserted} new, ${result.duplicates} duplicates, ${result.skipped} skipped.`);
}

export class JobSyncService {
  constructor({ repository = new JobRepository(), sources = getDefaultSources() } = {}) {
    this.repository = repository;
    this.sources = sources;
    this.runningSync = null;
    this.timer = null;
  }

  // Saves jobs from any source. Polled sources arrive through sync(); a push source, such as a WhatsApp listener, can call this directly.
  async ingest(source, jobs, seenAt = new Date()) {
    const uniqueJobs = new Map();
    let skipped = 0;
    for (const input of jobs) {
      const job = normalizeJob(input, { source, seenAt });
      if (!job) {
        skipped += 1;
        continue;
      }
      const sameJob = uniqueJobs.get(job.dedupeKey);
      if (!sameJob) {
        uniqueJobs.set(job.dedupeKey, job);
        continue;
      }
      if (job.postedAt > sameJob.postedAt) sameJob.postedAt = job.postedAt;
      sameJob.sources.push(...job.sources);
      sameJob.categories = [...new Set([...sameJob.categories, ...job.categories])];
    }

    const { inserted } = await this.repository.upsertMany([...uniqueJobs.values()], seenAt);
    return { received: jobs.length, inserted, duplicates: jobs.length - skipped - inserted, skipped };
  }

  async syncSource(source) {
    const result = { source: source.name, received: 0, inserted: 0, duplicates: 0, skipped: 0, error: null };
    try {
      for await (const batch of source.fetchBatches()) {
        const stats = await this.ingest(source.name, batch);
        result.received += stats.received;
        result.inserted += stats.inserted;
        result.duplicates += stats.duplicates;
        result.skipped += stats.skipped;
      }
    } catch (error) {
      result.error = error.message || "The source could not be synced.";
    }
    return result;
  }

  // Only one sync runs at a time. Anyone who asks while it is running shares its result.
  sync() {
    if (!this.runningSync) {
      this.runningSync = (async () => {
        const results = [];
        for (const source of this.sources) results.push(await this.syncSource(source));
        return results;
      })().finally(() => {
        this.runningSync = null;
      });
    }
    return this.runningSync;
  }

  // Syncs once now and then on an interval. JOB_SYNC_INTERVAL_MINUTES=0 turns automatic syncing off.
  start(intervalMinutes = getSyncIntervalMinutes()) {
    if (this.timer || intervalMinutes === 0) return;
    const run = () => this.sync()
      .then((results) => results.forEach(logResult))
      .catch((error) => console.error("Job sync failed:", error));
    run();
    this.timer = setInterval(run, intervalMinutes * 60 * 1000);
    this.timer.unref();
  }
}

export const jobSyncService = new JobSyncService();
