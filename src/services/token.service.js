import { createHash, randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import { RefreshToken } from "../models/refresh-token.model.js";

const accessTtl = process.env.ACCESS_TOKEN_TTL || "15m";
const refreshDays = Number(process.env.REFRESH_TOKEN_TTL_DAYS || 30);

function secret(name) {
  if (!process.env[name]) throw new Error(`${name} is not configured.`);
  return process.env[name];
}

function hashToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

export function createAccessToken(user) {
  return jwt.sign({ sub: user.id, email: user.email }, secret("JWT_ACCESS_SECRET"), {
    expiresIn: accessTtl,
  });
}

export async function createRefreshToken(user) {
  const token = randomBytes(48).toString("base64url");
  const expiresAt = new Date(Date.now() + refreshDays * 24 * 60 * 60 * 1000);
  await RefreshToken.create({ user: user.id, tokenHash: hashToken(token), expiresAt });
  return { token, expiresAt };
}

export async function rotateRefreshToken(token) {
  const record = await RefreshToken.findOne({ tokenHash: hashToken(token) })
    .select("+tokenHash")
    .populate("user");
  if (!record || record.revokedAt || record.expiresAt <= new Date()) {
    const error = new Error("Invalid or expired refresh token.");
    error.statusCode = 401;
    throw error;
  }

  record.revokedAt = new Date();
  const next = await createRefreshToken(record.user);
  const nextRecord = await RefreshToken.findOne({ tokenHash: hashToken(next.token) });
  record.replacedBy = nextRecord.id;
  await record.save();
  return { user: record.user, ...next };
}

export async function revokeRefreshToken(token) {
  if (token) await RefreshToken.updateOne({ tokenHash: hashToken(token) }, { $set: { revokedAt: new Date() } });
}
