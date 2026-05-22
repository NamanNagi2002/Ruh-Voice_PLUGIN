/**
 * Webhook router: verifies Ruh Voice → agent webhook signatures, dedups
 * deliveries, and dispatches each event to its matching workflow trigger.
 *
 * Intended to be mounted by the plugin's index.ts onto whatever HTTP
 * surface the OpenClaw host provides for plugin webhook routes (path:
 * /voice/events per openclaw.plugin.json).
 *
 * Mounting contract (agnostic to the underlying HTTP framework):
 *   handleWebhook({ rawBody, signature, deliveryId }) -> Result
 * Returns:
 *   { ok: true, status: 200, body: "{}" }                      on accept
 *   { ok: false, status: 401, body: "invalid signature" }      on HMAC fail
 *   { ok: false, status: 400, body: "..."}                     on malformed
 *   { ok: true,  status: 200, body: "duplicate" }              on replay
 */

import { createHmac, timingSafeEqual } from "node:crypto";

import { TRIGGER_INBOUND_CALL, TRIGGER_TRANSCRIPT_CHUNK, TRIGGER_DTMF_RECEIVED, TRIGGER_CALL_ENDED, TRIGGER_CALL_FAILED } from "./trigger-types.js";
import type { TriggerName } from "./trigger-types.js";
import type { VoiceWebhookEnvelope } from "./types.js";

export interface WebhookRouterOptions {
  webhookSecret: string;
  /** 5 minutes by default — rejects events outside this skew window. */
  replayWindowSeconds?: number;
  /** Called once per accepted event. Implementations should ack synchronously
   *  and dispatch the trigger asynchronously to avoid blocking the response. */
  onTrigger: (trigger: TriggerName, envelope: VoiceWebhookEnvelope) => void | Promise<void>;
  /** Returns true if event_id was seen recently. */
  isDuplicate?: (eventId: string) => boolean | Promise<boolean>;
  /** Called after dispatch so callers can persist the event_id. */
  markSeen?: (eventId: string) => void | Promise<void>;
}

export interface WebhookRequest {
  rawBody: Buffer;
  signature: string | undefined;
  deliveryId: string | undefined;
}

export interface WebhookResponse {
  ok: boolean;
  status: number;
  body: string;
}

export class WebhookRouter {
  constructor(private readonly opts: WebhookRouterOptions) {
    if (!opts.webhookSecret) {
      throw new Error("WebhookRouter: webhookSecret required");
    }
  }

  async handle(req: WebhookRequest): Promise<WebhookResponse> {
    if (!verifySignature(this.opts.webhookSecret, req.rawBody, req.signature)) {
      return { ok: false, status: 401, body: '{"error":"invalid signature"}' };
    }

    let envelope: VoiceWebhookEnvelope;
    try {
      envelope = JSON.parse(req.rawBody.toString("utf8")) as VoiceWebhookEnvelope;
    } catch (err) {
      return { ok: false, status: 400, body: `{"error":"invalid json: ${(err as Error).message}"}` };
    }

    if (!envelope.event_id || !envelope.tenant_id || !envelope.type) {
      return { ok: false, status: 400, body: '{"error":"missing required envelope fields"}' };
    }

    if (!withinReplayWindow(envelope.occurred_at, this.opts.replayWindowSeconds ?? 300)) {
      return { ok: false, status: 400, body: '{"error":"event outside replay window"}' };
    }

    if (this.opts.isDuplicate && (await this.opts.isDuplicate(envelope.event_id))) {
      return { ok: true, status: 200, body: '{"status":"duplicate"}' };
    }

    const trigger = triggerForEventType(envelope.type);
    if (trigger === null) {
      // Unknown event type — accept but don't dispatch. Lets us forward-compat
      // new event types without rejecting them at the edge.
      return { ok: true, status: 200, body: '{"status":"unknown_event_type"}' };
    }

    await this.opts.onTrigger(trigger, envelope);
    if (this.opts.markSeen) await this.opts.markSeen(envelope.event_id);

    return { ok: true, status: 200, body: '{"status":"ok"}' };
  }
}

function triggerForEventType(eventType: string): TriggerName | null {
  switch (eventType) {
    case "voice.inbound_call":
      return TRIGGER_INBOUND_CALL;
    case "voice.transcript_chunk":
      return TRIGGER_TRANSCRIPT_CHUNK;
    case "voice.dtmf_received":
      return TRIGGER_DTMF_RECEIVED;
    case "voice.call_ended":
      return TRIGGER_CALL_ENDED;
    case "voice.call_failed":
      return TRIGGER_CALL_FAILED;
    default:
      return null;
  }
}

function verifySignature(
  secret: string,
  rawBody: Buffer,
  provided: string | undefined,
): boolean {
  if (!provided) return false;
  // Header format: "sha256=<hex>"
  const m = /^sha256=([a-f0-9]{64})$/i.exec(provided.trim());
  if (!m) return false;
  const providedHex = m[1]!.toLowerCase();

  const computed = createHmac("sha256", secret).update(rawBody).digest("hex");

  const a = Buffer.from(providedHex, "hex");
  const b = Buffer.from(computed, "hex");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function withinReplayWindow(occurredAt: string, windowSeconds: number): boolean {
  const t = Date.parse(occurredAt);
  if (Number.isNaN(t)) return false;
  const skew = Math.abs(Date.now() - t) / 1000;
  return skew <= windowSeconds;
}
