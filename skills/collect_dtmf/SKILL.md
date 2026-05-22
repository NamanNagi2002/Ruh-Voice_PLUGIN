---
id: collect_dtmf
name: Collect DTMF Digits
version: 1.0.0
description: Prompt the caller and collect keypad digits.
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
input_path: /tmp/voice_collect_dtmf_${RUN_ID}.json
output_path: /tmp/voice_collect_dtmf_${RUN_ID}.json
depends_on: [place_call]
---

## Purpose

Speak a prompt and collect digits the caller presses on their keypad.
Returns a `collection_id` synchronously; the actual digits arrive via
the `voice.dtmf_received` trigger so the workflow can pick them up
asynchronously.

Typical use cases: PIN entry, menu selection, phone-number capture.

## I/O contract

**Input:**

```json
{
  "call_id": "rv_call_01h7m...",
  "prompt": "Please enter your 4-digit PIN followed by the pound key.",
  "max_digits": 4,
  "timeout_seconds": 15,
  "terminator": "#"
}
```

`max_digits` is required. `timeout_seconds` defaults to 10. `terminator`
is optional; if present, collection stops on that key even if `max_digits`
hasn't been reached.

**Success output (sync ack):**

```json
{ "ok": true, "collection_id": "rv_dtmf_abc123" }
```

**Error output:**

```json
{ "ok": false, "error_code": "call_not_active", "error_message": "...", "retryable": false }
```

## Receiving the digits

The actual keypad input arrives as a `voice.dtmf_received` trigger:

```json
{
  "type": "voice.dtmf_received",
  "data": {
    "call_id": "rv_call_01h7m...",
    "collection_id": "rv_dtmf_abc123",
    "digits": "4321"
  }
}
```

Match the `collection_id` from your sync output to the trigger payload
to correlate request and response.

## Notes

- If the caller hangs up mid-collection or the timeout expires, the
  `voice.dtmf_received` trigger fires with whatever digits were captured
  (possibly empty). No separate timeout event.
- DTMF tones are not transcribed — they appear only in this trigger,
  not in `voice.transcript_chunk`.
