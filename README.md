# Backend

Independent Node/Express service shared by the frontend and extension. It is organized by configuration, controllers, routes, repositories, services, models, middleware, utilities, and tests.

Run with `npm install` followed by `npm run dev`.

Set `MONGODB_URI`, Google OAuth credentials, and JWT secrets in `.env`.

Google OAuth uses Passport:

1. Open `GET /api/auth/google`.
2. Google redirects to `GET /api/auth/google/callback`.
3. The backend creates or links the Mongoose user and returns a short-lived `accessToken`.
4. A rotating refresh token is stored in an HttpOnly `refresh_token` cookie.

Use `POST /api/auth/refresh` to rotate the refresh token, and `POST /api/auth/logout` to revoke it. Google-only users can set an email-login password through `POST /api/auth/password` with a Bearer access token. Email registration is `POST /api/auth/register`; email login is `POST /api/auth/email`.

The Chrome extension supplies `chrome.identity.getRedirectURL()` at runtime, so the backend does not need a hardcoded extension ID in `.env`. The backend validates that runtime URL is a Chrome `chromiumapp.org` URL, receives Google’s callback, and then redirects to that same URL. Grant the extension the `identity` and `storage` permissions plus API host permissions. A background service worker owns `chrome.identity.launchWebAuthFlow()` so the popup can close during Google sign-in without losing the session; the access token is persisted in `chrome.storage.local`.

See [docs/auth-flow.md](docs/auth-flow.md) for the full authentication diagrams and request flows.
