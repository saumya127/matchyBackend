import "dotenv/config";
import { connectDatabase, disconnectDatabase } from "../config/database.js";
import { startWhatsAppListener } from "../services/whatsapp-listener.service.js";

// Runs the WhatsApp listener on its own. To run it inside the API instead, set WHATSAPP_ENABLED=true.
let listener = null;
let stopping = false;

async function shutdown(exitCode, message) {
  if (stopping) return;
  stopping = true;
  if (message) console.error(`WhatsApp: ${message}`);
  await listener?.stop();
  await disconnectDatabase();
  process.exit(exitCode);
}

async function main() {
  await connectDatabase();
  process.on("SIGINT", () => shutdown(0));
  process.on("SIGTERM", () => shutdown(0));
  listener = await startWhatsAppListener({ onFatal: (message) => shutdown(1, message) });
}

main().catch(async (error) => {
  console.error("WhatsApp listener failed to start:", error);
  await disconnectDatabase();
  process.exit(1);
});
