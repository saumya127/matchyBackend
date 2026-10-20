import jwt from "jsonwebtoken";
import { findUserById } from "../repositories/user.repository.js";

export async function requireAccessToken(request, response, next) {
  const header = request.get("authorization");
  const token = header?.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return response.status(401).json({ error: "Access token required." });

  try {
    const payload = jwt.verify(token, process.env.JWT_ACCESS_SECRET);
    const user = await findUserById(payload.sub);
    if (!user) return response.status(401).json({ error: "User no longer exists." });
    request.user = user;
    return next();
  } catch {
    return response.status(401).json({ error: "Invalid or expired access token." });
  }
}
