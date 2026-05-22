/**
 * Webhook router tests — HMAC verification, replay window, dedup, dispatch.
 * Run with: npm test
 */

import { createHmac } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";

import { WebhookRouter } from "../src/webhook-router.js";
import type { VoiceWebhookEnvelope, InboundCallEventData } from "../src/types.js";
import { TRIGGER_INBOUND_CALL } from "../src/trigger-types.js";

const SECRET = "rv_whsec_test_1234567890abcdef";

function signedBody(envelope: VoiceWebhookEnvelope): { body: Buffer; sig: string } {
  const json = JSON.stringify(envelope);
  const sig = "sha256=" + createHmac("sha256", SECRET).update(json).digest("hex");
  return { body: Buffer.from(json, "utf8"), sig };
}

function newInboundEnvelope(): VoiceWebhookEnvelope<InboundCallEventData> {
  return {
    event_id: "evt_" + Math.random().toString(36).slice(2),
    tenant_id: "ten_abc",
    type: "voice.inbound_call",
    occurred_at: new Date().toISOString(),
    data: {
      call_id: "rv_call_1",
      caller_phone: "+919999999999",
      to_number: "+12086184949",
      started_at: new Date().toISOString(),
    },
  };
}

test("valid signature + fresh event => triggers and 200", async () => {
  const triggers: string[] = [];
  const router = new WebhookRouter({
    webhookSecret: SECRET,
    onTrigger: (name) => {
      triggers.push(name);
    },
  });
  const env = newInboundEnvelope();
  const { body, sig } = signedBody(env);

  const res = await router.handle({ rawBody: body, signature: sig, deliveryId: env.event_id });

  assert.equal(res.status, 200);
  assert.deepEqual(triggers, [TRIGGER_INBOUND_CALL]);
});

test("bad signature => 401, no trigger", async () => {
  let triggered = false;
  const router = new WebhookRouter({
    webhookSecret: SECRET,
    onTrigger: () => {
      triggered = true;
    },
  });
  const env = newInboundEnvelope();
  const { body } = signedBody(env);

  const res = await router.handle({
    rawBody: body,
    signature: "sha256=" + "0".repeat(64),
    deliveryId: env.event_id,
  });

  assert.equal(res.status, 401);
  assert.equal(triggered, false);
});

test("missing signature => 401", async () => {
  const router = new WebhookRouter({
    webhookSecret: SECRET,
    onTrigger: () => {},
  });
  const env = newInboundEnvelope();
  const { body } = signedBody(env);

  const res = await router.handle({ rawBody: body, signature: undefined, deliveryId: undefined });
  assert.equal(res.status, 401);
});

test("event outside replay window => 400", async () => {
  const router = new WebhookRouter({
    webhookSecret: SECRET,
    onTrigger: () => {},
    replayWindowSeconds: 60,
  });
  const env = newInboundEnvelope();
  env.occurred_at = new Date(Date.now() - 10 * 60 * 1000).toISOString(); // 10 min old
  const { body, sig } = signedBody(env);

  const res = await router.handle({ rawBody: body, signature: sig, deliveryId: env.event_id });
  assert.equal(res.status, 400);
});

test("duplicate delivery => 200 but does not re-trigger", async () => {
  const seen = new Set<string>();
  const triggers: string[] = [];
  const router = new WebhookRouter({
    webhookSecret: SECRET,
    onTrigger: (name) => {
      triggers.push(name);
    },
    isDuplicate: (id) => seen.has(id),
    markSeen: (id) => {
      seen.add(id);
    },
  });

  const env = newInboundEnvelope();
  const { body, sig } = signedBody(env);

  const first = await router.handle({ rawBody: body, signature: sig, deliveryId: env.event_id });
  const second = await router.handle({ rawBody: body, signature: sig, deliveryId: env.event_id });

  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(triggers.length, 1, "trigger fires exactly once for two deliveries of same event_id");
});

test("unknown event type => 200 but does not trigger", async () => {
  const triggers: string[] = [];
  const router = new WebhookRouter({
    webhookSecret: SECRET,
    onTrigger: (name) => {
      triggers.push(name);
    },
  });
  const env = newInboundEnvelope();
  // @ts-expect-error forcing an unknown event type
  env.type = "voice.future_event";
  const { body, sig } = signedBody(env);

  const res = await router.handle({ rawBody: body, signature: sig, deliveryId: env.event_id });
  assert.equal(res.status, 200);
  assert.deepEqual(triggers, []);
});

test("malformed JSON => 400", async () => {
  const router = new WebhookRouter({
    webhookSecret: SECRET,
    onTrigger: () => {},
  });
  const body = Buffer.from("{not json", "utf8");
  const sig = "sha256=" + createHmac("sha256", SECRET).update(body).digest("hex");

  const res = await router.handle({ rawBody: body, signature: sig, deliveryId: undefined });
  assert.equal(res.status, 400);
});
