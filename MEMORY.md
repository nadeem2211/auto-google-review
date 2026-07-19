# Session Memory

## Project State
All infrastructure files built. Ready for testing / next instructions.

## Project Files Created
```
auto-google-review/
├── AGENTS.md                              # Project context
├── RULES.md                               # Nix + behavior rules
├── MEMORY.md                              # Session log
├── TASKS.md                               # Task tracking
├── ARCHITECTURE.md                        # Full architecture design
├── .gitignore                             # Git ignore rules
├── config.yaml                            # Single config template (all vars)
├── docker-compose.yaml                    # Plug-and-play deployment
├── docker/
│   ├── Dockerfile                         # Custom n8n image
│   └── scripts/
│       ├── read-config.js                 # YAML → JSON config reader
│       ├── init-workflows.sh              # Auto-imports workflows
│       └── entrypoint.sh                  # Container entrypoint
├── workflows/
│   ├── workflow-main.json                 # Main scheduler (15 nodes)
│   └── workflow-inbound.json              # Inbound reply handler (8 nodes)
├── scripts/
│   └── generate-workflows.js              # Workflow JSON generator
├── credentials/example/                   # Credential templates (empty)
└── docs/
    └── setup-guide.md                     # OCI VM deployment guide
```

## Key Design Decisions
- **Client self-reports "DONE"** after posting review — no reliable Google API for review attribution
- **State machine:** `new` → `greeted` → `review_requested` → `followed_up` → `no_response` / `review_done` / `opted_out`
- **Twilio** for SMS + WhatsApp (single API)
- **ntfy.sh** listed as optional addon for owner push notifications, not for client SMS
- **Single Docker Compose** deployment — portable across any Linux VM
- **Config file** read by custom Node.js script in container, with env var overrides via AGR_ prefix

## Sessions

### 2026-07-19 — Project Architecture & Build
- Set up project directory with context files
- Documented nix deterministic management rules
- Designed architecture: n8n + Twilio + Google Sheets
- Designed 3-step message flow (greeting → review request → follow-up)
- Addressed client question about detecting review completion — self-report via "DONE" keyword
- Built all project files: config, docker setup, workflows, deployment guide
- Ready for testing / next instructions
