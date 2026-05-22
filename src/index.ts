/**
 * @ruh/voice-skill — OpenClaw plugin entrypoint.
 *
 * Loaded by the OpenClaw gateway at boot (per the `extensions` field in
 * package.json). Responsibilities:
 *
 *   1. Register the seven voice.* gateway methods that proxy to ruh-voice-mcp.
 *   2. Mount a webhook route at /voice/events for inbound events from Ruh Voice.
 *   3. Surface result-schema definitions to the host bundler so consuming
 *      agents get result_voice_call + result_voice_event_log automatically.
 *
 * The plugin is designed to **fail soft** when OpenClaw isn't available
 * (e.g. when consumed as a plain library in tests). All registration calls
 * are wrapped in feature-detection.
 */

import { RuhVoiceMcpClient } from "./mcp-client.js";
import { WebhookRouter } from "./webhook-router.js";
import { ALL_TABLES } from "./result-schema.js";
import { ALL_TRIGGERS } from "./trigger-types.js";
import type { TriggerName } from "./trigger-types.js";
import type { VoiceWebhookEnvelope } from "./types.js";

// ---- OpenClaw plugin SDK surface (loosely typed via duck typing) ----
//
// The plugin SDK shape is moving fast (we've seen at least three minor
// versions of `@openclaw/plugin-sdk` in the months between PoC and
// shipping). We avoid a hard import to stay compatible across versions.

interface ToolDefinition {
  // Tool identifier the LLM sees. We use voice.* matching the gateway method.
  name: string;
  // Optional human-friendly title shown in the dashboard UI.
  title?: string;
  // What the tool does, in plain language. The LLM uses this to decide when to call it.
  description: string;
  // JSON Schema describing the tool's input shape. The LLM validates against
  // this before calling.
  parameters: Record<string, unknown>;
  // Optional grouping/category in the UI (e.g. "voice").
  category?: string;
  // The handler the host invokes when the agent's LLM picks this tool.
  // Returns the tool result as a plain object the host serializes to JSON.
  execute: (input: unknown) => Promise<unknown>;
}

interface PluginApi {
  registerGatewayMethod?: (
    name: string,
    handler: (ctx: { params: unknown; tenantId?: string; respond: (v: unknown) => void }) => Promise<void> | void,
  ) => void;
  // OpenClaw 2026.5+ surfaces a registerTool that adds the tool to the
  // agent's LLM-visible catalog. Calling both registerGatewayMethod (for
  // direct RPC) and registerTool (for dashboard/LLM chat) is the canonical
  // pattern — the stock voice-call plugin does both.
  registerTool?: (tool: ToolDefinition) => void;
  registerWebhookRoute?: (
    path: string,
    handler: (req: { rawBody: Buffer; headers: Record<string, string | string[]> }) => Promise<{ status: number; body: string }> | { status: number; body: string },
  ) => void;
  registerResultSchema?: (tables: unknown) => void;
  emitTrigger?: (
    name: string,
    payload: Record<string, unknown>,
  ) => void;
  env?: Record<string, string | undefined>;
  // Per-plugin config injected by OpenClaw based on the manifest's
  // configSchema. Keys match the schema's `properties` names.
  config?: Record<string, string | undefined>;
  log?: { info: (...a: unknown[]) => void; warn: (...a: unknown[]) => void; error: (...a: unknown[]) => void };
}

export interface RegisterContext {
  api: PluginApi;
}

/**
 * OpenClaw calls this on plugin load. Some host versions look for a default
 * export, others for a named `register`. We export both to be safe.
 */
// OpenClaw 2026.5+ requires register() to be synchronous (it inspects the
// return value and rejects Promise-returning registers). The inner handlers
// stay async — they're invoked by the host later, not during register.
//
// Different host versions pass the api object differently: some pass
// `{ api: PluginApi }`, others pass the PluginApi directly. Normalize.
export function register(ctx?: RegisterContext | PluginApi): void {
  const api: PluginApi = (
    (ctx && typeof ctx === "object" && "api" in (ctx as Record<string, unknown>)
      ? (ctx as RegisterContext).api
      : (ctx as PluginApi))
  ) ?? ({} as PluginApi);
  // OpenClaw 2026.3.x runs plugins in a sandbox where `process` is undefined.
  // Prefer api.env (the host-provided env mapping) and api.config (values
  // entered via `openclaw configure` against our configSchema). Fall back to
  // globalThis.process.env only when running under a plain Node host.
  const hostEnv: Record<string, string | undefined> =
    (api.env as Record<string, string | undefined> | undefined) ??
    ((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env) ??
    {};
  // OpenClaw 2026.5+ uses `api.pluginConfig`; older versions used `api.config`.
  // Read either so we stay compatible.
  const hostConfig = (
    ((api as PluginApi & { pluginConfig?: Record<string, string | undefined> }).pluginConfig)
    ?? api.config
    ?? {}
  ) as Record<string, string | undefined>;
  // Stage 1 of the auth-simplification work: the tenant only has to ship
  // ONE secret — the token. The other fields (tenant_id, mcp_url,
  // webhook_secret, default_from_number) either default sensibly or are
  // derived server-side via /me. We still accept the legacy 5-value setup
  // so existing tenants don't break during the 60-day deprecation window.
  //
  // Resolution order, highest priority first:
  //   • config.token / env.RUH_VOICE_TOKEN — new shape
  //   • config.apiKey / env.RUH_VOICE_API_KEY — legacy shape
  const env: Record<string, string | undefined> = {
    RUH_VOICE_TOKEN:
      hostConfig.token
      ?? hostEnv.RUH_VOICE_TOKEN
      ?? hostConfig.apiKey
      ?? hostEnv.RUH_VOICE_API_KEY,
    // tenant_id is OPTIONAL now — the MCP derives it from the token. We
    // still pass it on outbound when present so cross-tenant impersonation
    // attempts get rejected with a clear error.
    RUH_VOICE_TENANT_ID: hostConfig.tenantId ?? hostEnv.RUH_VOICE_TENANT_ID,
    // MCP URL has a sensible production default — only override locally
    // or in self-hosted environments.
    RUH_VOICE_MCP_URL: hostConfig.mcpUrl ?? hostEnv.RUH_VOICE_MCP_URL,
    // Webhook secret stays per-tenant for HMAC signature verification
    // until Stage 2 of the simplification (where we switch to signing
    // with the token itself).
    RUH_VOICE_WEBHOOK_SECRET: hostConfig.webhookSecret ?? hostEnv.RUH_VOICE_WEBHOOK_SECRET,
    // Default from-number now lives on the tenant record server-side;
    // the env var is a manual override for self-hosted setups.
    RUH_VOICE_DEFAULT_FROM_NUMBER: hostConfig.fromNumber ?? hostEnv.RUH_VOICE_DEFAULT_FROM_NUMBER,
  };
  // OpenClaw 2026.5+ exposes `api.logger`; older versions used `api.log`.
  const log =
    ((api as PluginApi & { logger?: PluginApi["log"] }).logger)
    ?? api.log
    ?? consoleLogger();

  // Stage 1 simplification: only the token is required. tenant_id and
  // webhook_secret are optional inputs — the MCP derives the former from
  // the token, and the latter is only needed when the agent actually
  // receives webhook callbacks (which most agents do, but a one-shot
  // outbound-only agent doesn't).
  const token = env.RUH_VOICE_TOKEN;
  const tenantId = env.RUH_VOICE_TENANT_ID;
  const mcpUrl = env.RUH_VOICE_MCP_URL ?? "https://mcp.ruh.ai/voice";
  const webhookSecret = env.RUH_VOICE_WEBHOOK_SECRET;

  if (!token) {
    log.warn(
      "[ruh-voice] missing required RUH_VOICE_TOKEN (or legacy RUH_VOICE_API_KEY); plugin loaded in disabled state",
    );
    return;
  }
  if (!webhookSecret) {
    // Soft-warn rather than hard-fail: outbound-only agents work fine
    // without a webhook secret. We just won't be able to verify inbound
    // webhook signatures if/when they start arriving.
    log.warn(
      "[ruh-voice] no RUH_VOICE_WEBHOOK_SECRET configured; webhook signature verification will reject all inbound events. Outbound calls still work.",
    );
  }

  const mcp = new RuhVoiceMcpClient({
    baseUrl: mcpUrl,
    apiKey: token,
    // tenant_id is optional — the MCP derives it from the bearer token.
    // We still pass it when configured so the MCP's defense-in-depth
    // header check can flag misconfigurations.
    tenantId: tenantId ?? "",
  });

  // ---- Gateway methods (the seven skills) -------------------------------
  if (api.registerGatewayMethod) {
    api.registerGatewayMethod("voice.place_call", async ({ params, respond }) => {
      respond(await mcp.placeCall(params as Parameters<typeof mcp.placeCall>[0]));
    });
    api.registerGatewayMethod("voice.speak_in_call", async ({ params, respond }) => {
      respond(await mcp.speakInCall(params as Parameters<typeof mcp.speakInCall>[0]));
    });
    api.registerGatewayMethod("voice.collect_dtmf", async ({ params, respond }) => {
      respond(await mcp.collectDtmf(params as Parameters<typeof mcp.collectDtmf>[0]));
    });
    api.registerGatewayMethod("voice.end_call", async ({ params, respond }) => {
      respond(await mcp.endCall(params as Parameters<typeof mcp.endCall>[0]));
    });
    api.registerGatewayMethod("voice.get_transcript", async ({ params, respond }) => {
      respond(await mcp.getTranscript(params as Parameters<typeof mcp.getTranscript>[0]));
    });
    api.registerGatewayMethod("voice.list_calls", async ({ params, respond }) => {
      respond(await mcp.listCalls(params as Parameters<typeof mcp.listCalls>[0]));
    });
    api.registerGatewayMethod("voice.get_recording_url", async ({ params, respond }) => {
      respond(await mcp.getRecordingUrl(params as Parameters<typeof mcp.getRecordingUrl>[0]));
    });
    log.info("[ruh-voice] registered 7 gateway methods");
  }

  // ---- Agent tools (LLM-visible catalog) -------------------------------
  // Each gateway method also exposed as an agent-level tool so the LLM
  // running inside an OpenClaw agent's chat can pick it from the tool
  // catalog. Without this block the methods exist as gateway RPC only
  // (callable via `openclaw gateway call …`) and the dashboard's LLM has
  // no idea they're available.
  if (api.registerTool) {
    const fromNumberDefault = env.RUH_VOICE_DEFAULT_FROM_NUMBER;

    api.registerTool({
      name: "voice.place_call",
      title: "Place an outbound phone call",
      category: "voice",
      description:
        "Place an outbound phone call to a number and either speak a one-shot " +
        "notification (mode='notify') or open a conversation the agent can " +
        "continue with voice.speak_in_call (mode='conversation'). " +
        "Returns { call_id, status } the agent can pass to other voice.* tools.",
      parameters: {
        type: "object",
        required: ["to", "message"],
        properties: {
          to: { type: "string", description: "Destination phone number in E.164 (e.g. +15551234567)" },
          from: {
            type: "string",
            description:
              "Caller-ID phone number in E.164. Optional; falls back to the tenant's " +
              "default-from-number" + (fromNumberDefault ? ` (${fromNumberDefault})` : "") + ".",
          },
          mode: {
            type: "string",
            enum: ["notify", "conversation"],
            default: "notify",
            description:
              "'notify' speaks the message once and hangs up; 'conversation' keeps " +
              "the line open for back-and-forth.",
          },
          message: {
            type: "string",
            description:
              "For notify mode: the literal sentence to speak. For conversation " +
              "mode: the agent's system prompt / persona for the call.",
          },
          callback_url: {
            type: "string",
            description: "Optional URL to receive call lifecycle events for this specific call.",
          },
        },
      },
      execute: async (input) =>
        mcp.placeCall(input as Parameters<typeof mcp.placeCall>[0]),
    });

    api.registerTool({
      name: "voice.speak_in_call",
      title: "Inject TTS into an in-progress call",
      category: "voice",
      description:
        "While a call is live, make the agent speak the given message via TTS. " +
        "Useful to interject announcements, confirm an action, or steer a " +
        "conversation from outside the realtime LLM loop.",
      parameters: {
        type: "object",
        required: ["call_id", "message"],
        properties: {
          call_id: { type: "string", description: "The call_id returned by voice.place_call (or surfaced on an inbound trigger)." },
          message: { type: "string", description: "The exact text to speak. TTS provider/voice come from the call's existing config." },
        },
      },
      execute: async (input) =>
        mcp.speakInCall(input as Parameters<typeof mcp.speakInCall>[0]),
    });

    api.registerTool({
      name: "voice.collect_dtmf",
      title: "Prompt the caller and collect DTMF digits",
      category: "voice",
      description:
        "Speak a prompt and collect dialed digits from the caller. Returns a " +
        "collection_id; the actual digits arrive asynchronously via the " +
        "voice.dtmf_received trigger.",
      parameters: {
        type: "object",
        required: ["call_id", "prompt", "max_digits"],
        properties: {
          call_id: { type: "string" },
          prompt: { type: "string", description: "What to speak before listening for digits." },
          max_digits: { type: "integer", minimum: 1, description: "Stop collecting once this many digits have arrived." },
          timeout_seconds: { type: "integer", default: 10, description: "Give up after this many seconds of silence." },
          terminator: { type: "string", description: "Optional digit that terminates collection early (e.g. '#')." },
        },
      },
      execute: async (input) =>
        mcp.collectDtmf(input as Parameters<typeof mcp.collectDtmf>[0]),
    });

    api.registerTool({
      name: "voice.end_call",
      title: "Hang up a live call",
      category: "voice",
      description:
        "Politely end an in-progress call. Use after the agent has finished " +
        "speaking or when the caller has indicated they're done. Idempotent — " +
        "safe to call on already-ended calls.",
      parameters: {
        type: "object",
        required: ["call_id"],
        properties: {
          call_id: { type: "string" },
        },
      },
      execute: async (input) =>
        mcp.endCall(input as Parameters<typeof mcp.endCall>[0]),
    });

    api.registerTool({
      name: "voice.get_transcript",
      title: "Fetch a call's transcript",
      category: "voice",
      description:
        "Get the timestamped transcript for a completed call. Returns text " +
        "segments with speaker (caller|agent) and timing.",
      parameters: {
        type: "object",
        required: ["call_id"],
        properties: {
          call_id: { type: "string" },
        },
      },
      execute: async (input) =>
        mcp.getTranscript(input as Parameters<typeof mcp.getTranscript>[0]),
    });

    api.registerTool({
      name: "voice.list_calls",
      title: "List recent calls",
      category: "voice",
      description:
        "List recent calls for this tenant, newest first. Useful for the agent " +
        "to find a prior call_id when the caller references 'the call we had earlier'.",
      parameters: {
        type: "object",
        properties: {
          limit: { type: "integer", default: 20, minimum: 1, maximum: 100 },
          before: { type: "string", description: "ISO timestamp; only return calls created before this." },
        },
      },
      execute: async (input) =>
        mcp.listCalls(input as Parameters<typeof mcp.listCalls>[0]),
    });

    api.registerTool({
      name: "voice.get_recording_url",
      title: "Fetch a call's recording URL",
      category: "voice",
      description:
        "Return a signed URL pointing at the call's audio recording (mp3 or wav). " +
        "URL is time-limited; agents should consume it quickly or store it.",
      parameters: {
        type: "object",
        required: ["call_id"],
        properties: {
          call_id: { type: "string" },
        },
      },
      execute: async (input) =>
        mcp.getRecordingUrl(input as Parameters<typeof mcp.getRecordingUrl>[0]),
    });

    log.info("[ruh-voice] registered 7 agent tools");
  }

  // ---- Webhook route ----------------------------------------------------
  // Only mounted when we have a webhook secret to verify signatures with.
  // Outbound-only agents skip this block entirely (the soft-warn earlier
  // covers the messaging side of that decision).
  if (api.registerWebhookRoute && webhookSecret) {
    const router = new WebhookRouter({
      webhookSecret,
      onTrigger: (trigger: TriggerName, envelope: VoiceWebhookEnvelope) => {
        if (!api.emitTrigger) return;
        api.emitTrigger(trigger, {
          tenant_id: envelope.tenant_id,
          event_id: envelope.event_id,
          occurred_at: envelope.occurred_at,
          ...(envelope.data as Record<string, unknown>),
        });
      },
    });

    api.registerWebhookRoute("/voice/events", async (req) => {
      const sigHeader = headerOf(req.headers, "x-ruh-signature");
      const delivery = headerOf(req.headers, "x-ruh-delivery");
      return router.handle({
        rawBody: req.rawBody,
        signature: sigHeader,
        deliveryId: delivery,
      });
    });
    log.info("[ruh-voice] mounted webhook route at /voice/events");
  }

  // ---- Result schema ---------------------------------------------------
  if (api.registerResultSchema) {
    api.registerResultSchema(ALL_TABLES);
    log.info(`[ruh-voice] contributed ${ALL_TABLES.length} result tables`);
  }

  log.info(
    `[ruh-voice] ready — tenant=${tenantId} mcp=${mcpUrl} triggers=${ALL_TRIGGERS.join(",")}`,
  );
}

export default register;

// ---- Helpers ----------------------------------------------------------

function headerOf(
  headers: Record<string, string | string[]>,
  name: string,
): string | undefined {
  const v = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(v)) return v[0];
  return v;
}

function consoleLogger(): NonNullable<PluginApi["log"]> {
  return {
    info: (...a: unknown[]) => console.log(...a),
    warn: (...a: unknown[]) => console.warn(...a),
    error: (...a: unknown[]) => console.error(...a),
  };
}

// Re-exports so test code and external consumers can import these without
// reaching into subpaths.
export { RuhVoiceMcpClient, McpError } from "./mcp-client.js";
export { WebhookRouter } from "./webhook-router.js";
export * from "./types.js";
export * from "./trigger-types.js";
export * from "./result-schema.js";
