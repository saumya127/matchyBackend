import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function getEncryptionKey() {
  const value = process.env.LLM_CREDENTIAL_ENCRYPTION_KEY;
  if (!value) throw new Error("LLM_CREDENTIAL_ENCRYPTION_KEY is required.");
  const key = Buffer.from(value, "base64");
  if (key.length !== 32) throw new Error("LLM_CREDENTIAL_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  return key;
}

export function encryptApiKey(apiKey) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(apiKey, "utf8"), cipher.final()]);
  return `${iv.toString("base64")}.${cipher.getAuthTag().toString("base64")}.${encrypted.toString("base64")}`;
}

export function decryptApiKey(value) {
  const [ivValue, tagValue, encryptedValue] = value.split(".");
  const decipher = createDecipheriv("aes-256-gcm", getEncryptionKey(), Buffer.from(ivValue, "base64"));
  decipher.setAuthTag(Buffer.from(tagValue, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedValue, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

export function maskApiKey(apiKey) {
  return apiKey.length <= 8 ? "••••••••" : `${apiKey.slice(0, 4)}••••${apiKey.slice(-4)}`;
}
