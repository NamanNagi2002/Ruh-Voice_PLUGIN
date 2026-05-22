---
id: end_call
name: End Active Call
version: 1.0.0
description: Hang up an active call.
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
input_path: /tmp/voice_end_call_${RUN_ID}.json
output_path: /tmp/voice_end_call_${RUN_ID}.json
depends_on: [place_call]
---

## Purpose

Hang up an active call. Idempotent — calling this on an already-ended
call is a no-op success. A `voice.call_ended` trigger fires when the
call actually terminates (could be from this skill, from the caller
hanging up, or from a Twilio-side disconnect).

## I/O contract

**Input:**

```json
{ "call_id": "rv_call_01h7m..." }
```

**Success output:**

```json
{ "ok": true, "ended_at": "2026-05-16T07:02:34.567Z" }
```

**Error output:**

```json
{ "ok": false, "error_code": "call_not_found", "error_message": "...", "retryable": false }
```

## Notes

- Always idempotent. Re-ending a completed call returns `ok: true` with
  the original `ended_at`.
- Recording (if enabled for the tenant) is finalized and uploaded
  asynchronously after this call. Use `voice.get_recording_url` once
  the `voice.call_ended` trigger fires with `outcome: "completed"`.
