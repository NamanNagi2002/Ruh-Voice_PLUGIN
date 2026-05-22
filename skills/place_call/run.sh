#!/usr/bin/env bash
set -euo pipefail

IN="${INPUT_FILE:-/tmp/voice_place_call_${RUN_ID}.json}"
OUT="${OUTPUT_FILE:-/tmp/voice_place_call_${RUN_ID}.json}"

# Locate the bundled python runner. Plugin tarballs put python-runner/
# next to skills/, so derive the path from this script's location.
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RUNNER_ROOT="$(cd "$HERE/../../python-runner" && pwd)"

exec env PYTHONPATH="$RUNNER_ROOT:${PYTHONPATH:-}" \
  python3 -m ruh_voice_skill.runner --skill place_call --in "$IN" --out "$OUT"
