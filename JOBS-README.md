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
| `artha` | The artha.link job board API (`https://artha.link/api/job-api/recommend`). Matchy searches it once for every keyword in `ARTHA_KEYWORDS`, 100 jobs per page. See [The artha.link source](#the-arthalink-source). |
| `whatsapp` | Job posts from WhatsApp channels you follow, read by `npm run whatsapp` as they arrive. See [WHATSAPP-README.md](WHATSAPP-README.md). |

## When jobs are fetched

- Once when the backend starts.
- Again every `JOB_SYNC_INTERVAL_MINUTES` minutes. The default is 60. `0` turns automatic syncing off.
- Whenever someone opens the admin sync page, which calls `POST /api/admin/jobs/sync` with the admin secret.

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
categories    ["developer", "engineer"], the fields of work the website filters by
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
- Its categories are added to `categories`.
- `lastSeenAt` is updated.

The `dedupeKey` field has a unique index in MongoDB. This means even two syncs at the same moment cannot save the same job twice.

On the first real sync, 1,261 feed jobs became 1,202 saved jobs. A second sync saved 0 new jobs.

## The artha.link source

The code is in [artha.source.js](src/services/job-sources/artha.source.js).

1. For each keyword in `ARTHA_KEYWORDS`, Matchy asks the API for jobs, 100 per page, until there are no more pages.
   The API needs at least one keyword. With none, it returns nothing.
2. Every job is checked against **every** keyword. A job gets a keyword as a category only when its title, or the labels artha gives it, contain every word of that keyword.
   Word endings are ignored, so `accounting` also matches "Accountant".
3. Jobs that match no keyword are still saved. They show under "All fields" on the website.

The keyword check is needed because the API's search is loose. A search for `sales` also returns ABAP developers and R&D engineers.

The apply link is the job's artha.link page, for example `https://artha.link/@placerohq/jobs/full-stack-developer-artha-link-surat-gujarat-d9d29603`.
The API also sends a `url`, but that is a signed redirect that stops working a few hours later. It is not stored.

Other cleaning:

- Descriptions arrive as HTML and are turned into plain text.
- Experience and salary are built from their numbers, for example `2 - 4 years` and `USD 50-100 per hour`.
- A job outside `ARTHA_LOCATION` has its country added to the location, for example `United States`.
- Times arrive without an offset and are read as UTC.

Settings in `backend/.env`:

| Variable | What it does |
| --- | --- |
| `ARTHA_KEYWORDS` | Comma-separated keywords, for example `developer,data-analyst,legal`. Each one is a search and a category. Empty uses the built-in list in `artha.source.js`, which covers most fields of work. |
| `ARTHA_LOCATION` | The country the API searches. Default `IN`. |
| `ARTHA_COUNTRIES` | Comma-separated country codes to keep, for example `IN`. Empty keeps every job. The API also returns many remote US contract jobs, so set this to `IN` to keep only jobs in India. |

With the built-in keywords, one sync sends about 33 requests and takes about 13 seconds. On 2026-10-24 it found 601 jobs, and 386 of them matched at least one keyword.

## Routes

All three routes need the normal access token:

```text
Authorization: Bearer <access-token>
```

### List jobs

```http
GET /api/jobs?page=1&limit=10&jobType=internship&source=debugwithshubham&category=developer
```

`jobType`, `source` and `category` are optional. `limit` can be at most 50. Jobs come newest first:

```json
{
  "jobs": [{ "id": "...", "title": "...", "company": "...", "sources": ["debugwithshubham"], "categories": [] }],
  "page": 1,
  "limit": 10,
  "total": 1202,
  "hasNextPage": true
}
```

### List categories

```http
GET /api/jobs/categories
```

Every category saved on at least one job, most common first. The website builds its "field" filter from this list:

```json
{ "categories": [{ "value": "engineer", "count": 104 }, { "value": "finance", "count": 101 }] }
```

### Sync now

This route uses the admin secret instead of the access token:

```http
POST /api/admin/jobs/sync
x-admin-sync-secret: <ADMIN_SYNC_SECRET>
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
{ externalId, title, company, companyLogo, location, experience, salary, jobType, workType, applyUrl, description, postedAt, categories }
```

`categories` is optional. It is a list of short lowercase words, such as `["developer"]`.

Add the source to the `sources` list in `src/services/job-sync.service.js`.

A source that pushes jobs as they happen, such as a WhatsApp listener, calls this instead:

```js
jobSyncService.ingest("whatsapp", jobs);
```

## Known limits

- If a source attaches another company's link to a job, the two jobs are merged. This happened twice in the feed data.
- The same job with two unrelated links, such as LinkedIn and the company site, is saved twice.
- Short links in WhatsApp posts are followed to their real page before saving, so they match the feed's links. Short links coming from the jobs feed are not followed.
