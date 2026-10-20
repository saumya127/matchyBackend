import {
  loginWithEmailAndPassword,
  registerWithEmailAndPassword,
  setPassword,
} from "../services/auth.service.js";
import { createAccessToken, createRefreshToken, revokeRefreshToken, rotateRefreshToken } from "../services/token.service.js";

function setRefreshCookie(response, token, expiresAt) {
  response.cookie("refresh_token", token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    expires: expiresAt,
    path: "/api/auth",
  });
}

async function sendTokens(response, user, status = 200) {
  const refresh = await createRefreshToken(user);
  setRefreshCookie(response, refresh.token, refresh.expiresAt);
  response.status(status).json({ user: user.toPublicJSON(), accessToken: createAccessToken(user) });
}

async function handleLogin(response, login) {
  try {
    const { user, created } = await login();
    await sendTokens(response, user, created ? 201 : 200);
  } catch (error) {
    response.status(error.statusCode || 400).json({ error: error.message });
  }
}

export const loginWithEmail = (request, response) => handleLogin(response, () => loginWithEmailAndPassword(request.body));

export const registerWithEmail = (request, response) =>
  handleLogin(response, async () => ({
    user: await registerWithEmailAndPassword(request.body),
    created: true,
  }));

export const googleCallback = (request, response) =>
  (async () => {
    try {
      const refresh = await createRefreshToken(request.user);
      setRefreshCookie(response, refresh.token, refresh.expiresAt);
      const accessToken = createAccessToken(request.user);
      const redirectUrl = new URL("/auth/callback", process.env.FRONTEND_URL || "http://localhost:5173");
      redirectUrl.hash = new URLSearchParams({ accessToken }).toString();
      response.redirect(redirectUrl.toString());
    } catch (error) {
      response.status(error.statusCode || 400).json({ error: error.message });
    }
  })();

export const googleExtensionCallback = (request, response) =>
  (async () => {
    try {
      const encodedRedirectUri = request.query.state;
      if (!encodedRedirectUri) throw new Error("Extension OAuth state is missing.");
      const redirectUri = Buffer.from(encodedRedirectUri, "base64url").toString("utf8");
      const parsedRedirectUri = new URL(redirectUri);
      if (parsedRedirectUri.protocol !== "https:" || !parsedRedirectUri.hostname.endsWith(".chromiumapp.org")) {
        throw new Error("Extension OAuth redirect URI is invalid.");
      }
      const refresh = await createRefreshToken(request.user);
      setRefreshCookie(response, refresh.token, refresh.expiresAt);
      const redirectUrl = parsedRedirectUri;
      redirectUrl.hash = new URLSearchParams({
        accessToken: createAccessToken(request.user),
      }).toString();
      response.redirect(redirectUrl.toString());
    } catch (error) {
      response.status(error.statusCode || 400).json({ error: error.message });
    }
  })();

export const refreshAccessToken = async (request, response) => {
  try {
    const token = request.cookies?.refresh_token;
    const rotated = await rotateRefreshToken(token);
    setRefreshCookie(response, rotated.token, rotated.expiresAt);
    response.json({ user: rotated.user.toPublicJSON(), accessToken: createAccessToken(rotated.user) });
  } catch (error) {
    response.status(error.statusCode || 401).json({ error: error.message });
  }
};

export const setUserPassword = async (request, response) => {
  try {
    if (!request.user) return response.status(401).json({ error: "Authentication required." });
    const user = await setPassword(request.user, request.body?.password);
    response.json({ user: user.toPublicJSON() });
  } catch (error) {
    response.status(400).json({ error: error.message });
  }
};

export const logout = async (request, response) => {
  await revokeRefreshToken(request.cookies?.refresh_token);
  response.clearCookie("refresh_token", { path: "/api/auth" });
  response.status(204).end();
};
