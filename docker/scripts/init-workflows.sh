#!/bin/sh
# ═══════════════════════════════════════════════════════════════
# Auto Google Review — Workflow Initializer
# ═══════════════════════════════════════════════════════════════
# Imports workflow JSON files into n8n on first container start.
# Only runs if no workflows have been imported yet (checks marker).

set -e

WORKFLOW_DIR="/etc/auto-google-review/workflows"
MARKER_FILE="/home/node/.n8n/.workflows-imported"
N8N_DB_DIR="/home/node/.n8n"

if [ -f "$MARKER_FILE" ]; then
  echo "Workflows already imported. Skipping."
  exit 0
fi

echo "Importing workflows from $WORKFLOW_DIR..."

mkdir -p "$N8N_DB_DIR"

for wf in "$WORKFLOW_DIR"/*.json; do
  [ -f "$wf" ] || continue
  name=$(basename "$wf" .json)
  echo "  → Importing: $name"
  # Use n8n's import:workflow command
  n8n import:workflow --input="$wf" --output="$N8N_DB_DIR" 2>/dev/null || true
done

touch "$MARKER_FILE"
echo "Workflow import complete."
