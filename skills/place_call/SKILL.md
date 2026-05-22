---
id: place_call
name: Place Voice Call
version: 1.0.0
description: Initiate an outbound phone call (notify or conversational mode) via Ruh Voice.
user_invocable: false
always: true
requires:
  bins: [bash, python3]
  env:
    - RUN_ID
    - RUH_VOICE_API_KEY
    - RUH_VOICE_TENANT_ID
    - RUH_VOICE_MCP_URL
    - RUH_VOICE_DEFAULT_FROM_NUMBER  # optional
primary_env: RUH_VOICE_API_KEY
input_path: /tmp/voice_place_call_${RUN_ID}.json
output_path: /tmp/voice_place_call_${RUN_ID}.json
depends_on: []
---

## Purpose

Place an outbound phone call. Two modes:

- **`notify`** — fire-and-forget. Twilio dials the destination, plays the
  `message` as TTS, hangs up. Use for confirmations, alerts, reminders.
- **`conversation`** — call is opened, agent can call `voice.speak_in_call`,
  `voice.collect_dtmf` etc. Use for IVR or back-and-forth flows.

## I/O contract

**Input** (`/tmp/voice_place_call_${RUN_ID}.json`):

```json
{
  "to": "+919999999999",
  "from": "+12086184949",
  "mode": "notify",
  "message": "Your appointment is confirmed for tomorrow at 2pm.",
  "callback_url": "https://agent.example.com/voice/events",
  "metadata": { "any": "json" }
}
```

`from` is optional; falls back to `RUH_VOICE_DEFAULT_FROM_NUMBER` env if set.
`callback_url` is optional; if omitted, async events for this call won't be delivered.
`metadata` is optional; echoed back on every subsequent event for the call.

**Success output:**

```json
{
  "ok": true,
  "call_id": "rv_call_01h7m...",
  "status": "queued",
  "estimated_start_time": "2026-05-16T08:30:00Z"
}
```

**Error output (e.g. trial account, unverified destination):**

```json
{
  "ok": false,
  "error_code": "destination_not_verified",
  "error_message": "Destination +91… is not a verified caller ID on a trial account.",
  "retryable": false
}
```

## Notes

- Twilio trial accounts reject calls to unverified caller IDs. Either upgrade
  the Twilio account or verify the destination at twilio.com/console.
- For multi-turn `conversation` flows, follow up with `voice.speak_in_call`
  while listening to the `voice.transcript_chunk` webhook trigger.
- `result_voice_call` is upserted with `status=queued` at insert; subsequent
  webhook events drive the row's status through `ringing → answered → completed`.
