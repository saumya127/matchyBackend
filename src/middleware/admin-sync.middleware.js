import crypto from "node:crypto";

export function requireAdminSyncSecret(request, response, next) {
  const configuredSecret = process.env.ADMIN_SYNC_SECRET;
  const suppliedSecret = request.get("x-admin-sync-secret");
  if (!configuredSecret || !suppliedSecret) return response.status(404).json({ error: "Not found." });

  const configuredBuffer = Buffer.from(configuredSecret);
  const suppliedBuffer = Buffer.from(suppliedSecret);
  if (configuredBuffer.length !== suppliedBuffer.length || !crypto.timingSafeEqual(configuredBuffer, suppliedBuffer)) {
    return response.status(404).json({ error: "Not found." });
  }
  return next();
}
