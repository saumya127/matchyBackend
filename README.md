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

## Feedback and support

The public frontend includes:

- `/buy-me-a-coffee`, which displays the UPI ID configured by the frontend
  `VITE_UPI_ID` environment variable.
- `/report-issue`, a public form that accepts a name, email address, and text
  description. It does not send OTPs or require email verification.

Issue reports are stored in MongoDB through:

```text
POST /api/issue-reports
```

The endpoint validates the required fields and basic email shape, but does not
perform email ownership verification.

Resume previews are compiled on the backend with Tectonic:

- On Linux, `npm install` downloads Tectonic into `bin/` (`scripts/install-tectonic.js`) and the backend uses it. Set `TECTONIC_SKIP_DOWNLOAD=true` to skip this.
- Elsewhere (e.g. macOS), install Tectonic and make `tectonic` available on `PATH`, or set `TECTONIC_BIN`.
- `TECTONIC_BIN` always wins, so do not copy a local path such as `/opt/homebrew/bin/tectonic` to a deployed host.
- `POST /api/resumes/compile` with `{ "latex": "..." }` returns a PDF.
- `LATEX_COMPILE_TIMEOUT_MS` controls the compile timeout and defaults to 60 seconds.
- Compilation runs with `--untrusted` in a temporary directory.

## User-provided LLM credentials

Authenticated users can manage multiple encrypted API keys per supported
provider. Each saved credential has its own label, model, and credential ID:

- `GET /api/llm/providers`
- `PUT /api/llm/credentials/:provider` with `{ "apiKey": "...", "model": "...", "label": "..." }` adds a credential without replacing existing keys.
- `DELETE /api/llm/credentials/:provider/:credentialId`
- `POST /api/llm/chat` with `{ "provider": "...", "messages": [...] }`

Supported providers are `openai`, `anthropic`, `google`, and `xai`. All routes
require the user's access token. API keys are encrypted at rest and are never
included in the user public response.

`GET /api/llm/providers` returns each provider's `credentials` array with
masked keys, labels, models, and IDs. Resume tailoring accepts
`credentialId`, allowing the user to choose exactly which saved API key and
model should process a resume. Existing users with the earlier one-key-per-
provider data shape continue to work as the first credential in that array.

The current Google default model is `gemini-3.1-pro-preview`. Existing saved
credentials that still contain the retired `gemini-2.5-pro` model are
automatically routed to that replacement when a request is made. Users can
choose which configured provider/API-key and saved model to use from the
resume editor's tailoring controls.

### Resume surgical diff suggestions

`POST /api/llm/chat` also supports the resume optimizer flow. The authenticated
user must have a saved credential for the requested `provider`. Send:

```json
{
  "provider": "openai",
  "model": "gpt-4o-mini",
  "jobId": " MongoDB job id ",
  "resumeContent": "\\resumeItem{Built a React dashboard.}",
  "fileType": "tex",
  "manualJobDescription": "Optional pasted job description"
}
```

`applyingId` may be used as an alias for `jobId`. The selected job is read from
the `jobs` collection and its `description` field is used as the job
description. If the field is empty, the endpoint returns HTTP 200 with
`requiresManualJD: true` and does not call the LLM. A supplied
`manualJobDescription` is used immediately and is saved to the selected job
when its description was empty.

When a description is available, the backend sends the job description and a
line-numbered copy of the resume to the LLM with a fixed surgical-diff system
prompt. The LLM must return JSON suggestions containing
`originalSubstring` and `replacementSubstring`; it must not regenerate the
resume. The backend verifies each original substring against the raw resume,
calculates exact zero-based `charRange` offsets and one-based `lineRange`
values, and rejects replacements with unbalanced unescaped LaTeX braces.
Invalid or hallucinated suggestions are omitted from the returned `patches`
array.

## Jobs

Jobs are collected from sources into the `jobs` collection and served from MongoDB:

- `GET /api/jobs?page=1&limit=10&jobType=internship&source=debugwithshubham` lists saved jobs, newest first.
- Job synchronization is available only through the secret-protected admin route described below.

The backend syncs once when it starts and then every `JOB_SYNC_INTERVAL_MINUTES`
(default 60, `0` turns automatic syncing off). Both routes require the user's
access token for listing jobs; the admin sync route uses its separate secret.

## Admin job synchronization

Set the same random value in both environments:

```env
# backend/.env
ADMIN_SYNC_SECRET=replace-with-a-long-random-admin-sync-secret

# frontend/.env
VITE_ADMIN_SYNC_SECRET=replace-with-a-long-random-admin-sync-secret
```

The frontend admin page is:

```text
/admin/user/<ADMIN_SYNC_SECRET>
```

For example, with `VITE_ADMIN_SYNC_SECRET=Sanyamso`, open
`/admin/user/Sanyamso`. Without the configured frontend secret, or with a
different URL value, the page renders `Not found.` The page contains only the
sync control and calls `POST /api/admin/jobs/sync`; the backend requires the
matching `x-admin-sync-secret` header and returns `404` for missing or invalid
secrets. The public jobs page has no manual sync button.
