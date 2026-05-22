/**
 * Shared types for the @ruh/voice-skill plugin.
 *
 * These mirror the JSON shapes documented in the TRD §5 (skill I/O) and
 * §7 (webhook events). They are exported so test code and downstream
 * consumers can import them without re-deriving the schema.
 */

export type CallMode = "notify" | "conversation";

export type CallStatus =
  | "queued"
  | "ringing"
  | "answered"
  | "completed"
  | "failed"
  | "cancelled"
  | "no_answer";

export interface PlaceCallInput {
  to: string;
  from?: string;
  mode: CallMode;
  message: string;
  callback_url?: string;
  metadata?: Record<string, unknown>;
}

export interface PlaceCallOutput {
  ok: true;
  call_id: string;
  status: CallStatus;
  estimated_start_time?: string;
}

export interface SpeakInCallInput {
  call_id: string;
  message: string;
}

export interface CollectDtmfInput {
  call_id: string;
  prompt: string;
  max_digits: number;
  timeout_seconds?: number;
}

export interface EndCallInput {
  call_id: string;
}

export interface GetTranscriptInput {
  call_id: string;
}

export interface TranscriptTurn {
  speaker: "caller" | "agent";
  text: string;
  timestamp_ms: number;
}

export interface GetTranscriptOutput {
  ok: true;
  call_id: string;
  transcript: TranscriptTurn[];
  duration_seconds: number;
}

export interface ListCallsInput {
  from?: string;
  to?: string;
  limit?: number;
  status?: CallStatus;
}

export interface GetRecordingUrlInput {
  call_id: string;
}

export interface GetRecordingUrlOutput {
  ok: true;
  recording_url: string;
  expires_at: string;
}

export interface SkillError {
  ok: false;
  error_code: string;
  error_message: string;
  retryable?: boolean;
}

// ---- Webhook event envelope ----------------------------------------------

export type VoiceEventType =
  | "voice.inbound_call"
  | "voice.transcript_chunk"
  | "voice.dtmf_received"
  | "voice.call_ended"
  | "voice.call_failed";

export interface VoiceWebhookEnvelope<T = unknown> {
  event_id: string;
  tenant_id: string;
  type: VoiceEventType;
  occurred_at: string; // RFC3339
  data: T;
}

export interface InboundCallEventData {
  call_id: string;
  caller_phone: string;
  to_number: string;
  started_at: string;
}

export interface TranscriptChunkEventData {
  call_id: string;
  speaker: "caller" | "agent";
  text: string;
  is_final: boolean;
  timestamp_ms: number;
}

export interface DtmfReceivedEventData {
  call_id: string;
  collection_id: string;
  digits: string;
}

export interface CallEndedEventData {
  call_id: string;
  duration_seconds: number;
  outcome: "completed" | "failed" | "no_answer" | "cancelled";
}

export interface CallFailedEventData {
  call_id: string;
  error_code: string;
  error_message: string;
}
