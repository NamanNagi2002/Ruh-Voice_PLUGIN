#!/usr/bin/env bash
set -euo pipefail

IN="${INPUT_FILE:-/tmp/voice_end_call_${RUN_ID}.json}"
OUT="${OUTPUT_FILE:-/tmp/voice_end_call_${RUN_ID}.json}"

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RUNNER_ROOT="$(cd "$HERE/../../python-runner" && pwd)"

exec env PYTHONPATH="$RUNNER_ROOT:${PYTHONPATH:-}" \
  python3 -m ruh_voice_skill.runner --skill end_call --in "$IN" --out "$OUT"
