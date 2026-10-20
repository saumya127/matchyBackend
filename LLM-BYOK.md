# Bring Your Own LLM Key

This document explains the LLM key feature in simple words.

## The idea

1. A user signs in.
2. The user opens **Configure your API keys**.
3. The user chooses a provider.
4. The user pastes their own API key.
5. Matchy encrypts the key before saving it in MongoDB.
6. Matchy can use that key to call the provider for that user.
7. Matchy adds its own server instruction to every request.

The user pays the provider directly. Matchy does not use one shared provider key.

## Supported providers

The backend currently supports:

- `openai`
- `anthropic`
- `google`
- `xai`

A user can save one key for each provider. For example, the same user can save
an OpenAI key and an Anthropic key at the same time.

## Where the key is stored

The user document has an `llmCredentials` array:

```text
llmCredentials
  provider
  encryptedApiKey
  model
  updatedAt
```

The full API key is never included in a normal user response. The frontend only
receives a masked value such as `sk-a••••1234`.

The encryption key is configured with:

```env
LLM_CREDENTIAL_ENCRYPTION_KEY=base64-encoded-32-byte-key
```

Generate one with:

```bash
openssl rand -base64 32
```

Keep this encryption key safe and unchanged. If it changes, old saved keys
cannot be decrypted.

## Authentication

Every LLM route uses the same access token as the other protected routes:

```text
Authorization: Bearer <access-token>
```

If the token is missing or invalid, the backend returns `401`.

## Routes

### 1. List providers

```http
GET /api/llm/providers
```

This returns the four supported providers.

For each provider it tells the frontend:

- provider name
- default model
- whether this user has configured a key
- selected model
- masked key, if configured

It never returns the real key.

### 2. Load online models

```http
POST /api/llm/providers/:provider/models
```

Example:

```json
{
  "apiKey": "the-users-key"
}
```

The backend sends a model-list request to the selected provider using that key.
It returns only model names that the provider reports.

If the key is not included, the backend uses the saved key for that provider.

The provider APIs are slightly different, so the backend translates them into
one simple response:

```json
{
  "provider": "openai",
  "models": ["gpt-4o-mini", "gpt-4o"]
}
```

### 3. Save or replace a key

```http
PUT /api/llm/credentials/:provider
```

Example:

```json
{
  "apiKey": "the-users-key",
  "model": "gpt-4o-mini"
}
```

The backend:

1. validates the provider
2. validates the key
3. encrypts the key
4. creates or updates that provider entry
5. saves it on the user

The response contains only the provider, model, and masked key.

### 4. Delete a key

```http
DELETE /api/llm/credentials/:provider
```

This removes only that provider's key. Other provider keys remain untouched.

### 5. Call an LLM

```http
POST /api/llm/chat
```

Example:

```json
{
  "provider": "openai",
  "messages": [
    {
      "role": "user",
      "content": "Improve this resume bullet."
    }
  ]
}
```

The backend:

1. finds the user's saved key for the provider
2. decrypts it in memory
3. adds the server instruction
4. converts the request into that provider's format
5. calls the provider
6. returns the provider response

The decrypted key is not returned to the frontend.

## Server instruction

The extra instruction is currently in:

```text
src/config/constants.js
```

It is added as a system instruction before the user's messages. Later this can
be replaced with different instructions for different Matchy features.

## Frontend flow

The configure page does this:

1. Loads `/api/llm/providers`.
2. Shows the provider list.
3. The user enters a key.
4. The user clicks **Load available models**.
5. The page calls `/api/llm/providers/:provider/models`.
6. The page shows the returned models in a dropdown.
7. The user chooses a model and clicks **Save API key**.
8. The page reloads the provider list.
9. The saved provider appears under **Your current keys**.

Only masked keys are shown in that list.

## Important safety rules

- Never log a decrypted API key.
- Never put a decrypted API key in a public user object.
- Never send the full key back to the browser after saving.
- Keep `LLM_CREDENTIAL_ENCRYPTION_KEY` private.
- Do not commit `.env` files or real provider keys.
