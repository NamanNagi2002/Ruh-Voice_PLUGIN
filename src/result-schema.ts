/**
 * Postgres result-table definitions the plugin contributes to its host agent.
 *
 * When the plugin is loaded by OpenClaw, the host bundler reads these
 * definitions and merges them into the agent's `result-schema.yml`.
 * Idempotency keys here mirror the TRD §9.
 */

export interface ColumnDef {
  name: string;
  type: "uuid" | "string" | "text" | "integer" | "datetime" | "jsonb" | "boolean";
  required: boolean;
  primary_key?: boolean;
  auto_generate?: boolean;
}

export interface TableDef {
  name: string;
  columns: ColumnDef[];
  writable: true;
  write_mode: "do_nothing" | "upsert";
  conflict_columns: string[];
}

export const RESULT_VOICE_CALL: TableDef = {
  name: "result_voice_call",
  columns: [
    { name: "id", type: "uuid", required: true, primary_key: true, auto_generate: true },
    { name: "call_id", type: "string", required: true },
    { name: "tenant_id", type: "string", required: true },
    { name: "workflow_run_id", type: "string", required: false },
    { name: "direction", type: "string", required: true },
    { name: "mode", type: "string", required: true },
    { name: "from_number", type: "string", required: true },
    { name: "to_number", type: "string", required: true },
    { name: "status", type: "string", required: true },
    { name: "duration_seconds", type: "integer", required: false },
    { name: "tts_message", type: "text", required: false },
    { name: "error_code", type: "string", required: false },
    { name: "created_at", type: "datetime", required: true },
    { name: "updated_at", type: "datetime", required: true },
  ],
  writable: true,
  write_mode: "upsert",
  conflict_columns: ["call_id"],
};

export const RESULT_VOICE_EVENT_LOG: TableDef = {
  name: "result_voice_event_log",
  columns: [
    { name: "id", type: "uuid", required: true, primary_key: true, auto_generate: true },
    { name: "tenant_id", type: "string", required: true },
    { name: "call_id", type: "string", required: false },
    { name: "event_id", type: "string", required: true },
    { name: "event_type", type: "string", required: true },
    { name: "payload", type: "jsonb", required: true },
    { name: "created_at", type: "datetime", required: true },
  ],
  writable: true,
  write_mode: "do_nothing",
  conflict_columns: ["tenant_id", "event_id"],
};

export const ALL_TABLES: ReadonlyArray<TableDef> = [
  RESULT_VOICE_CALL,
  RESULT_VOICE_EVENT_LOG,
];
