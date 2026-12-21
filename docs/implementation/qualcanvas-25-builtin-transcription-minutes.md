# QualCanvas Built-In Transcription Minutes (`qualcanvas-25`)

> **Retired (PR #324 / B156 #4):** The server-key Whisper transcription fallback was removed.
> `BUILT_IN_TRANSCRIPTION_MINUTES_ENABLED`, `BUILT_IN_TRANSCRIPTION_OPENAI_API_KEY`,
> `BUILT_IN_TRANSCRIPTION_MINUTES_JSON`, `source: "built-in"`, `feature = "transcribe-builtin"`,
> and `409 BUILT_IN_TRANSCRIPTION_EXHAUSTED` no longer exist in the codebase. All transcription
> runs on the customer's own OpenAI key (`apps/backend/src/utils/aiKeys.ts`). The notes below
> are kept as historical context only.

## Feature flag (default OFF)

Built-in transcription minutes stay completely off until both environment variables are set on the backend:

- `BUILT_IN_TRANSCRIPTION_MINUTES_ENABLED=true`
- `BUILT_IN_TRANSCRIPTION_OPENAI_API_KEY=<key>`
- Optional override: `BUILT_IN_TRANSCRIPTION_MINUTES_JSON={"free":0,"student":60,"solo":120,"pro":300,"team":600}`

When the flag is unset or anything other than `"true"`, transcription continues to run strictly on the customer's own OpenAI key (`utils/aiKeys.ts`).

## Default monthly allowances and maximum cost per active user

At OpenAI Whisper's published `$0.006 / minute` rate (`WHISPER_USD_PER_MINUTE`):

| Plan            | Monthly minutes | Max Whisper cost / user / month |
| --------------- | --------------: | ------------------------------: |
| Free            |           0 min |                           $0.00 |
| Student ($5/mo) |          60 min |                           $0.36 |
| Solo ($9.99/mo) |         120 min |                           $0.72 |
| Pro             |         300 min |                           $1.80 |
| Team            |         600 min |                           $3.60 |

## Resolution order when enabled

1. Requester's own OpenAI key (`source: "own"`).
2. Canvas owner's shared OpenAI key (`source: "canvas-owner"`).
3. Built-in transcription minutes for the canvas owner's plan (`source: "built-in"`), metered per calendar month in `AiUsage` under `feature = "transcribe-builtin"`. Once remaining minutes reach 0, the route returns `409 BUILT_IN_TRANSCRIPTION_EXHAUSTED` and prompts the user to connect their own OpenAI key.
