---
id: list_calls
name: List Calls
version: 1.0.0
description: Query the tenant's call history with optional filters.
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
input_path: /tmp/voice_list_calls_${RUN_ID}.json
output_path: /tmp/voice_list_calls_${RUN_ID}.json
depends_on: []
---

## Purpose

Returns a paginated list of calls for the authenticated tenant. Useful
for audit dashboards, daily reports, or building "recent calls" features
into agents.

Read-only — does not write any result tables.

## I/O contract

**Input** (all fields optional):

```json
{
  "from": "2026-05-01T00:00:00Z",
  "to":   "2026-05-16T23:59:59Z",
  "status": "completed",
  "direction": "outbound",
  "to_number": "+919999999999",
  "limit": 50,
  "cursor": "opaque-pagination-cursor-from-previous-response"
}
```

`status` ∈ {`queued`, `ringing`, `answered`, `completed`, `failed`,
`cancelled`, `no_answer`}.
`direction` ∈ {`outbound`, `inbound`}.
Default `limit` is 50, maximum 200.

**Success output:**

```json
{
  "ok": true,
  "calls": [
    {
      "call_id": "rv_call_01h7m...",
      "direction": "outbound",
      "mode": "notify",
      "from_number": "+12086184949",
      "to_number": "+919999999999",
      "status": "completed",
      "duration_seconds": 87,
      "created_at": "2026-05-15T14:23:45Z"
    }
  ],
  "next_cursor": "opaque-cursor-or-null"
}
```

`next_cursor` is `null` when there are no more pages.

## Notes

- Tenant isolation: this skill only ever returns calls for the tenant
  identified by `RUH_VOICE_TENANT_ID`. Cross-tenant queries are rejected
  by `voice-api-gateway`.
- For very large result sets, paginate with `cursor`. Server may impose
  a max page-window of 90 days.
