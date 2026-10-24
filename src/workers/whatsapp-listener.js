import "dotenv/config";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { connectDatabase, disconnectDatabase } from "../config/database.js";
import { parseChannelList, WhatsAppChannelSource } from "../services/job-sources/whatsapp-channel.source.js";
import { loadLlmClient, WhatsAppJobExtractor } from "../services/whatsapp-job-extractor.service.js";
import { WhatsAppPostService } from "../services/whatsapp-post.service.js";

const DEFAULT_AUTH_DIR = fileURLToPath(new URL("../../.whatsapp-auth", import.meta.url));
const RETRY_INTERVAL_MS = 15 * 60 * 1000;
const MAX_AUTOMATIC_ATTEMPTS = 5;

let source = null;
let queue = Promise.resolve();
let stopping = false;

function logOutcome(post, result) {
  if (!result) return;
  const channel = `WhatsApp [${post.channelName}]`;
  if (result.status === "saved") console.log(`${channel}: found ${result.jobCount} job(s), ${result.newJobCount} new.`);
  else if (result.status === "ignored") console.log(`${channel}: skipped a post. ${result.reason}`);
  else console.error(`${channel}: could not read a post: ${result.error}`);
}

async function processPost(posts, post) {
  try {
    logOutcome(post, await posts.handle(post));
  } catch (error) {
    console.error("WhatsApp: could not save a post:", error);
  }
}

// Failed posts get another try in the same queue as new posts, so the LLM is never called twice at once.
function retryFailedPosts(posts, options) {
  queue = queue.then(async () => {
    try {
      const results = await posts.retryFailed(options);
      if (results.length) console.log(`WhatsApp: tried ${results.length} earlier failed post(s) again.`);
      for (const { post, outcome } of results) logOutcome(post, outcome);
    } catch (error) {
      console.error("WhatsApp: could not retry failed posts:", error);
    }
  });
}

async function shutdown(exitCode, message) {
  if (stopping) return;
  stopping = true;
  if (message) console.error(`WhatsApp: ${message}`);
  source?.stop();
  await queue;
  await disconnectDatabase();
  process.exit(exitCode);
}

async function main() {
  await connectDatabase();
  const llm = await loadLlmClient();
  console.log(llm.client
    ? `WhatsApp: reading posts with ${llm.description}.`
    : `WhatsApp: reading posts with simple rules, because ${llm.reason}.`);

  const channels = parseChannelList(process.env.WHATSAPP_CHANNELS);
  if (channels.invalid.length) console.warn(`WhatsApp: ignoring these WHATSAPP_CHANNELS entries: ${channels.invalid.join(", ")}`);

  const posts = new WhatsAppPostService({ extractor: new WhatsAppJobExtractor({ llmClient: llm.client }) });
  source = new WhatsAppChannelSource({
    authDir: process.env.WHATSAPP_AUTH_DIR ? resolve(process.env.WHATSAPP_AUTH_DIR) : DEFAULT_AUTH_DIR,
    channels,
    pairingNumber: process.env.WHATSAPP_PAIRING_NUMBER,
    onPost: (post) => {
      queue = queue.then(() => processPost(posts, post));
    },
    onFatal: (message) => shutdown(1, message),
  });

  process.on("SIGINT", () => shutdown(0));
  process.on("SIGTERM", () => shutdown(0));

  // A restart usually follows a fix (for example a new model), so every recent failed post gets one more try now.
  retryFailedPosts(posts, {});
  setInterval(() => retryFailedPosts(posts, { maxAttempts: MAX_AUTOMATIC_ATTEMPTS }), RETRY_INTERVAL_MS).unref();
  await source.start();
}

main().catch(async (error) => {
  console.error("WhatsApp listener failed to start:", error);
  await disconnectDatabase();
  process.exit(1);
});
