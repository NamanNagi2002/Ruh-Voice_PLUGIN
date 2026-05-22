---
id: speak_in_call
name: Speak in Active Call
version: 1.0.0
description: Synthesize a TTS message inside an already-connected call.
user_invocable: false
always: true
requires:
  bins: [bash, python3]
  env:
    - RUN_ID
    - RUH_VOICE_API_KEY
    - RUH_VOICE_TENANT_ID
    - RUH_VOICE_MCP_URL
primary_env: RUH_VOICE_API_KEY
input_path: /tmp/voice_speak_in_call_${RUN_ID}.json
output_path: /tmp/voice_speak_in_call_${RUN_ID}.json
depends_on: [place_call]
---

## Purpose

Speak a message during an already-active call. Use for multi-turn
conversational flows: agent says something → caller responds (transcript
chunks arrive via `voice.transcript_chunk` trigger) → agent says the next
thing.

This skill returns as soon as the TTS is queued; the message may still
be playing when the response comes back. To detect "done speaking" listen
for the `voice.transcript_chunk` event with `speaker: "agent"` and
`is_final: true`.

## I/O contract

**Input:**

```json
{
  "call_id": "rv_call_01h7m...",
  "message": "Got it. Logged as ticket SUP-42. Is there anything else?"
}
```

**Success output:**

```json
{ "ok": true, "spoke_at": "2026-05-16T07:01:23.456Z" }
```

**Error output:**

```json
{ "ok": false, "error_code": "call_not_active", "error_message": "...", "retryable": false }
```

## Notes

- Only valid for calls in `answered` state. Calls in `queued`/`ringing`/
  `completed` return `call_not_active`.
- For real-time turn-taking, prefer the SSE/WebSocket variant once Phase 2
  ships — HTTP per turn adds ~200ms latency.
- TTS provider is per-tenant; default is the Ruh Voice managed voice.
  Override via the tenant config at `voice.ruh.ai/dashboard/voices`.
