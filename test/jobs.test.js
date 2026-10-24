import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { MongoMemoryServer } from "mongodb-memory-server";
import app from "../src/server.js";
import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import { Job } from "../src/models/job.model.js";
import { User } from "../src/models/user.model.js";
import { buildDedupeKey, cleanUrl, normalizeJob } from "../src/services/job-normalizer.service.js";
import { JobSyncService } from "../src/services/job-sync.service.js";
import { DebugWithShubhamJobSource } from "../src/services/job-sources/debug-with-shubham.source.js";
import { ArthaJobSource } from "../src/services/job-sources/artha.source.js";

let mongoServer;

before(async () => {
  mongoServer = await MongoMemoryServer.create();
  await connectDatabase(mongoServer.getUri());
  await Job.init();
});

beforeEach(async () => {
  await Job.deleteMany({});
  await User.deleteMany({});
});

after(async () => {
  await disconnectDatabase();
  await mongoServer.stop();
});

function feedJob(overrides = {}) {
  return {
    id: "feed-1",
    company_name: "Barclays ",
    company_logo: "https://res.cloudinary.com/demo/barclays.png",
    role: "Full Stack Engineer",
    location: "Pune",
    experience: "0 - 2 years",
    salary: "",
    apply_url: "https://search.jobs.barclays/job/-/-/13015/99497774528?",
    job_type: "FullTime",
    work_type: "Onsite",
    posted_at: "2026-09-22T19:06:00",
    ...overrides,
  };
}

function feedSource(pagesByJobType) {
  const requests = [];
  const fetchImpl = async (url) => {
    const params = new URL(url).searchParams;
    requests.push(`${params.get("jobType")}:${params.get("page")}:${params.get("limit")}`);
    const jobs = pagesByJobType[params.get("jobType")]?.[Number(params.get("page")) - 1] ?? [];
    return { ok: true, status: 200, json: async () => jobs };
  };
  return { source: new DebugWithShubhamJobSource({ fetchImpl }), requests };
}

function arthaJob(overrides = {}) {
  return {
    id: "artha-1",
    title: "Software Development Engineer",
    slug: "software-development-engineer-acme-bengaluru-1a2b3c4d",
    company: "Acme",
    logo: "https://cdn.example.com/acme.png",
    url: "https://r.artha.link/redirect/2178_536501?country=IN&expires=1792863505&signature=deadbeef",
    city: "Bengaluru",
    state: "Karnataka",
    country: "IN",
    posted_date: "2026-10-21T15:00:27",
    exp_min: 2,
    exp_max: 4,
    exp_unit: "years",
    salary_min: null,
    salary_max: null,
    salary_currency: null,
    salary_curr: null,
    salary_unit: null,
    job_type: "full-time",
    work_mode: "onsite",
    description: "<p><strong>The Role</strong></p><ol><li>Build APIs &amp; services</li><li>Ship weekly</li></ol>",
    category: ["IT / Computing / Software"],
    enriched_category: [],
    keywords: [],
    ...overrides,
  };
}

function arthaSource(pagesByKeyword, options = {}) {
  const requests = [];
  const fetchImpl = async (_url, { body }) => {
    const { niche_keywords: [keyword], page, limit } = JSON.parse(body);
    requests.push(`${keyword}:${page}:${limit}`);
    const pages = pagesByKeyword[keyword] ?? [];
    return { ok: true, status: 200, json: async () => ({ items: pages[page - 1] ?? [], has_more: page < pages.length }) };
  };
  return { source: new ArthaJobSource({ fetchImpl, keywords: Object.keys(pagesByKeyword), ...options }), requests };
}

const usAttorney = arthaJob({
  id: "artha-us",
  title: "Litigation Attorney",
  slug: "litigation-attorney-micro1-f70691ed",
  company: "micro1",
  city: null,
  state: null,
  country: "US",
  exp_min: null,
  exp_max: null,
  exp_unit: null,
  salary_min: 50,
  salary_max: 100,
  salary_currency: "USD",
  salary_unit: "hour",
  job_type: "contract",
  work_mode: "remote",
  category: [],
  keywords: ["Legal"],
});

function fakeSource(name, batches, { failAfterBatch } = {}) {
  return {
    name,
    async *fetchBatches() {
      for (const [index, batch] of batches.entries()) {
        if (index === failAfterBatch) throw new Error("The feed is down.");
        yield batch;
      }
    },
  };
}

async function withServer(run) {
  const server = app.listen(0);
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.close();
  }
}

async function registerUser(baseUrl) {
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "jobs@example.com", password: "correct horse" }),
  });
  return (await response.json()).accessToken;
}

test("normalizeJob cleans messy source values", () => {
  const job = normalizeJob({
    externalId: 42,
    title: "  𝗦𝗗𝗘-𝟭   𝗕𝗮𝗰𝗸𝗲𝗻𝗱 ",
    company: "Infosys ",
    applyUrl: ":https://redhat.wd5.myworkdayjobs.com/jobs/job/Pune/SRE-Intern_R-058641?",
    jobType: "FullTime",
    workType: "Work from home",
    salary: "",
    postedAt: "2026-10-21T13:11:00Z",
  }, { source: "feed", seenAt: new Date("2026-10-22T00:00:00Z") });

  assert.equal(job.title, "SDE-1 Backend");
  assert.equal(job.company, "Infosys");
  assert.equal(job.applyUrl, "https://redhat.wd5.myworkdayjobs.com/jobs/job/Pune/SRE-Intern_R-058641");
  assert.equal(job.jobType, "full-time");
  assert.equal(job.workType, "remote");
  assert.equal(job.salary, null);
  assert.equal(job.postedAt.toISOString(), "2026-10-21T13:11:00.000Z");
  assert.deepEqual(job.sources, [{ name: "feed", externalId: "42" }]);
});

test("normalizeJob rejects unusable jobs and never dates a job in the future", () => {
  assert.equal(normalizeJob({ externalId: "1", company: "Acme" }, { source: "feed" }), null);
  assert.equal(normalizeJob({ title: "SDE", applyUrl: "https://acme.com/jobs/12345" }, { source: "feed" }), null);

  const seenAt = new Date("2026-10-21T10:00:00Z");
  const job = normalizeJob({ externalId: "1", title: "SDE", postedAt: "2027-01-01T00:00:00Z" }, { source: "feed", seenAt });
  assert.equal(job.postedAt.toISOString(), seenAt.toISOString());
});

test("cleanUrl repairs broken apply links and rejects non-web links", () => {
  assert.equal(cleanUrl("ttps://juspay.io/careers/DEV-BE01"), "https://juspay.io/careers/DEV-BE01");
  assert.equal(cleanUrl("https:// qnance.com/about-us/fpga-programmer/"), "https://qnance.com/about-us/fpga-programmer/");
  assert.equal(cleanUrl("www.example.com/jobs/12345"), "https://www.example.com/jobs/12345");
  assert.equal(cleanUrl("mailto:hr@example.com"), null);
  assert.equal(cleanUrl("not a link"), null);
  assert.equal(cleanUrl(""), null);
});

test("dedupe keys ignore tracking noise and reworded titles but keep different jobs apart", () => {
  const key = (applyUrl, title, company) => buildDedupeKey({ applyUrl, title, company, source: "feed", externalId: "1" });

  assert.equal(
    key("http://job-boards.greenhouse.io/commerceiq/jobs/7636728003?gh_src=w08vs0k03us", "SDE I", "CommerceIQ"),
    key("https://www.job-boards.greenhouse.io/commerceiq/jobs/7636728003/?utm_source=whatsapp", "Software Engineer I", "CommerceQ"),
  );
  assert.notEqual(
    key("https://careers.cisco.com/global/en/job/CISCISGLOBAL2009687EXTERNALENGLOBAL/Software-Engineer", "Software Engineer", "Cisco"),
    key("https://careers.cisco.com/global/en/job/CISCISGLOBAL2009686EXTERNALENGLOBAL/Software-Engineer", "Software Engineer", "Cisco"),
  );

  // Generic careers pages and short links are shared by many jobs, so the title decides.
  assert.equal(key("https://careers.swiggy.com/", "SDE II", "Swiggy"), key("https://careers.swiggy.com", "SDE II", "Swiggy"));
  assert.notEqual(key("https://careers.swiggy.com", "SDE I", "Swiggy"), key("https://careers.swiggy.com", "SDE II", "Swiggy"));
  assert.notEqual(key("https://binary.so/ekU3WhT", "ASE Backend", "MyGate"), key("https://binary.so/ekU3WhT", "ASE Frontend", "MyGate"));

  // Without a link, company and title decide, ignoring legal suffixes.
  assert.equal(
    buildDedupeKey({ title: "Data Entry Intern", company: "RevNet LLC", source: "a", externalId: "1" }),
    buildDedupeKey({ title: "data entry intern", company: "RevNet", source: "b", externalId: "2" }),
  );
  assert.equal(buildDedupeKey({ title: "SDE Intern", source: "whatsapp", externalId: "msg-1" }), "source:whatsapp:msg-1");
});

test("syncing the same feed twice does not create duplicates", async () => {
  const { source } = feedSource({
    FullTime: [[
      feedJob(),
      feedJob({ id: "feed-2", role: "Data Engineer", apply_url: "https://amazon.jobs/en/jobs/3200436/data-engineer-i" }),
    ]],
  });
  const service = new JobSyncService({ sources: [source] });

  const [first] = await service.sync();
  const [second] = await service.sync();

  assert.deepEqual([first.inserted, first.duplicates, first.error], [2, 0, null]);
  assert.deepEqual([second.inserted, second.duplicates, second.error], [0, 2, null]);
  assert.equal(await Job.countDocuments(), 2);

  const job = await Job.findOne({ title: "Full Stack Engineer" });
  assert.equal(job.company, "Barclays");
  assert.equal(job.applyUrl, "https://search.jobs.barclays/job/-/-/13015/99497774528");
  assert.equal(job.jobType, "full-time");
  assert.equal(job.workType, "onsite");
  assert.equal(job.salary, undefined);
  assert.equal(job.postedAt.toISOString(), "2026-09-22T13:36:00.000Z");
});

test("reposts are merged into one job that keeps the newest posting date", async () => {
  const service = new JobSyncService({ sources: [] });
  const repost = (externalId, title, postedAt) => ({
    externalId,
    title,
    company: "Barclays",
    applyUrl: "https://search.jobs.barclays/job/-/-/13015/99497774528",
    postedAt,
  });

  const firstBatch = await service.ingest("feed", [
    repost("new", "Full Stack Engineer", "2026-09-23T13:05:00Z"),
    repost("old", "Full Stack Engineer (Pune)", "2026-09-22T13:36:00Z"),
  ]);
  await service.ingest("feed", [repost("older", "Full Stack Engineer", "2026-09-01T00:00:00Z")]);
  await service.ingest("feed", [repost("newest", "Full Stack Engineer", "2026-10-01T00:00:00Z")]);

  assert.deepEqual([firstBatch.inserted, firstBatch.duplicates], [1, 1]);
  const jobs = await Job.find();
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].title, "Full Stack Engineer");
  assert.equal(jobs[0].postedAt.toISOString(), "2026-10-01T00:00:00.000Z");
  assert.deepEqual(jobs[0].sources.map((source) => source.externalId).sort(), ["new", "newest", "old", "older"]);
});

test("the same job from two sources is stored once and lists both sources", async () => {
  const service = new JobSyncService({ sources: [] });
  await service.ingest("debugwithshubham", [{
    externalId: "feed-1",
    title: "Full Stack Engineer",
    company: "Barclays",
    applyUrl: "https://search.jobs.barclays/job/-/-/13015/99497774528",
  }]);
  const fromWhatsApp = await service.ingest("whatsapp", [{
    externalId: "120363000000000000@newsletter:42",
    title: "Hiring: Full Stack Engineer",
    company: "Barclays",
    applyUrl: "https://search.jobs.barclays/job/-/-/13015/99497774528?utm_source=whatsapp",
  }]);

  assert.deepEqual([fromWhatsApp.inserted, fromWhatsApp.duplicates], [0, 1]);
  const jobs = await Job.find();
  assert.equal(jobs.length, 1);
  assert.deepEqual(jobs[0].toPublicJSON().sources, ["debugwithshubham", "whatsapp"]);
});

test("a failing source keeps what it saved and does not stop other sources", async () => {
  const broken = fakeSource("broken", [
    [{ externalId: "1", title: "SDE", applyUrl: "https://acme.com/jobs/12345" }],
    [{ externalId: "2", title: "QA", applyUrl: "https://acme.com/jobs/67890" }],
  ], { failAfterBatch: 1 });
  const healthy = fakeSource("healthy", [[{ externalId: "3", title: "SRE", applyUrl: "https://acme.com/jobs/24680" }]]);

  const [brokenResult, healthyResult] = await new JobSyncService({ sources: [broken, healthy] }).sync();

  assert.deepEqual([brokenResult.inserted, brokenResult.error], [1, "The feed is down."]);
  assert.deepEqual([healthyResult.inserted, healthyResult.error], [1, null]);
  assert.equal(await Job.countDocuments(), 2);
});

test("concurrent sync requests share a single run", async () => {
  let runs = 0;
  const source = {
    name: "feed",
    async *fetchBatches() {
      runs += 1;
      yield [{ externalId: "1", title: "SDE", applyUrl: "https://acme.com/jobs/12345" }];
    },
  };
  const service = new JobSyncService({ sources: [source] });

  const [first, second] = await Promise.all([service.sync(), service.sync()]);

  assert.equal(runs, 1);
  assert.equal(first, second);
  assert.equal(await Job.countDocuments(), 1);
});

test("the feed source pages through every job type", async () => {
  const fullTimePage = Array.from({ length: 200 }, (_, index) => feedJob({
    id: `ft-${index}`,
    apply_url: `https://acme.com/jobs/${100000 + index}`,
  }));
  const { source, requests } = feedSource({
    FullTime: [fullTimePage, [feedJob({ id: "ft-last", apply_url: "https://acme.com/jobs/999999" })]],
    Internship: [[feedJob({ id: "intern-1", job_type: "Internship", apply_url: "https://acme.com/jobs/555555" })]],
  });

  const [result] = await new JobSyncService({ sources: [source] }).sync();

  assert.deepEqual(requests, ["FullTime:1:200", "FullTime:2:200", "Internship:1:200", "Contract:1:200"]);
  assert.deepEqual([result.received, result.inserted, result.error], [202, 202, null]);
  assert.equal(await Job.countDocuments({ jobType: "internship" }), 1);
});

test("the artha.link source searches every keyword, pages through results, and stores clean jobs", async () => {
  const abapDeveloper = arthaJob({ id: "artha-abap", title: "Senior Abap Developer", slug: "senior-abap-developer-abb-bangalore-908085d0", category: [] });
  const { source, requests } = arthaSource({
    developer: [
      [arthaJob()],
      [arthaJob({ id: "artha-surat", title: "Full Stack Developer", slug: "full-stack-developer-beta-surat-d9d29603", city: "Surat, Gujarat, India", state: "Gujarat" })],
    ],
    engineer: [[arthaJob()]],
    legal: [[usAttorney, abapDeveloper]],
  });
  const service = new JobSyncService({ sources: [source] });

  const [first] = await service.sync();
  const [second] = await service.sync();

  assert.deepEqual(requests.slice(0, 4), ["developer:1:100", "developer:2:100", "engineer:1:100", "legal:1:100"]);
  assert.deepEqual([first.received, first.inserted, first.duplicates, first.error], [5, 4, 1, null]);
  assert.deepEqual([second.inserted, second.duplicates], [0, 5]);

  const engineer = await Job.findOne({ title: "Software Development Engineer" });
  assert.equal(engineer.applyUrl, "https://artha.link/@placerohq/jobs/software-development-engineer-acme-bengaluru-1a2b3c4d");
  assert.equal(engineer.location, "Bengaluru, Karnataka");
  assert.equal(engineer.experience, "2 - 4 years");
  assert.equal(engineer.salary, undefined);
  assert.deepEqual([engineer.jobType, engineer.workType], ["full-time", "onsite"]);
  assert.equal(engineer.description, "The Role\n\n• Build APIs & services\n• Ship weekly");
  assert.equal(engineer.postedAt.toISOString(), "2026-10-21T15:00:27.000Z");
  assert.deepEqual([...engineer.categories].sort(), ["developer", "engineer"]);
  assert.deepEqual(engineer.toPublicJSON().sources, ["artha"]);

  assert.equal((await Job.findOne({ title: "Full Stack Developer" })).location, "Surat, Gujarat, India");

  const attorney = await Job.findOne({ title: "Litigation Attorney" });
  assert.deepEqual([attorney.location, attorney.salary, attorney.jobType, attorney.workType], ["United States", "USD 50-100 per hour", "contract", "remote"]);
  assert.deepEqual([...attorney.categories], ["legal"]);

  // The legal search returned it, but nothing about the job mentions legal work.
  assert.deepEqual([...(await Job.findOne({ title: "Senior Abap Developer" })).categories], ["developer"]);
});

test("ARTHA_COUNTRIES keeps only jobs from the listed countries", async () => {
  const { source } = arthaSource({ legal: [[usAttorney, arthaJob({ title: "Corporate Legal Counsel", slug: "corporate-legal-counsel-acme-mumbai-77aa11bb" })]] }, { countries: ["in"] });

  const [result] = await new JobSyncService({ sources: [source] }).sync();

  assert.deepEqual([result.received, result.inserted], [1, 1]);
  assert.deepEqual((await Job.find()).map((job) => job.title), ["Corporate Legal Counsel"]);
});

test("the database refuses a second job with the same dedupe key", async () => {
  const job = { dedupeKey: "url:acme.com/jobs/12345", title: "SDE", postedAt: new Date(), lastSeenAt: new Date() };
  await Job.create(job);
  await assert.rejects(Job.create({ ...job, title: "SDE copy" }), { code: 11000 });
});

test("jobs API requires a signed-in user", async () => {
  await withServer(async (baseUrl) => {
    assert.equal((await fetch(`${baseUrl}/api/jobs`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/jobs/sync`, { method: "POST" })).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/jobs/categories`)).status, 401);
  });
});

test("GET /api/jobs lists saved jobs newest first with paging and filters", async () => {
  const service = new JobSyncService({ sources: [] });
  await service.ingest("debugwithshubham", [
    { externalId: "a", title: "Backend Engineer", company: "Acme", applyUrl: "https://acme.com/jobs/11111", jobType: "FullTime", postedAt: "2026-10-01T00:00:00Z" },
    { externalId: "b", title: "SDE Intern", company: "Acme", applyUrl: "https://acme.com/jobs/22222", jobType: "Internship", postedAt: "2026-10-03T00:00:00Z" },
    { externalId: "c", title: "Frontend Engineer", company: "Acme", applyUrl: "https://acme.com/jobs/33333", jobType: "FullTime", postedAt: "2026-10-02T00:00:00Z" },
  ]);
  await service.ingest("whatsapp", [
    { externalId: "msg-1", title: "Data Analyst", company: "Beta", postedAt: "2026-09-01T00:00:00Z" },
  ]);

  await withServer(async (baseUrl) => {
    const headers = { authorization: `Bearer ${await registerUser(baseUrl)}` };
    const get = async (query) => {
      const response = await fetch(`${baseUrl}/api/jobs${query}`, { headers });
      return { status: response.status, body: await response.json() };
    };

    const firstPage = await get("?limit=2");
    assert.equal(firstPage.status, 200);
    assert.deepEqual(firstPage.body.jobs.map((job) => job.title), ["SDE Intern", "Frontend Engineer"]);
    assert.deepEqual([firstPage.body.page, firstPage.body.limit, firstPage.body.total, firstPage.body.hasNextPage], [1, 2, 4, true]);
    assert.deepEqual(Object.keys(firstPage.body.jobs[0]).sort(), [
      "applyUrl", "categories", "company", "companyLogo", "createdAt", "description", "experience", "id", "jobType",
      "location", "postedAt", "salary", "sources", "title", "workType",
    ]);

    const lastPage = await get("?page=2&limit=2");
    assert.deepEqual(lastPage.body.jobs.map((job) => job.title), ["Backend Engineer", "Data Analyst"]);
    assert.equal(lastPage.body.hasNextPage, false);

    const fullTime = await get("?jobType=FullTime");
    assert.deepEqual(fullTime.body.jobs.map((job) => job.title), ["Frontend Engineer", "Backend Engineer"]);
    assert.deepEqual((await get("?jobType=internship")).body.jobs.map((job) => job.title), ["SDE Intern"]);
    assert.deepEqual((await get("?source=whatsapp")).body.jobs.map((job) => job.title), ["Data Analyst"]);

    assert.equal((await get("?jobType=banana")).status, 400);
    assert.equal((await get("?page=0")).body.page, 1);
    assert.equal((await get("?page=-1")).status, 400);
    assert.equal((await get("?limit=-5")).body.limit, 1);
  });
});

test("jobs can be filtered by category, and the categories list comes from saved jobs", async () => {
  const service = new JobSyncService({ sources: [] });
  await service.ingest("artha", [
    { externalId: "a", title: "Backend Developer", applyUrl: "https://acme.com/jobs/11111", categories: ["developer", "engineer"], postedAt: "2026-10-01T00:00:00Z" },
    { externalId: "b", title: "Corporate Counsel", applyUrl: "https://acme.com/jobs/22222", categories: ["legal"], postedAt: "2026-10-02T00:00:00Z" },
    { externalId: "c", title: "Frontend Developer", applyUrl: "https://acme.com/jobs/33333", categories: ["Developer "], postedAt: "2026-10-03T00:00:00Z" },
  ]);
  await service.ingest("whatsapp", [{ externalId: "msg-1", title: "Data Analyst", company: "Beta" }]);
  // A second source adds its categories to a job that is already saved.
  await service.ingest("debugwithshubham", [{ externalId: "feed-1", title: "Corporate Counsel", applyUrl: "https://acme.com/jobs/22222", categories: ["compliance"] }]);

  await withServer(async (baseUrl) => {
    const headers = { authorization: `Bearer ${await registerUser(baseUrl)}` };
    const get = async (path) => (await fetch(`${baseUrl}${path}`, { headers })).json();

    assert.deepEqual((await get("/api/jobs/categories")).categories, [
      { value: "developer", count: 2 },
      { value: "compliance", count: 1 },
      { value: "engineer", count: 1 },
      { value: "legal", count: 1 },
    ]);
    assert.deepEqual((await get("/api/jobs?category=Developer")).jobs.map((job) => job.title), ["Frontend Developer", "Backend Developer"]);
    assert.deepEqual((await get("/api/jobs?category=compliance")).jobs.map((job) => [job.title, job.categories.sort()]), [["Corporate Counsel", ["compliance", "legal"]]]);
    assert.equal((await get("/api/jobs?category=nursing")).total, 0);
  });
});
