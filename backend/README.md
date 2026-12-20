For production hosting on Debian (nginx, systemd, `api.low7labs.cloud`), see [DEPLOY.md](./DEPLOY.md).

## Setup
Create the database (if needed):

createdb domx
Configure backend .env — update backend/.env with your PostgreSQL credentials:

DATABASE_URL=postgresql://YOUR_USER:YOUR_PASSWORD@localhost:5432/domx
JWT_SECRET=your-secret-here
ENCRYPTION_KEY=base64-encoded-32-byte-key
Generate an encryption key:

node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
Migrate and seed roles/permissions:

cd backend
npm run migrate
npm run seed
npm run dev
Start the Electron app (separate terminal):

cd frontend
npm run dev
On first launch, the app will prompt you to create the owner account. This one-time setup registers the first user with the `owner` role and signs you in automatically. After that, use the login page for all subsequent sign-ins.

## Translate to German API

`POST /api/translate-to-german`

Translates a message into natural German using OpenRouter (`cognitivecomputations/dolphin-mistral-24b-venice-edition`). Existing callers that send only `text` continue to work unchanged.

### Request body

```json
{
  "text": "Message to translate",
  "history": [
    { "role": "user", "content": "Earlier fan message" },
    { "role": "assistant", "content": "Earlier creator reply" }
  ]
}
```

| Field | Required | Description |
| --- | --- | --- |
| `text` | Yes | The current message to translate. |
| `history` | No | Prior chat messages for conversation context. The translator uses a configurable window (8, 12, 20, 30, or 50) and defaults to 20. Invalid entries are ignored. |
| `platform` | No | Source platform. Fansly skips German translation. |
| `mode` | No | `strict`, `contextual`, or `protected`. Defaults to the translator setting. |
| `contextWindow` | No | History window override. |
| `creatorId` | No | Creator used for profile, terminology, and access checks. |
| `fanId` | No | Fan used for optional background context. |

### History message shape

Each history item must include:

- `role`: `"user"` or `"assistant"`
- `content`: non-empty string

The server keeps only the configured history window, in chronological order, and includes those messages as labeled `FAN` / `CREATOR` context plus a delimited `PROPOSED` line (not as chat turns, so the model translates instead of replying). Prompt version `2026-12-19.v4` follows the V4 translator rules: preserve the proposed meaning unless explicit context shows a contradiction, keep informal `du`, and return JSON internally so review metadata can be stored. Chat still sends only the German `translation` field.

### Response

```json
{
  "translatedText": "Translated German message",
  "eventId": "uuid-or-null",
  "meta": {
    "classification": "CORRECT",
    "riskLevel": "LOW",
    "requiresReview": false,
    "promptVersion": "2026-12-19.v4"
  }
}
```

### Example (with context)

```json
POST /api/translate-to-german
{
  "text": "I missed you today",
  "history": [
    { "role": "user", "content": "Hey, are you free tonight?" },
    { "role": "assistant", "content": "Maybe. What do you want?" }
  ]
}
```

If `history` is omitted, the endpoint behaves the same as before and translates only the provided `text`.

The chat UIs collect the selected history window before send, map fan messages to `user` and creator messages to `assistant`, and use the original German bubble text (not the English translation overlay).