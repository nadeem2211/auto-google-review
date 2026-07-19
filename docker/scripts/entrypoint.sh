#!/bin/sh
# ═══════════════════════════════════════════════════════════════
# Auto Google Review — Docker Entrypoint
# ═══════════════════════════════════════════════════════════════
set -e

# Run workflow import on first start
echo "→ Initializing workflows..."
init-workflows

# Start n8n
echo "→ Starting n8n..."
exec n8n start
