# Jobs

This document explains how Matchy collects jobs, removes duplicates, and lists them.

## The idea

1. Matchy fetches jobs from one or more sources.
2. Every job is cleaned up into the same shape.
3. Every job gets a `dedupeKey`. MongoDB allows only one job per key.
4. The website reads jobs from MongoDB. It never calls the sources directly.

## Sources

| Source name | What it is |
| --- | --- |
| `debugwithshubham` | The external jobs feed at `https://debugwithshubham-web-page.onrender.com/api/jobs/`. Matchy fetches its `FullTime`, `Internship`, and `Contract` jobs, 200 per page. |
| `whatsapp` | Job posts from WhatsApp channels you follow, read by `npm run whatsapp` as they arrive. See [WHATSAPP-README.md](WHATSAPP-README.md). |

## When jobs are fetched

- Once when the backend starts.
- Again every `JOB_SYNC_INTERVAL_MINUTES` minutes. The default is 60. `0` turns automatic syncing off.
- Whenever someone clicks **Fetch new jobs** on the dashboard, which calls `POST /api/jobs/sync`.

Only one sync runs at a time. If a sync is already running, a new request waits for it and gets the same result.

If one source fails, the jobs it already saved stay saved, and the other sources still run.

## The job shape

```text
title         "Full Stack Engineer"
company       "Barclays"
companyLogo   "https://..."
location      "Pune"
experience    "0 - 2 years"
salary        "11-21 Lacs P.A."
jobType       full-time | part-time | internship | contract
workType      onsite | remote | hybrid
applyUrl      "https://..."
description   free text, for example the original WhatsApp message
postedAt      when the job was posted (the newest posting if it was reposted)
sources       [{ name: "debugwithshubham", externalId: "45e5a5cd-..." }]
dedupeKey     "url:search.jobs.barclays/job/-/-/13015/99497774528"
lastSeenAt    the last time any source reported this job
```

Cleaning fixes the problems seen in real feed data:

- Spaces around company names are removed.
- Broken links such as `:https://...`, `ttps://...`, and `https:// site.com` are repaired.
- Fancy Unicode text such as `𝗦𝗗𝗘-𝟭` becomes `SDE-1`.
- `FullTime` becomes `full-time`, and `Onsite` becomes `onsite`.
- Feed times such as `2026-10-21T18:41:00` are read as Indian time.

## How duplicates are found

The apply link is the best clue, so Matchy cleans it first. It ignores `www.`, `http` vs `https`, a trailing `/` or `?`, and tracking values such as `utm_source`, `gh_src`, `ref`, and `src`.

Then:

1. **The link contains a job ID** (such as `99497774528`, `R165379`, or `JR337715`).
   The link alone identifies the job. Reposts with reworded titles are merged.
   The same job listed as both Full-time and Internship is also merged.
2. **The link is a general careers page or a short link** (such as `careers.swiggy.com` or `binary.so/...`).
   The company and title must also match. This is because one short link is often shared by several jobs.
3. **There is no link.**
   Company and title must match. Words such as `LLC`, `Ltd`, and `Pvt` are ignored.
4. **There is no link and no company.**
   The job only matches itself: the same source and the same ID.

When a duplicate arrives:

- The saved job keeps its first details.
- `postedAt` moves forward if the duplicate is newer, so a reposted job comes back to the top.
- The source and its ID are added to `sources`.
- `lastSeenAt` is updated.

The `dedupeKey` field has a unique index in MongoDB. This means even two syncs at the same moment cannot save the same job twice.

On the first real sync, 1,261 feed jobs became 1,202 saved jobs. A second sync saved 0 new jobs.

## Routes

Both routes need the normal access token:

```text
Authorization: Bearer <access-token>
```

### List jobs

```http
GET /api/jobs?page=1&limit=10&jobType=internship&source=debugwithshubham
```

`jobType` and `source` are optional. `limit` can be at most 50. Jobs come newest first:

```json
{
  "jobs": [{ "id": "...", "title": "...", "company": "...", "sources": ["debugwithshubham"] }],
  "page": 1,
  "limit": 10,
  "total": 1202,
  "hasNextPage": true
}
```

### Sync now

```http
POST /api/jobs/sync
```

```json
{
  "results": [
    { "source": "debugwithshubham", "received": 1261, "inserted": 3, "duplicates": 1258, "skipped": 0, "error": null }
  ]
}
```

## Adding a source

A source that Matchy polls is an object with a `name` and an `async *fetchBatches()` method. That method yields arrays of jobs in this shape:

```js
{ externalId, title, company, companyLogo, location, experience, salary, jobType, workType, applyUrl, description, postedAt }
```

Add the source to the `sources` list in `src/services/job-sync.service.js`.

A source that pushes jobs as they happen, such as a WhatsApp listener, calls this instead:

```js
jobSyncService.ingest("whatsapp", jobs);
```

## Known limits

- If a source attaches another company's link to a job, the two jobs are merged. This happened twice in the feed data.
- The same job with two unrelated links, such as LinkedIn and the company site, is saved twice.
- Short links in WhatsApp posts are followed to their real page before saving, so they match the feed's links. Short links coming from the jobs feed are not followed.
