---
id: get_recording_url
name: Get Recording URL
version: 1.0.0
description: Returns a short-lived presigned URL for the call's audio recording.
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
input_path: /tmp/voice_get_recording_url_${RUN_ID}.json
output_path: /tmp/voice_get_recording_url_${RUN_ID}.json
depends_on: [place_call]
---

## Purpose

Returns a short-lived presigned URL pointing at the audio recording for
a given `call_id`. Use this when you need to:

- Hand a customer-support reviewer a downloadable audio file
- Pipe the recording to a separate analysis pipeline
- Archive recordings into your own storage

Recordings only exist if the tenant has recording enabled (default: on
for paid tiers, off for trial). For trial accounts this skill returns
`error_code=recording_not_enabled`.

## I/O contract

**Input:**

```json
{ "call_id": "rv_call_01h7m..." }
```

**Success output:**

```json
{
  "ok": true,
  "recording_url": "https://recordings.ruh.ai/ten_abc/rv_call_01h7m.mp3?X-Amz-Signature=…",
  "expires_at": "2026-05-16T08:30:00Z",
  "duration_seconds": 87,
  "content_type": "audio/mpeg",
  "size_bytes": 1392640
}
```

**Error outputs:**

```json
{ "ok": false, "error_code": "recording_not_enabled", "retryable": false }
{ "ok": false, "error_code": "call_not_found",        "retryable": false }
{ "ok": false, "error_code": "recording_expired",     "retryable": false }
{ "ok": false, "error_code": "recording_not_ready",   "retryable": true }
```

`recording_not_ready` means the call just ended and the upload to
storage hasn't finished yet. Retry after 30 seconds.

## Notes

- Presigned URLs expire after 15 minutes by default. Re-fetch via this
  skill if a longer-lived link is needed.
- Recordings are retained per the tenant's policy (default 90 days).
  After that, `recording_expired` is returned permanently.
- URL is single-tenant scoped; sharing it externally is fine but expect
  the access window to be short.
