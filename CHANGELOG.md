# Changelog

All notable changes to `@ruh/voice-skill`. Follows [Keep a Changelog](https://keepachangelog.com/) and [Semantic Versioning](https://semver.org/).

## [0.2.0] — 2026-05-21

The one-token onboarding release. Stages 1–4 of the
[auth-simplification TRD](../docs/RUH_VOICE_ONE_TOKEN_TRD.md).

### Added

- **Single-token onboarding.** A new `RUH_VOICE_TOKEN` env var
  replaces the previous five-value setup (`RUH_VOICE_TENANT_ID` +
  `RUH_VOICE_API_KEY` + `RUH_VOICE_WEBHOOK_SECRET` + `RUH_VOICE_MCP_URL` +
  `RUH_VOICE_DEFAULT_FROM_NUMBER`). The plugin auto-resolves the rest
  by hitting `GET /me` on the MCP at install time.
- **Agent-builder UI integration.** Voice channel can now be toggled
  per-conversation from the agent-builder header (mirrors the Share
  button). Stage 4 of the TRD; lives in the `agent-builder` repo.
- **Phone-number pool.** New tenants atomically claim a pre-provisioned
  number from a pool maintained by `voice-admin numbers purchase`.
  Race-safe under concurrent admins via
  `SELECT … FOR UPDATE SKIP LOCKED`. Empty-pool path is graceful —
  the tenant is created without a default caller ID and ops can claim
  one later with `voice-admin numbers claim <tenant_id>`.

### Changed

- `RUH_VOICE_WEBHOOK_SECRET` is now **optional**. Outbound-only agents
  that never register a webhook route can omit it; the plugin only
  enforces the secret when `registerWebhookRoute()` is wired.
- `X-Ruh-Tenant` HTTP header is no longer required. The MCP resolves
  the tenant from the bearer token. Legacy callers still accepted
  during the 60-day deprecation window.

### Deprecated

- `RUH_VOICE_API_KEY` (in favor of `RUH_VOICE_TOKEN`). Supported through
  the 60-day window. Both names point at the same secret; `RUH_VOICE_TOKEN`
  is read first.
- `RUH_VOICE_TENANT_ID`. The plugin no longer needs it once
  `RUH_VOICE_TOKEN` is set. Kept in the legacy code path so existing
  deployments keep working.

### Compatibility

- **Backward compatible** for v0.1.x consumers. No action required to
  upgrade beyond `npm install @ruh/voice-skill@0.2.0`.
- New consumers SHOULD use `RUH_VOICE_TOKEN` exclusively. The
  manifest's `channelEnvVars` now lists only
  `RUH_VOICE_TOKEN` + `RUH_VOICE_MCP_URL`.

### Migration path

1. Visit `voice.ruh.ai` (or run `voice-admin tenants show <tenant_id>`)
   to retrieve your token — the value is identical to the existing
   `RUH_VOICE_API_KEY`, so no rotation is required to switch.
2. Replace `RUH_VOICE_API_KEY` with `RUH_VOICE_TOKEN` in your `.env`.
3. Drop `RUH_VOICE_TENANT_ID` — the plugin will derive it.
4. Drop `RUH_VOICE_WEBHOOK_SECRET` if your agent doesn't receive
   webhook events.

## [0.1.0] — 2026-05-12

Initial release. Phase 1+2 scope of the
[builder-skill TRD](../docs/RUH_VOICE_BUILDER_SKILL_TRD.md).

### Added

- Seven workflow steps: `voice.place_call`, `voice.speak_in_call`,
  `voice.collect_dtmf`, `voice.end_call`, `voice.get_transcript`,
  `voice.list_calls`, `voice.get_recording_url`.
- Five triggers: `voice.inbound_call`, `voice.transcript_chunk`,
  `voice.dtmf_received`, `voice.call_ended`, `voice.call_failed`.
- Two result tables: `result_voice_call`, `result_voice_event_log`.
- One webhook route at `${AGENT_PUBLIC_URL}/voice/events`.
- Reference implementations of `place_call` and `get_transcript`
  skills (the remaining five are stub-easy to add).
- Five-env-var setup for plugin → MCP auth.
