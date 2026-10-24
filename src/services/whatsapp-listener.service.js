import { parseChannelList, WhatsAppChannelSource } from "./job-sources/whatsapp-channel.source.js";
import { loadLlmClient, WhatsAppJobExtractor } from "./whatsapp-job-extractor.service.js";
import { WhatsAppPostService } from "./whatsapp-post.service.js";

const RETRY_INTERVAL_MS = 15 * 60 * 1000;
const MAX_AUTOMATIC_ATTEMPTS = 5;

function logOutcome(post, result) {
  if (!result) return;
  const channel = `WhatsApp [${post.channelName}]`;
  if (result.status === "saved") console.log(`${channel}: found ${result.jobCount} job(s), ${result.newJobCount} new.`);
  else if (result.status === "ignored") console.log(`${channel}: skipped a post. ${result.reason}`);
  else console.error(`${channel}: could not read a post: ${result.error}`);
}

// Reads job posts from WhatsApp channels. The database must already be connected.
// Runs on its own (`npm run whatsapp`) or inside the API when WHATSAPP_ENABLED=true.
// `onFatal` is called, after the listener has stopped, when it cannot go on (for example, WhatsApp logged the device out).
export async function startWhatsAppListener({ onFatal = () => {} } = {}) {
  const llm = await loadLlmClient();
  console.log(llm.client
    ? `WhatsApp: reading posts with ${llm.description}.`
    : `WhatsApp: reading posts with simple rules, because ${llm.reason}.`);

  const channels = parseChannelList(process.env.WHATSAPP_CHANNELS);
  if (channels.invalid.length) console.warn(`WhatsApp: ignoring these WHATSAPP_CHANNELS entries: ${channels.invalid.join(", ")}`);

  const posts = new WhatsAppPostService({ extractor: new WhatsAppJobExtractor({ llmClient: llm.client }) });
  let queue = Promise.resolve();
  let stopped = false;
  let retryTimer = null;

  async function processPost(post) {
    try {
      logOutcome(post, await posts.handle(post));
    } catch (error) {
      console.error("WhatsApp: could not save a post:", error);
    }
  }

  // Failed posts get another try in the same queue as new posts, so the LLM is never called twice at once.
  function retryFailedPosts(options) {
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

  const source = new WhatsAppChannelSource({
    channels,
    pairingNumber: process.env.WHATSAPP_PAIRING_NUMBER,
    onPost: (post) => {
      queue = queue.then(() => processPost(post));
    },
    onFatal: (message) => {
      stop().then(() => onFatal(message));
    },
  });

  async function stop() {
    if (!stopped) {
      stopped = true;
      clearInterval(retryTimer);
      source.stop();
    }
    await queue;
  }

  // A restart usually follows a fix (for example a new model), so every recent failed post gets one more try now.
  retryFailedPosts({});
  retryTimer = setInterval(() => retryFailedPosts({ maxAttempts: MAX_AUTOMATIC_ATTEMPTS }), RETRY_INTERVAL_MS);
  retryTimer.unref();
  await source.start();
  return { stop };
}
