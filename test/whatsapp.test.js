import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { MongoMemoryServer } from "mongodb-memory-server";
import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import { Job } from "../src/models/job.model.js";
import { User } from "../src/models/user.model.js";
import { WhatsAppPost } from "../src/models/whatsapp-post.model.js";
import { parseChannelList, toChannelPost } from "../src/services/job-sources/whatsapp-channel.source.js";
import { JobSyncService } from "../src/services/job-sync.service.js";
import { encryptApiKey } from "../src/services/llm-credentials.service.js";
import { GenericLlmClient } from "../src/services/llm.service.js";
import {
  expandUrl,
  extractWithRules,
  findUrls,
  loadLlmClient,
  looksLikeJobPost,
  parseLlmJobs,
  WhatsAppJobExtractor,
} from "../src/services/whatsapp-job-extractor.service.js";
import { WhatsAppPostService } from "../src/services/whatsapp-post.service.js";
import { WhatsAppAuth } from "../src/models/whatsapp-auth.model.js";
import { clearMongoAuthState, useMongoAuthState } from "../src/services/whatsapp-auth-state.service.js";

process.env.LLM_CREDENTIAL_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64");

const CHANNEL = "120363000000000001@newsletter";
const AMAZON_POST = `🚀 *𝗔𝗺𝗮𝘇𝗼𝗻 𝗛𝗶𝗿𝗶𝗻𝗴 𝗔𝗹𝗲𝗿𝘁* 🚀

🏢 Company: Amazon
💼 Role: SDE-1
🎓 Batch: 2024/2025
📍 Location: Bangalore
💰 CTC: 18-32 LPA

👉 Apply here: https://www.amazon.jobs/en/jobs/3200436/software-dev-engineer?utm_source=whatsapp.`;

let mongoServer;

before(async () => {
  mongoServer = await MongoMemoryServer.create();
  await connectDatabase(mongoServer.getUri());
  await Promise.all([Job.init(), WhatsAppPost.init()]);
});

beforeEach(async () => {
  await Promise.all([Job.deleteMany({}), User.deleteMany({}), WhatsAppPost.deleteMany({})]);
});

after(async () => {
  await disconnectDatabase();
  await mongoServer.stop();
});

function redirectFetch(redirects) {
  const requests = [];
  const fetchImpl = async (url) => {
    requests.push(url);
    const location = redirects[url];
    return { status: location ? 301 : 200, headers: new Headers(location ? { location } : {}) };
  };
  return { fetchImpl, requests };
}

function fakeLlm(reply) {
  const calls = [];
  return {
    calls,
    async complete(messages) {
      calls.push(messages);
      return { content: typeof reply === "function" ? reply(messages) : reply };
    },
  };
}

function channelPost(overrides = {}) {
  return {
    channelJid: CHANNEL,
    channelName: "Tech Jobs",
    messageId: "msg-1",
    text: AMAZON_POST,
    postedAt: new Date("2026-10-01T10:00:00Z"),
    ...overrides,
  };
}

test("parseChannelList accepts channel links, invite codes, channel IDs, and all", () => {
  assert.deepEqual(
    parseChannelList("https://whatsapp.com/channel/0029VaAbCdEfGhIjKlMnOp12, 120363000000000001@newsletter 0029VaZyXwVuTsRqPoNmLk34,oops"),
    {
      all: false,
      jids: ["120363000000000001@newsletter"],
      inviteCodes: ["0029VaAbCdEfGhIjKlMnOp12", "0029VaZyXwVuTsRqPoNmLk34"],
      invalid: ["oops"],
    },
  );
  assert.equal(parseChannelList("all").all, true);
  assert.deepEqual(parseChannelList(undefined), { all: false, jids: [], inviteCodes: [], invalid: [] });
});

test("toChannelPost reads channel posts and ignores everything else", () => {
  const post = toChannelPost({
    key: { remoteJid: CHANNEL, id: "ABC", fromMe: false },
    message: { ephemeralMessage: { message: { extendedTextMessage: { text: "  Hiring SDE interns  " } } } },
    messageTimestamp: 1792598400,
  });
  assert.deepEqual(post, {
    channelJid: CHANNEL,
    messageId: "ABC",
    text: "Hiring SDE interns",
    postedAt: new Date(1792598400 * 1000),
  });

  assert.equal(toChannelPost({ key: { remoteJid: CHANNEL, id: "IMG" }, message: { imageMessage: { caption: "Role: QA" } } }).text, "Role: QA");
  assert.equal(toChannelPost({ key: { remoteJid: "919999999999@s.whatsapp.net", id: "DM" }, message: { conversation: "hi" } }), null);
  assert.equal(toChannelPost({ key: { remoteJid: CHANNEL, id: "MINE", fromMe: true }, message: { conversation: "hi" } }), null);
  assert.equal(toChannelPost({ key: { remoteJid: CHANNEL, id: "EDIT" }, message: { protocolMessage: { type: 14 } } }), null);
});

test("findUrls and looksLikeJobPost spot job posts with a way to apply", () => {
  assert.deepEqual(findUrls("Apply: *https://bit.ly/abc123*, or www.acme.com/jobs/12345."), [
    "https://bit.ly/abc123",
    "https://www.acme.com/jobs/12345",
  ]);
  assert.equal(looksLikeJobPost(AMAZON_POST.normalize("NFKC")), true);
  assert.equal(looksLikeJobPost("We are hiring a Backend Developer. Send your resume to careers@acme.io"), true);
  assert.equal(looksLikeJobPost("Good morning! Join our free course today: https://example.com/course"), false);
  assert.equal(looksLikeJobPost("Hiring now, DM me for details"), false);
});

test("expandUrl follows short links but never requests the job site", async () => {
  const { fetchImpl, requests } = redirectFetch({
    "https://bit.ly/abc123": "https://tinyurl.com/xyz789",
    "https://tinyurl.com/xyz789": "https://job-boards.greenhouse.io/acme/jobs/4979430101?gh_src=whatsapp",
  });

  assert.equal(await expandUrl("https://bit.ly/abc123", fetchImpl), "https://job-boards.greenhouse.io/acme/jobs/4979430101?gh_src=whatsapp");
  assert.deepEqual(requests, ["https://bit.ly/abc123", "https://tinyurl.com/xyz789"]);

  assert.equal(await expandUrl("https://acme.com/jobs/12345", fetchImpl), "https://acme.com/jobs/12345");
  assert.equal(requests.length, 2);
  assert.equal(await expandUrl("https://bit.ly/no-redirect", fetchImpl), "https://bit.ly/no-redirect");
  assert.equal(await expandUrl("https://bit.ly/offline", async () => { throw new Error("offline"); }), "https://bit.ly/offline");
});

test("extractWithRules reads labelled posts and common phrasings", () => {
  const text = AMAZON_POST.normalize("NFKC");
  assert.deepEqual(extractWithRules(text, findUrls(text)), [{
    title: "SDE-1",
    company: "Amazon",
    location: "Bangalore",
    experience: "Batch 2024/2025",
    salary: "18-32 LPA",
    jobType: null,
    workType: null,
    applyUrl: "https://www.amazon.jobs/en/jobs/3200436/software-dev-engineer?utm_source=whatsapp",
  }]);

  const google = "Google is hiring for Software Engineer Intern!\nRemote | Batch 2026\nhttps://careers.google.com/jobs/results/105569610505298630";
  const [job] = extractWithRules(google, findUrls(google));
  assert.deepEqual([job.title, job.company, job.jobType, job.workType, job.experience], ["Software Engineer Intern", "Google", "internship", "remote", "Batch 2026"]);

  const [weAreHiring] = extractWithRules("We are hiring!\nBackend Developer (Node.js), 0-2 years, Hybrid\nMail careers@acme.io", []);
  assert.deepEqual([weAreHiring.title, weAreHiring.company, weAreHiring.experience], ["Backend Developer (Node.js)", null, "0-2 years"]);
});

test("parseLlmJobs keeps only links that are really in the post", () => {
  const urls = ["https://acme.com/jobs/11111", "https://beta.io/careers/22222"];
  const jobs = parseLlmJobs(`\`\`\`json
{"jobs":[
  {"title":"SDE Intern","company":"Acme","applyUrl":"https://acme.com/jobs/11111","jobType":"internship"},
  {"title":"QA Engineer","company":"Beta","applyUrl":"https://made-up.example/apply"},
  {"title":null,"company":null,"applyUrl":null}
]}
\`\`\``, urls);

  assert.equal(jobs.length, 2);
  assert.deepEqual([jobs[0].title, jobs[0].applyUrl, jobs[0].jobType], ["SDE Intern", "https://acme.com/jobs/11111", "internship"]);
  assert.equal(jobs[1].applyUrl, null);
  assert.equal(parseLlmJobs('[{"title":"Analyst","applyUrl":"https://wrong.example"}]', ["https://acme.com/jobs/11111"])[0].applyUrl, "https://acme.com/jobs/11111");
  assert.throws(() => parseLlmJobs("Sorry, I can't help with that.", urls), /did not reply with JSON/);
});

test("the extractor asks the LLM only about likely job posts, with short links expanded", async () => {
  const { fetchImpl } = redirectFetch({ "https://bit.ly/acme": "https://acme.com/jobs/11111" });
  const llm = fakeLlm('{"jobs":[{"title":"SDE Intern","company":"Acme","applyUrl":"https://acme.com/jobs/11111"}]}');
  const extractor = new WhatsAppJobExtractor({ llmClient: llm, fetchImpl });

  const result = await extractor.extract("Acme is hiring SDE interns! Apply: https://bit.ly/acme");
  assert.equal(result.extractedWith, "llm");
  assert.deepEqual(result.jobs.map((job) => [job.title, job.applyUrl]), [["SDE Intern", "https://acme.com/jobs/11111"]]);
  assert.equal(llm.calls[0][0].role, "system");
  assert.match(llm.calls[0][1].content, /Apply: https:\/\/acme\.com\/jobs\/11111$/);

  const skipped = await extractor.extract("Happy Diwali to everyone in the channel!");
  assert.deepEqual([skipped.jobs.length, skipped.extractedWith], [0, null]);
  assert.equal(llm.calls.length, 1);
});

test("the extractor retries temporary LLM errors but not permanent ones", async () => {
  const post = "Acme is hiring SDE interns! Apply: https://acme.com/jobs/11111";
  let busyCalls = 0;
  const busyOnce = {
    async complete() {
      busyCalls += 1;
      if (busyCalls === 1) throw Object.assign(new Error("This model is currently experiencing high demand."), { statusCode: 503 });
      return { content: '{"jobs":[{"title":"SDE Intern","applyUrl":"https://acme.com/jobs/11111"}]}' };
    },
  };
  const result = await new WhatsAppJobExtractor({ llmClient: busyOnce, retryDelaysMs: [0, 0] }).extract(post);
  assert.deepEqual([busyCalls, result.jobs.length], [2, 1]);

  let retiredCalls = 0;
  const retired = {
    async complete() {
      retiredCalls += 1;
      throw Object.assign(new Error("This model is no longer available to new users."), { statusCode: 404 });
    },
  };
  await assert.rejects(new WhatsAppJobExtractor({ llmClient: retired, retryDelaysMs: [0, 0] }).extract(post), /no longer available/);
  assert.equal(retiredCalls, 1);
});

test("LLM errors carry the provider's HTTP status", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: "busy" } }), { status: 503 });
  try {
    const client = new GenericLlmClient("google", "test-key-123456", "gemini-3.5-flash");
    await assert.rejects(client.complete([{ role: "user", content: "hi" }]), { message: "busy", statusCode: 503 });
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("retryFailed gives recent failed posts another try, within the attempt limit", async () => {
  const jobs = new JobSyncService({ sources: [] });
  const failing = new WhatsAppPostService({ extractor: { async extract() { throw new Error("busy"); } }, jobs });
  const working = new WhatsAppPostService({ extractor: new WhatsAppJobExtractor(), jobs });
  const now = new Date("2026-10-03T10:00:00Z");
  await failing.handle(channelPost({ messageId: "fresh", postedAt: new Date("2026-10-02T10:00:00Z") }));
  await failing.handle(channelPost({ messageId: "too-old", postedAt: new Date("2026-09-20T10:00:00Z") }));
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await failing.handle(channelPost({ messageId: "worn-out", postedAt: new Date("2026-10-02T10:00:00Z") }));
  }

  const capped = await working.retryFailed({ maxAttempts: 5, now });
  assert.deepEqual(capped.map(({ post, outcome }) => [post.messageId, outcome.status]), [["fresh", "saved"]]);

  const uncapped = await working.retryFailed({ now });
  assert.deepEqual(uncapped.map(({ post, outcome }) => [post.messageId, outcome.status]), [["worn-out", "saved"]]);

  const records = Object.fromEntries((await WhatsAppPost.find()).map((record) => [record.messageId, [record.status, record.attempts]]));
  assert.deepEqual(records, { fresh: ["saved", 2], "too-old": ["failed", 1], "worn-out": ["saved", 6] });
});

test("a channel post becomes jobs once, even if WhatsApp delivers it again", async () => {
  let extractions = 0;
  const extractor = {
    async extract(text) {
      extractions += 1;
      return new WhatsAppJobExtractor().extract(text);
    },
  };
  const service = new WhatsAppPostService({ extractor, jobs: new JobSyncService({ sources: [] }) });

  const first = await service.handle(channelPost());
  const again = await service.handle(channelPost());

  assert.deepEqual([first.status, first.jobCount, first.newJobCount, first.extractedWith], ["saved", 1, 1, "rules"]);
  assert.equal(again, null);
  assert.equal(extractions, 1);

  const job = await Job.findOne();
  assert.deepEqual(
    [job.title, job.company, job.description, job.postedAt.toISOString()],
    ["SDE-1", "Amazon", AMAZON_POST.normalize("NFKC"), "2026-10-01T10:00:00.000Z"],
  );
  assert.deepEqual(job.sources.map((source) => [source.name, source.externalId]), [["whatsapp", `${CHANNEL}:msg-1:0`]]);
  const record = await WhatsAppPost.findOne();
  assert.deepEqual([record.status, record.channelName, record.text], ["saved", "Tech Jobs", AMAZON_POST]);
});

test("a WhatsApp post about a job that is already saved adds a source instead of a duplicate", async () => {
  const jobs = new JobSyncService({ sources: [] });
  await jobs.ingest("debugwithshubham", [{
    externalId: "feed-1",
    title: "Software Development Engineer I",
    company: "Amazon",
    applyUrl: "https://www.amazon.jobs/en/jobs/3200436/software-dev-engineer",
  }]);

  const result = await new WhatsAppPostService({ extractor: new WhatsAppJobExtractor(), jobs }).handle(channelPost());

  assert.deepEqual([result.jobCount, result.newJobCount], [1, 0]);
  const saved = await Job.find();
  assert.equal(saved.length, 1);
  assert.deepEqual(saved[0].toPublicJSON().sources, ["debugwithshubham", "whatsapp"]);
});

test("failed posts are recorded and tried again on the next delivery", async () => {
  let fail = true;
  const extractor = {
    async extract(text) {
      if (fail) throw new Error("The LLM provider rejected the request.");
      return new WhatsAppJobExtractor().extract(text);
    },
  };
  const service = new WhatsAppPostService({ extractor, jobs: new JobSyncService({ sources: [] }) });

  const failed = await service.handle(channelPost());
  assert.deepEqual([failed.status, failed.error], ["failed", "The LLM provider rejected the request."]);

  fail = false;
  const retried = await service.handle(channelPost());
  assert.equal(retried.status, "saved");
  const record = await WhatsAppPost.findOne();
  assert.deepEqual([record.status, record.error], ["saved", undefined]);
  assert.equal(await WhatsAppPost.countDocuments(), 1);
});

test("posts that are not jobs are recorded as ignored", async () => {
  const service = new WhatsAppPostService({ extractor: new WhatsAppJobExtractor(), jobs: new JobSyncService({ sources: [] }) });

  const result = await service.handle(channelPost({ messageId: "msg-2", text: "Good morning everyone! Stay consistent." }));

  assert.deepEqual([result.status, result.jobCount], ["ignored", 0]);
  assert.match(result.reason, /no job words/);
  assert.equal(await Job.countDocuments(), 0);
});

test("loadLlmClient uses the LLM key saved in Matchy", async () => {
  // Empty strings (not undefined) keep the WHATSAPP_LLM_* environment variables out of the test.
  const options = (overrides = {}) => ({ email: "", provider: "", model: "", ...overrides });
  assert.match((await loadLlmClient(options())).reason, /no Matchy user has saved an LLM key/);

  const user = await User.create({ email: "me@example.com", name: "Me", providers: ["email"] });
  user.llmCredentials.push({ provider: "openai", encryptedApiKey: encryptApiKey("sk-test-123456"), model: "gpt-4o-mini" });
  await user.save();

  const loaded = await loadLlmClient(options());
  assert.equal(loaded.client.apiKey, "sk-test-123456");
  assert.equal(loaded.description, "openai (gpt-4o-mini) from me@example.com");
  assert.equal((await loadLlmClient(options({ model: "gpt-5-mini" }))).client.model, "gpt-5-mini");
  assert.match((await loadLlmClient(options({ provider: "anthropic" }))).reason, /has no saved anthropic key/);
  assert.match((await loadLlmClient(options({ email: "someone@example.com" }))).reason, /no Matchy user has the email/);

  await User.create({ email: "other@example.com", name: "Other", providers: ["email"], llmCredentials: [{ provider: "google", encryptedApiKey: encryptApiKey("google-key-1234") }] });
  assert.match((await loadLlmClient(options())).reason, /set WHATSAPP_LLM_EMAIL/);
  assert.equal((await loadLlmClient(options({ email: "Other@Example.com" }))).client.provider.id, "google");
});

test("the WhatsApp login is kept in MongoDB and survives a restart", async () => {
  await WhatsAppAuth.deleteMany({});
  const first = await useMongoAuthState();
  first.state.creds.registered = true;
  await first.saveCreds();
  await first.state.keys.set({
    "pre-key": { 1: { public: Buffer.from([1, 2, 3]), private: Buffer.from([4, 5, 6]) }, 2: null },
    session: { "123@s.whatsapp.net": Buffer.from("session") },
  });

  // A new process reads the same login back, Buffers included.
  const second = await useMongoAuthState();
  assert.equal(second.state.creds.registered, true);
  assert.deepEqual(second.state.creds.noiseKey.public, first.state.creds.noiseKey.public);
  const keys = await second.state.keys.get("pre-key", ["1", "2"]);
  assert.ok(Buffer.isBuffer(keys["1"].public));
  assert.deepEqual([...keys["1"].private], [4, 5, 6]);
  assert.equal(keys["2"], null);

  await second.state.keys.set({ "pre-key": { 1: null } });
  assert.equal((await second.state.keys.get("pre-key", ["1"]))["1"], null);

  await clearMongoAuthState();
  assert.equal(await WhatsAppAuth.countDocuments(), 0);
  assert.equal((await useMongoAuthState()).state.creds.registered, false);
});
