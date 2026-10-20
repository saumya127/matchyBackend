import { Router } from "express";
import passport from "passport";
import { requireAccessToken } from "../middleware/auth.middleware.js";
import {
  loginWithEmail,
  registerWithEmail,
  refreshAccessToken,
  setUserPassword,
  googleCallback,
  googleExtensionCallback,
  logout,
} from "../controllers/auth.controller.js";

const router = Router();

function encodeOAuthState(value) {
  return Buffer.from(value, "utf8").toString("base64url");
}

function extensionGoogleAuth(request, response, next) {
  const redirectUri = request.query.redirect_uri;
  if (!redirectUri) return response.status(400).json({ error: "Extension redirect URI is required." });

  let parsed;
  try {
    parsed = new URL(redirectUri);
  } catch {
    return response.status(400).json({ error: "Extension redirect URI is invalid." });
  }

  if (parsed.protocol !== "https:" || !parsed.hostname.endsWith(".chromiumapp.org")) {
    return response.status(400).json({ error: "Extension redirect URI must be a Chrome chromiumapp.org URL." });
  }

  return passport.authenticate("google", {
    scope: ["profile", "email"],
    session: false,
    callbackURL: process.env.GOOGLE_EXTENSION_CALLBACK_URL,
    state: encodeOAuthState(redirectUri),
  })(request, response, next);
}

router.post("/email", loginWithEmail);
router.post("/register", registerWithEmail);
router.get("/google", passport.authenticate("google", { scope: ["profile", "email"], session: false }));
router.get(
  "/google/callback",
  passport.authenticate("google", { session: false, failureRedirect: "/api/auth/google/failure" }),
  googleCallback,
);
router.get(
  "/google/extension",
  extensionGoogleAuth,
);
router.get(
  "/google/extension/callback",
  passport.authenticate("google", {
    session: false,
    callbackURL: process.env.GOOGLE_EXTENSION_CALLBACK_URL,
    failureRedirect: "/api/auth/google/failure",
  }),
  googleExtensionCallback,
);
router.get("/google/failure", (_request, response) => response.status(401).json({ error: "Google authentication failed." }));
router.post("/refresh", refreshAccessToken);
router.post("/password", requireAccessToken, setUserPassword);
router.post("/logout", logout);

export default router;
