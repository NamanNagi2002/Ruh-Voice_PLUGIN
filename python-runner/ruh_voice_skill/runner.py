"""Generic skill runner.

Each skill's run.sh shells to `python3 -m ruh_voice_skill.runner --skill <name>
--in <path> --out <path>`. This module reads the input JSON, looks up the
matching MCP tool, invokes it, writes the output JSON.

Keeping all skill dispatch in one module means adding a new skill in v1 is
a one-line entry in TOOL_MAP plus a contract.json/run.sh pair.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from typing import Any, Callable

from .mcp_client import McpConfig, McpError, call_tool


def _identity(b: dict[str, Any]) -> dict[str, Any]:
    return b


# skill_name -> (mcp_tool_name, optional input transform)
TOOL_MAP: dict[str, tuple[str, Callable[[dict[str, Any]], dict[str, Any]]]] = {
    "place_call": ("voice.place_call", _identity),
    "speak_in_call": ("voice.speak_in_call", _identity),
    "collect_dtmf": ("voice.collect_dtmf", _identity),
    "end_call": ("voice.end_call", _identity),
    "get_transcript": ("voice.get_transcript", _identity),
    "list_calls": ("voice.list_calls", _identity),
    "get_recording_url": ("voice.get_recording_url", _identity),
}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="ruh-voice-runner")
    ap.add_argument("--skill", required=True, choices=sorted(TOOL_MAP))
    ap.add_argument("--in", dest="input_path", required=True)
    ap.add_argument("--out", dest="output_path", required=True)
    args = ap.parse_args(argv)

    # ---- load input ----
    try:
        with open(args.input_path, "r", encoding="utf-8") as f:
            payload = json.load(f)
    except FileNotFoundError:
        return _write_err(args.output_path, "input_not_found", f"input file missing: {args.input_path}")
    except ValueError as e:
        return _write_err(args.output_path, "invalid_input_json", f"input is not valid JSON: {e}")

    if not isinstance(payload, dict):
        return _write_err(args.output_path, "invalid_input_shape", "input must be a JSON object")

    # ---- inject defaults from env ----
    default_from = os.environ.get("RUH_VOICE_DEFAULT_FROM_NUMBER")
    if args.skill == "place_call" and "from" not in payload and default_from:
        payload["from"] = default_from

    # ---- call MCP ----
    try:
        cfg = McpConfig.from_env()
    except McpError as e:
        return _write_err(args.output_path, "config_error", str(e))

    tool_name, transform = TOOL_MAP[args.skill]
    body = transform(payload)

    try:
        result = call_tool(cfg, tool_name, body)
    except McpError as e:
        return _write_err(
            args.output_path,
            e.error_code or "mcp_error",
            str(e),
            retryable=(e.status >= 500 or e.status == 429),
        )

    # MCP results SHOULD already include `ok: true` and the tool-specific
    # fields; we forward as-is rather than re-shape.
    if isinstance(result, dict) and "ok" not in result:
        result = {"ok": True, **result}

    with open(args.output_path, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False)
    return 0


def _write_err(path: str, code: str, message: str, *, retryable: bool = False) -> int:
    payload = {
        "ok": False,
        "error_code": code,
        "error_message": message,
        "retryable": retryable,
    }
    try:
        with open(path, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False)
    except OSError:
        # last-resort fallback: print to stderr so the orchestrator at least
        # sees what happened in the skill's stderr log.
        print(json.dumps(payload), file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
