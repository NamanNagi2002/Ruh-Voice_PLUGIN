"""Python HTTP client for ruh-voice-mcp.

Mirrors src/mcp-client.ts (TypeScript), kept intentionally simple — each
skill is one-shot, so we open a fresh httpx client per call rather than
reusing a long-lived one. No retries here; the OpenClaw skill runner
treats nonzero exits as failures and the workflow guardrails decide retry."""
from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Any

import httpx


class McpError(Exception):
    def __init__(self, message: str, status: int = 0, error_code: str | None = None) -> None:
        super().__init__(message)
        self.status = status
        self.error_code = error_code


@dataclass(frozen=True)
class McpConfig:
    base_url: str
    api_key: str
    tenant_id: str
    timeout_s: float = 15.0

    @classmethod
    def from_env(cls) -> "McpConfig":
        try:
            return cls(
                base_url=os.environ["RUH_VOICE_MCP_URL"].rstrip("/"),
                api_key=os.environ["RUH_VOICE_API_KEY"],
                tenant_id=os.environ["RUH_VOICE_TENANT_ID"],
            )
        except KeyError as e:
            raise McpError(f"missing required env var: {e.args[0]}") from None


def call_tool(cfg: McpConfig, tool_name: str, body: dict[str, Any]) -> dict[str, Any]:
    """Invoke an MCP tool. Returns the parsed JSON response on 2xx; raises
    McpError otherwise. The caller is responsible for shaping `body` per
    the tool's schema."""
    url = f"{cfg.base_url}/tool/{tool_name}"
    headers = {
        "authorization": f"Bearer {cfg.api_key}",
        "x-ruh-tenant": cfg.tenant_id,
        "content-type": "application/json",
        "accept": "application/json",
    }
    try:
        with httpx.Client(timeout=cfg.timeout_s) as cx:
            r = cx.post(url, json=body, headers=headers)
    except httpx.RequestError as e:
        raise McpError(f"{tool_name}: network error: {e}") from e

    text = r.text
    if 200 <= r.status_code < 300:
        try:
            return r.json()
        except ValueError:
            raise McpError(f"{tool_name}: non-JSON response: {text[:200]}")

    # Try to surface the structured error_code from the body, if present.
    err_code: str | None = None
    err_msg: str | None = None
    try:
        body_json = r.json()
        if isinstance(body_json, dict):
            err_code = body_json.get("error_code")
            err_msg = body_json.get("error_message")
    except ValueError:
        pass

    raise McpError(
        f"{tool_name}: HTTP {r.status_code}: {err_msg or text[:200]}",
        status=r.status_code,
        error_code=err_code,
    )
