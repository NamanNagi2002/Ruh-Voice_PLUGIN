/**
 * Thin HTTP client for ruh-voice-mcp. Each public method maps 1:1 to a
 * skill / MCP tool documented in the TRD §6.
 *
 * Auth: Bearer token (RUH_VOICE_API_KEY) + X-Ruh-Tenant header.
 * All methods return parsed JSON on 2xx, or throw McpError on non-2xx.
 *
 * Designed to work in both:
 *   - Node 22+ runtime inside the OpenClaw gateway (TS side)
 *   - Lightweight calls from tests
 *
 * The Python runner has its own httpx-based mirror at python-runner/.
 */

import { request } from "undici";

import type {
  GetRecordingUrlInput,
  GetRecordingUrlOutput,
  GetTranscriptInput,
  GetTranscriptOutput,
  ListCallsInput,
  PlaceCallInput,
  PlaceCallOutput,
  SpeakInCallInput,
  CollectDtmfInput,
  EndCallInput,
} from "./types.js";

export interface McpClientOptions {
  baseUrl: string;
  apiKey: string;
  tenantId: string;
  timeoutMs?: number;
}

export class McpError extends Error {
  readonly status: number;
  readonly errorCode: string | undefined;
  constructor(message: string, status: number, errorCode?: string) {
    super(message);
    this.name = "McpError";
    this.status = status;
    this.errorCode = errorCode;
  }
}

export class RuhVoiceMcpClient {
  private readonly base: string;
  private readonly headers: Record<string, string>;
  private readonly timeoutMs: number;

  constructor(opts: McpClientOptions) {
    if (!opts.baseUrl) throw new Error("McpClient: baseUrl required");
    if (!opts.apiKey) throw new Error("McpClient: apiKey required");
    if (!opts.tenantId) throw new Error("McpClient: tenantId required");
    this.base = opts.baseUrl.replace(/\/+$/, "");
    this.headers = {
      authorization: `Bearer ${opts.apiKey}`,
      "x-ruh-tenant": opts.tenantId,
      "content-type": "application/json",
      accept: "application/json",
    };
    this.timeoutMs = opts.timeoutMs ?? 15_000;
  }

  // ---- Outbound calls / control --------------------------------------------

  placeCall(input: PlaceCallInput): Promise<PlaceCallOutput> {
    return this.tool<PlaceCallOutput>("voice.place_call", input);
  }

  speakInCall(input: SpeakInCallInput): Promise<{ ok: true; spoke_at: string }> {
    return this.tool("voice.speak_in_call", input);
  }

  collectDtmf(input: CollectDtmfInput): Promise<{ ok: true; collection_id: string }> {
    return this.tool("voice.collect_dtmf", input);
  }

  endCall(input: EndCallInput): Promise<{ ok: true; ended_at: string }> {
    return this.tool("voice.end_call", input);
  }

  // ---- Reads --------------------------------------------------------------

  getTranscript(input: GetTranscriptInput): Promise<GetTranscriptOutput> {
    return this.tool<GetTranscriptOutput>("voice.get_transcript", input);
  }

  listCalls(input: ListCallsInput): Promise<{ ok: true; calls: unknown[] }> {
    return this.tool("voice.list_calls", input);
  }

  getRecordingUrl(input: GetRecordingUrlInput): Promise<GetRecordingUrlOutput> {
    return this.tool<GetRecordingUrlOutput>("voice.get_recording_url", input);
  }

  health(): Promise<{ ok: true; version: string }> {
    return this.rawGet<{ ok: true; version: string }>("/health");
  }

  // ---- Generic tool dispatch ----------------------------------------------

  private async tool<T>(toolName: string, body: unknown): Promise<T> {
    const url = `${this.base}/tool/${encodeURIComponent(toolName)}`;
    const ctl = AbortSignal.timeout(this.timeoutMs);
    const res = await request(url, {
      method: "POST",
      headers: this.headers,
      body: JSON.stringify(body),
      signal: ctl,
    });
    const text = await res.body.text();
    if (res.statusCode >= 200 && res.statusCode < 300) {
      return parseJson<T>(text, toolName);
    }
    const parsed = safeParse(text);
    const code = (parsed as Record<string, unknown> | null)?.error_code as string | undefined;
    const msg = (parsed as Record<string, unknown> | null)?.error_message as string | undefined;
    throw new McpError(
      `${toolName} failed: ${res.statusCode} ${msg ?? text.slice(0, 200)}`,
      res.statusCode,
      code,
    );
  }

  private async rawGet<T>(path: string): Promise<T> {
    const url = `${this.base}${path}`;
    const ctl = AbortSignal.timeout(this.timeoutMs);
    const res = await request(url, { method: "GET", headers: this.headers, signal: ctl });
    const text = await res.body.text();
    if (res.statusCode >= 200 && res.statusCode < 300) {
      return parseJson<T>(text, path);
    }
    throw new McpError(`${path} failed: ${res.statusCode} ${text.slice(0, 200)}`, res.statusCode);
  }
}

function parseJson<T>(text: string, ctx: string): T {
  try {
    return JSON.parse(text) as T;
  } catch (e) {
    throw new McpError(`${ctx} returned non-JSON: ${text.slice(0, 200)}`, 0);
  }
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
