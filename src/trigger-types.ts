/**
 * Canonical trigger names emitted by the plugin's webhook router.
 *
 * Consumers (builder-v2 workflows, tests) should import these constants
 * rather than hard-coding string literals. Adding a new event type
 * requires updating both this file and types.ts.
 */

export const TRIGGER_INBOUND_CALL = "voice.inbound_call" as const;
export const TRIGGER_TRANSCRIPT_CHUNK = "voice.transcript_chunk" as const;
export const TRIGGER_DTMF_RECEIVED = "voice.dtmf_received" as const;
export const TRIGGER_CALL_ENDED = "voice.call_ended" as const;
export const TRIGGER_CALL_FAILED = "voice.call_failed" as const;

export const ALL_TRIGGERS = [
  TRIGGER_INBOUND_CALL,
  TRIGGER_TRANSCRIPT_CHUNK,
  TRIGGER_DTMF_RECEIVED,
  TRIGGER_CALL_ENDED,
  TRIGGER_CALL_FAILED,
] as const;

export type TriggerName = (typeof ALL_TRIGGERS)[number];
