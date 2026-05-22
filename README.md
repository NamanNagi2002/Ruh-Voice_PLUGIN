# @ruh/voice-skill

OpenClaw plugin that makes any builder-v2 agent voice-compatible. Adds phone-call
capability (place, receive, transcribe, DTMF) by proxying to the Ruh Voice
platform.

> **Status:** v0.2.0 — Stage 1–4 of the
> [one-token onboarding TRD](../docs/RUH_VOICE_ONE_TOKEN_TRD.md) are
> shipped. Onboarding is now a single token (no separate tenant id /
> webhook secret / mcp url required). Implements `place_call` and
> `get_transcript` as reference skills; the remaining five are
> stub-easy to add (one runner entry + one skill folder).
> See [CHANGELOG.md](./CHANGELOG.md) for the 0.1 → 0.2 deltas.

## What this gives an agent

Once `@ruh/voice-skill` is added to an agent's `openclaw.json`:

- Seven new workflow steps: `voice.place_call`, `voice.speak_in_call`,
  `voice.collect_dtmf`, `voice.end_call`, `voice.get_transcript`,
  `voice.list_calls`, `voice.get_recording_url`.
- Five new triggers: `voice.inbound_call`, `voice.transcript_chunk`,
  `voice.dtmf_received`, `voice.call_ended`, `voice.call_failed`.
- Two result tables: `result_voice_call`, `result_voice_event_log`.
- One webhook route mounted at `${AGENT_PUBLIC_URL}/voice/events`.

The agent never touches Twilio, LiveKit, or `call-service` directly.

## Architecture

```
agent workflow.yaml
    │
    ▼
OpenClaw gateway
    │  (loads this plugin)
    ▼
@ruh/voice-skill
  ├── src/index.ts          ← registers voice.* methods + /voice/events route
  ├── src/mcp-client.ts     ← HTTP client for ruh-voice-mcp (TS, used in tests)
  ├── src/webhook-router.ts ← HMAC verify, dedup, trigger dispatch
  ├── skills/<skill>/run.sh ← bash → python runner
  └── python-runner/        ← shared Python MCP client + skill dispatcher
            │
            ▼
   ruh-voice-mcp  (hosted by Ruh Voice)
            │
            ▼
   voice-api-gateway → call-service → LiveKit / Twilio
```

See [`docs/RUH_VOICE_BUILDER_SKILL_TRD.md`](../docs/RUH_VOICE_BUILDER_SKILL_TRD.md)
for the full architecture and the [design proposal](../docs/RUH_VOICE_AS_BUILDER_SKILL.md)
for the product framing.

## Quick start (consume in an OpenClaw agent)

```bash
openclaw plugins install @ruh/voice-skill
```

### Onboarding (v0.2.0 — recommended single-token shape)

Get a token by either:

- Toggling **Voice** on a conversation in
  [agent-builder](../agent-builder) (added in Stage 4), or
- Running `voice-admin tenants create --name "My Agent"` on the host
  that runs ruh-voice-mcp, or
- POSTing to the platform's `/admin/tenants/provision` endpoint

All three return a single value — `RUH_VOICE_TOKEN` — that resolves
on the MCP side to the tenant id, default caller-ID number, webhook
secret, and MCP URL.

Required env var on the host gateway:

```env
RUH_VOICE_TOKEN=rv_live_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

That's it. The plugin auto-derives everything else by calling
`GET /me` on the MCP at install time.

### Legacy (v0.1.x) — supported through the 60-day deprecation window

Existing tenants on the five-value setup keep working:

```env
RUH_VOICE_API_KEY=rv_live_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
RUH_VOICE_TENANT_ID=ten_xxxxxxxx
RUH_VOICE_MCP_URL=https://mcp.ruh.ai/voice
RUH_VOICE_WEBHOOK_SECRET=rv_whsec_xxxxxxxxxxxxxxxx
RUH_VOICE_DEFAULT_FROM_NUMBER=+15550001234         # optional
```

The plugin reads `RUH_VOICE_TOKEN` first, then falls back to
`RUH_VOICE_API_KEY`. The webhook secret is optional in v0.2.x — only
required if the agent registers a webhook route. Outbound-only agents
can omit it.

Use in a workflow:

```yaml
triggers:
  - type: order_shipped
    steps:
      - id: notify
        skill: voice.place_call
        with:
          to: "${context.customer_phone}"
          mode: notify
          message: "Hello, your order ${context.order_id} has shipped."
```

## Quick start (local dev)

```bash
git clone https://github.com/ruh-ai/voice-skill
cd voice-skill
npm install
npm run build
npm test
```

To run the Python runner directly against a local Ruh Voice MCP server:

```bash
export RUH_VOICE_API_KEY=rv_live_...
export RUH_VOICE_TENANT_ID=ten_local
export RUH_VOICE_MCP_URL=http://localhost:8000/voice
export RUN_ID=manual-$(date +%s)

echo '{"to":"+919999999999","mode":"notify","message":"Hello from a dev box."}' \
  > /tmp/voice_place_call_${RUN_ID}.json

bash skills/place_call/run.sh

cat /tmp/voice_place_call_${RUN_ID}.json
```

## Project layout

```
.
├── package.json              # npm package — published to npm
├── openclaw.plugin.json      # plugin manifest the host reads
├── tsconfig.json
├── src/
│   ├── index.ts              # plugin entrypoint (registers methods + webhook route)
│   ├── mcp-client.ts         # TS HTTP client (used in tests, optional for skills)
│   ├── webhook-router.ts     # /voice/events HMAC verify + dedup + dispatch
│   ├── result-schema.ts      # result_voice_* table contribs
│   ├── trigger-types.ts      # canonical trigger names
│   └── types.ts              # shared TS types matching the JSON contracts
├── skills/
│   ├── place_call/           # SKILL.md + contract.json + run.sh
│   └── get_transcript/       # ditto
├── python-runner/
│   ├── pyproject.toml
│   └── ruh_voice_skill/
│       ├── mcp_client.py     # httpx client mirroring src/mcp-client.ts
│       └── runner.py         # `python3 -m ruh_voice_skill.runner --skill ...`
└── tests/
    └── webhook-router.test.ts
```

## Adding a new skill

To add (e.g.) `voice.transfer_call`:

1. Add a row to `TOOL_MAP` in `python-runner/ruh_voice_skill/runner.py`:
   ```python
   "transfer_call": ("voice.transfer_call", _identity),
   ```
2. Add a method to `src/mcp-client.ts` and re-export the relevant types.
3. Add a tool name to `contracts.tools` in `openclaw.plugin.json`.
4. Create `skills/transfer_call/{SKILL.md, contract.json, run.sh}` —
   copy from `place_call/` and edit the file names + body.
5. Bump `version` in `package.json`.

## Authentication

- **Plugin → MCP (v0.2+):** `Authorization: Bearer ${RUH_VOICE_TOKEN}`.
  The MCP resolves the token to a tenant; `X-Ruh-Tenant` is no longer
  required. Legacy `RUH_VOICE_API_KEY` + `X-Ruh-Tenant` still accepted
  during the deprecation window.
- **MCP → plugin webhook:** `X-Ruh-Signature: sha256=<hex>` over the
  raw request body, signed with `RUH_VOICE_WEBHOOK_SECRET`. Replay
  window 5 minutes; `X-Ruh-Delivery: <event_id>` for dedup. The
  webhook secret is now optional — outbound-only agents that never
  register a webhook route can leave it unset.

## Versioning

Semver. Major bumps when:
- A skill's `contract.json` input/output shape changes incompatibly, or
- A webhook envelope field is removed, or
- The plugin SDK's `openclaw` peer-dep bumps major.

The hosted Ruh Voice MCP server preserves N-1 tool surface for 6 months
after a breaking change so plugin upgrades can land independently.

## Failure modes

| Symptom in agent workflow | Likely cause | Where to look |
|---|---|---|
| Skill exits 1 with `error_code: config_error` | Missing `RUH_VOICE_*` env var | Host gateway env |
| `error_code: mcp_error` HTTP 401 | API key revoked or rotated | `voice.ruh.ai` dashboard |
| `error_code: destination_not_verified` | Trial tenant, caller ID not on allowlist | Twilio Console → Verified Caller IDs |
| `error_code: daily_cap_exceeded` | Tenant over daily-minute budget | `voice.ruh.ai/usage` |
| `voice.inbound_call` trigger never fires | Webhook URL not reachable from Ruh Voice | Check ngrok / k8s ingress; Ruh Voice retries 5× over 6h |
| `voice.transcript_chunk` arrives but `is_final=false` for too long | STT struggling on noisy audio | Lower noise or wait for `outcome=completed` event |

## License

Apache-2.0.
