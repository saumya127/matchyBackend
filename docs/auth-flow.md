# Backend authentication flow

The backend uses Passport.js for Google OAuth, Mongoose for persistence, JWTs for short-lived access tokens, and rotating opaque refresh tokens stored in an HttpOnly cookie.

## Authentication overview

```mermaid
flowchart TD
    Client["Frontend or extension"] --> Choice{"Authentication method"}

    Choice -->|Google| GoogleStart["GET /api/auth/google"]
    GoogleStart --> Google["Google OAuth consent"]
    Google --> Callback["GET /api/auth/google/callback"]
    Callback --> Passport["Passport GoogleStrategy"]
    Passport --> Identity["Verified Google profile"]
    Identity --> Lookup["Find user by googleId or normalized email"]
    Lookup -->|No user| CreateGoogle["Create Mongoose User\nprovider: google"]
    Lookup -->|Existing user| LinkGoogle["Add google provider\nand save googleId"]
    CreateGoogle --> Issue["Issue token pair"]
    LinkGoogle --> Issue

    Choice -->|Email registration| Register["POST /api/auth/register"]
    Register --> HashRegister["Hash password with scrypt"]
    HashRegister --> CreateEmail["Create Mongoose User\nprovider: email"]
    CreateEmail --> Issue

    Choice -->|Email login| Login["POST /api/auth/email"]
    Login --> FindEmail["Find user by normalized email"]
    FindEmail --> Verify["Verify password hash"]
    Verify --> Issue

    Issue --> Access["JWT accessToken\nshort-lived"]
    Issue --> Refresh["Opaque refresh_token\nHttpOnly cookie"]
```

## Google OAuth flow

Google authentication is a server-side OAuth redirect flow handled by Passport. The client does not submit an arbitrary email address to prove identity.

```mermaid
sequenceDiagram
    participant C as Client
    participant B as Backend
    participant G as Google
    participant DB as MongoDB

    C->>B: GET /api/auth/google
    B->>G: Redirect with client ID and callback URL
    G-->>C: Consent screen
    C->>G: Approve access
    G->>B: GET /api/auth/google/callback?code=...
    B->>G: Passport exchanges code
    G-->>B: Verified profile, email, Google subject
    B->>DB: Find by googleId or normalized email

    alt First Google login
        B->>DB: Create User with provider "google"
    else Existing email account
        B->>DB: Add "google" provider and googleId
    else Existing Google account
        B->>DB: Reuse linked User
    end

    B->>DB: Create refresh-token record
    B-->>C: accessToken + HttpOnly refresh_token cookie
```

## Email registration and login

```mermaid
flowchart LR
    Register["POST /api/auth/register"] --> Normalize["Trim and lowercase email"]
    Normalize --> Exists{"Email already exists?"}
    Exists -->|Yes| Conflict["409 account already exists"]
    Exists -->|No| Hash["scrypt password hash"]
    Hash --> User["Create User\nprovider: email"]
    User --> Tokens["Access token + refresh cookie"]

    Login["POST /api/auth/email"] --> NormalizeLogin["Trim and lowercase email"]
    NormalizeLogin --> Find["Find User"]
    Find --> Found{"User exists?"}
    Found -->|No| Missing["400 register first"]
    Found -->|Yes| Compare["Compare password with stored hash"]
    Compare --> Valid{"Password valid?"}
    Valid -->|No| Invalid["400 invalid credentials"]
    Valid -->|Yes| Tokens
```

Google-created users do not initially have a password. They can set one through the protected password endpoint:

```text
POST /api/auth/password
Authorization: Bearer <accessToken>
{ "password": "<new-password>" }
```

After that, the same normalized email can be used with email/password login.

## Access and refresh tokens

```mermaid
sequenceDiagram
    participant C as Client
    participant B as Backend
    participant DB as MongoDB

    C->>B: API request with Authorization: Bearer accessToken
    B->>B: Verify JWT signature and expiration
    B->>DB: Load user by token subject
    DB-->>B: User
    B-->>C: Protected response

    Note over C,B: Access token expires quickly

    C->>B: POST /api/auth/refresh\nwith refresh_token cookie
    B->>DB: Hash cookie and find active RefreshToken
    DB-->>B: Token record
    B->>DB: Revoke old token
    B->>DB: Create replacement token record
    B-->>C: New accessToken + replacement cookie

    C->>B: POST /api/auth/logout
    B->>DB: Revoke refresh token
    B-->>C: Clear refresh_token cookie
```

Refresh tokens are stored hashed in MongoDB. The raw token is only sent to the client through the HttpOnly cookie, and each successful refresh invalidates the previous token.

## Main backend components

| Component | Responsibility |
| --- | --- |
| `src/config/passport.js` | Configures Passport Google OAuth strategy and creates/links users |
| `src/routes/auth.routes.js` | Exposes Google, email, refresh, password, and logout routes |
| `src/controllers/auth.controller.js` | Converts auth results into tokens and HTTP responses |
| `src/services/auth.service.js` | Email validation, registration, password hashing, and password verification |
| `src/services/token.service.js` | JWT access tokens and refresh-token rotation/revocation |
| `src/middleware/auth.middleware.js` | Validates Bearer access tokens for protected routes |
| `src/models/user.model.js` | Mongoose user schema |
| `src/models/refresh-token.model.js` | Mongoose refresh-token schema with expiry |
| `src/repositories/user.repository.js` | User persistence and provider linking |
| `src/config/database.js` | Mongoose connection-state handling |
