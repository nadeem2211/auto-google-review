# ═══════════════════════════════════════════════════════════════
# Auto Google Review — n8n Custom Docker Image
# ═══════════════════════════════════════════════════════════════
# Base: official n8n image with additional tooling

FROM n8nio/n8n:latest

USER root

# Install Node.js dependencies for config parsing
RUN apk add --no-cache nodejs npm py3-pip jq curl

# Install yaml parser for config reading
RUN npm install -g js-yaml

# ── Helper Scripts ─────────────────────────────────────────────
# read-config: Parses config.yaml and outputs JSON to stdout
COPY docker/scripts/read-config.js /usr/local/bin/agr-config
RUN chmod +x /usr/local/bin/agr-config

# init-workflows: Imports workflow JSON files on first run
COPY docker/scripts/init-workflows.sh /usr/local/bin/init-workflows
RUN chmod +x /usr/local/bin/init-workflows

# ── n8n Workflow Templates ─────────────────────────────────────
COPY workflows/*.json /etc/auto-google-review/workflows/

# ── Entrypoint ─────────────────────────────────────────────────
COPY docker/scripts/entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

USER node

ENTRYPOINT ["/entrypoint.sh"]
