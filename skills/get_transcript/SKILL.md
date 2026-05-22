---
id: get_transcript
name: Get Call Transcript
version: 1.0.0
description: Fetch the speaker-labeled transcript for a completed (or in-progress) call.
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
input_path: /tmp/voice_get_transcript_${RUN_ID}.json
output_path: /tmp/voice_get_transcript_${RUN_ID}.json
depends_on: [place_call]
---

## Purpose

Returns the full speaker-labeled transcript for a `call_id`. For
in-progress calls, returns whatever has been transcribed so far.

For real-time streaming, subscribe to the `voice.transcript_chunk` trigger
instead — this skill is for one-shot fetches after a call completes.

## I/O contract

**Input:**

```json
{ "call_id": "rv_call_01h7m..." }
```

**Success output:**

```json
{
  "ok": true,
  "call_id": "rv_call_01h7m...",
  "duration_seconds": 87,
  "transcript": [
    { "speaker": "agent",  "text": "Hi, this is Ruh Support…", "timestamp_ms": 0 },
    { "speaker": "caller", "text": "Yes, I'd like to confirm.", "timestamp_ms": 4321 }
  ]
}
```

**Error output:**

```json
{ "ok": false, "error_code": "call_not_found", "error_message": "...", "retryable": false }
```

## Notes

- Transcripts are retained per the tenant's retention policy (default 90 days).
- After retention expires, this skill returns `error_code=transcript_expired`.
