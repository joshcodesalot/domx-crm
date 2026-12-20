# DOMX AI chatter

Conversation service for one creator account at a time. It is not a production deployment: packaged creator profiles stay pending until an operator sets `profile_approval` to `approved`, platform delivery is not connected, and the 40 scenario fixtures plus 16 policy fixtures have not been scored against a live model.

## Setup

1. Create a Postgres database and set `DATABASE_URL`.
2. Copy `.env.example` to `.env`. Set `OPENROUTER_API_KEY` and `AI_CHATTER_SERVICE_TOKEN` on the server. Do not commit those values.
3. Apply migrations:

```bash
npm install
npm run migrate
```

4. Start the API and worker:

```bash
npm start
```

The default model is `cognitivecomputations/dolphin-mistral-24b-venice-edition`. Calls are plain chat completions. The service does not send JSON schema or tool definitions. Returned JSON is parsed and checked in the application.

Open `http://127.0.0.1:4100/hq` after the API is running. The page asks for `AI_CHATTER_SERVICE_TOKEN` and then shows the queue, fan messages, stage calls, and drafts or replies. `npm run chat` waits up to 6 minutes and prints each stage as it starts or fails.

`npm test` uses an in-memory store and a fake model. It does not call OpenRouter or a platform.

## Account configuration

Every inbound event must include a trusted account. The fan message cannot choose these fields.

- `tenant_id`, `platform`, `creator_account_id`, `fan_id`
- `profile_key` and `profile_approval`

`platform` must be `telegram`, `maloum`, `4based`, `fansly`, or `onlyfans`. Any other or missing platform is a configuration error.

Prompt wording lives in `src/workflow/prompts.ts`. The create, check, and offer templates already receive the fan name, fan notes, the last 20 messages with timestamps, and the model tone sheet. Edit those strings in that file. The stored prompt version is `promptVersion` in the same file. Training scenarios and the reference fixtures are not prompt input.

Creator profiles live in `content/profiles/`. Only the configured profile file is loaded, and that text is the model tone sheet. `pending` is not treated as approved.

Blank fan-note fields mean unknown. Model proposals cannot mark adult access, VIP, payment, delivery, ownership, or entitlements as verified.

Prompt version 3 treats missing personal details as optional conversation context, not a questionnaire. Only filled notes are shown to the model. Lucia's profile includes examples of her warm, playful texting voice; they demonstrate style and are never facts about the active conversation. Normal phrases such as "of course" are allowed, and valid drafts retain their exact wording. Adult eligibility and creator limits still apply.

## Operation

`POST /v1/events` with `Authorization: Bearer $AI_CHATTER_SERVICE_TOKEN` stores the fan message and queues one turn. The worker creates a reply and checks it. Permitted offers go through catalog validation followed by a final check with the catalog attached. Repetitive replies or off-topic service wording receive at most one additional contextual check. An unresolved voice problem leaves a draft for review; there is no random fallback reply. Sending stays in the application, after a short human delay. Only the final reply can be handed to a messaging adapter.

Run `npm test` for all root and nested tests, and `npm run typecheck` for TypeScript checks. Tests use scripted model responses; passing them does not establish live conversation quality.

Telegram and the other platforms have separate adapters. Both currently return `unavailable` and do not mark a message delivered. A timeout stays uncertain. Confirmed delivery is stored only after an adapter acknowledgement.

Missing `send_reply`, catalog, payment, or fulfillment configuration blocks that action. The service can still keep a clarification draft. It does not charge, unlock media, or complete a handoff from model text.

Stage rows store latency, provider token counts when OpenRouter returns them, provider cost only when the response includes it, failures, a short redacted provider error, and the prompt and profile versions. Estimated prompt size is stored separately and is not usage or cost. Logs do not include the API key or message text. The operator page is allowed to show message text to a caller who has the service token.

## Remaining dependencies

- No live OpenRouter evaluation has been recorded. Fixture scores are not measured results.
- Telegram, Fansly, Maloum, and 4based sending are not wired to DomX. The adapters report that explicitly.
- Packaged profiles are candidates. An operator must set `profile_approval` to `approved` on the account.
- No fulfillment runbooks are included. Fulfillment requests stay blocked.
- The service uses its own database, not the main DomX application database.
