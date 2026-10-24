import { BufferJSON, initAuthCreds, proto } from "baileys";
import { WhatsAppAuth } from "../models/whatsapp-auth.model.js";

// Baileys' useMultiFileAuthState, but stored in MongoDB. Hosts such as Render's free tier wipe the disk on every
// restart, which would mean linking the phone again after each deploy. Keys and values match the file version.
export async function useMongoAuthState() {
  // Writes to one key run in order, like the per-file locks in the file version.
  const pending = new Map();
  const queue = (id, task) => {
    const next = (pending.get(id) ?? Promise.resolve()).then(task, task);
    pending.set(id, next);
    return next;
  };

  const read = async (id) => {
    const doc = await WhatsAppAuth.findById(id).lean();
    return doc ? JSON.parse(doc.value, BufferJSON.reviver) : null;
  };
  const write = (id, value) => queue(id, () => WhatsAppAuth.updateOne(
    { _id: id },
    { $set: { value: JSON.stringify(value, BufferJSON.replacer) } },
    { upsert: true },
  ));
  const remove = (id) => queue(id, () => WhatsAppAuth.deleteOne({ _id: id }));

  const creds = (await read("creds")) || initAuthCreds();
  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const data = {};
          await Promise.all(ids.map(async (id) => {
            let value = await read(`${type}-${id}`);
            if (type === "app-state-sync-key" && value) value = proto.Message.AppStateSyncKeyData.fromObject(value);
            data[id] = value;
          }));
          return data;
        },
        set: async (data) => {
          const tasks = [];
          for (const category in data) {
            for (const id in data[category]) {
              const value = data[category][id];
              tasks.push(value ? write(`${category}-${id}`, value) : remove(`${category}-${id}`));
            }
          }
          await Promise.all(tasks);
        },
      },
    },
    saveCreds: () => write("creds", creds),
  };
}

// Forgets the linked device, so the next start shows a new QR or pairing code.
export async function clearMongoAuthState() {
  await WhatsAppAuth.deleteMany({});
}
