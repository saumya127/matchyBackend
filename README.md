# Backend

Independent Node/Express service shared by the frontend and extension. It is organized by configuration, controllers, routes, repositories, services, models, middleware, utilities, and tests.

Run with `npm install` followed by `npm run dev`.

Set `MONGODB_URI`, Google OAuth credentials, and JWT secrets in `.env`.
Set `LLM_CREDENTIAL_ENCRYPTION_KEY` to a base64-encoded 32-byte secret before
enabling BYOK credentials. The server-owned LLM instruction is currently
defined in `src/config/constants.js` and is injected into every LLM request.

Google OAuth uses Passport:

1. Open `GET /api/auth/google`.
2. Google redirects to `GET /api/auth/google/callback`.
3. The backend creates or links the Mongoose user and returns a short-lived `accessToken`.
4. A rotating refresh token is stored in an HttpOnly `refresh_token` cookie.

Use `POST /api/auth/refresh` to rotate the refresh token, and `POST /api/auth/logout` to revoke it. Google-only users can set an email-login password through `POST /api/auth/password` with a Bearer access token. Email registration is `POST /api/auth/register`; email login is `POST /api/auth/email`.

The Chrome extension supplies `chrome.identity.getRedirectURL()` at runtime, so the backend does not need a hardcoded extension ID in `.env`. The backend validates that runtime URL is a Chrome `chromiumapp.org` URL, receives Google’s callback, and then redirects to that same URL. Grant the extension the `identity` and `storage` permissions plus API host permissions. A background service worker owns `chrome.identity.launchWebAuthFlow()` so the popup can close during Google sign-in without losing the session; the access token is persisted in `chrome.storage.local`.

See [docs/auth-flow.md](docs/auth-flow.md) for the full authentication diagrams and request flows.
See [LLM-BYOK.md](LLM-BYOK.md) for a simple explanation of the user-provided
LLM key flow and every LLM route.
See [RESUME-UPLOADTHING-README.md](RESUME-UPLOADTHING-README.md) for the resume
catalog and UploadThing storage flow.
See [JOBS-README.md](JOBS-README.md) for how jobs are collected from sources,
saved without duplicates, and listed.
See [WHATSAPP-README.md](WHATSAPP-README.md) for reading job posts from WhatsApp
channels with `npm run whatsapp`.

Resume previews are compiled on the backend with Tectonic:

- Install Tectonic and make `tectonic` available on `PATH`, or set `TECTONIC_BIN`.
- `POST /api/resumes/compile` with `{ "latex": "..." }` returns a PDF.
- `LATEX_COMPILE_TIMEOUT_MS` controls the compile timeout and defaults to 60 seconds.
- Compilation runs with `--untrusted` in a temporary directory.

## User-provided LLM credentials

Authenticated users can manage one encrypted API key per supported provider:

- `GET /api/llm/providers`
- `PUT /api/llm/credentials/:provider` with `{ "apiKey": "...", "model": "..." }`
- `DELETE /api/llm/credentials/:provider`
- `POST /api/llm/chat` with `{ "provider": "...", "messages": [...] }`

Supported providers are `openai`, `anthropic`, `google`, and `xai`. All routes
require the user's access token. API keys are encrypted at rest and are never
included in the user public response.

## Jobs

Jobs are collected from sources into the `jobs` collection and served from MongoDB:

- `GET /api/jobs?page=1&limit=10&jobType=internship&source=debugwithshubham` lists saved jobs, newest first.
- `POST /api/jobs/sync` fetches every source now and returns how many jobs were new or duplicates.

The backend syncs once when it starts and then every `JOB_SYNC_INTERVAL_MINUTES`
(default 60, `0` turns automatic syncing off). Both routes require the user's
access token.
