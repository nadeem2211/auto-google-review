# Project: Auto Google Review

## Quick Summary
n8n-based automation to help local businesses collect Google reviews from served clients via SMS/WhatsApp. Single Docker container, plug-and-play deployment, single YAML config file.

## Tech Stack
- **Orchestration:** n8n (self-hosted)
- **Messaging:** Twilio (SMS + WhatsApp)
- **Data Source:** Google Sheets (lightweight, business-friendly)
- **Infrastructure:** Docker Compose on Linux VM (OCI or any provider)
- **Config:** Single `config.yaml`

## Package Management (Nix)
This machine uses **deterministic nix** via nix-darwin + home-manager.
- Flake: `~/.dotfiles` → `~/Documents/nix-setup/dotfiles/`
- Rebuild: `sudo darwin-rebuild switch --flake ~/.dotfiles#mac`
- See RULES.md for detailed package management rules
- **Never install global tools imperatively** — add to the flake and rebuild

## Architecture
- **Flow:** Scheduler-based workflow scans Google Sheets → sends 3-step SMS sequence (Greeting → Review Request → Follow-up)
- **Inbound:** Twilio webhook → n8n webhook → process replies → update state
- **Config:** Everything in a single `config.yaml` — business info, messaging, timing, message templates
- **State tracking:** Separate tab in Google Sheets tracks client status per phone number

## Folder Structure
```
auto-google-review/
├── AGENTS.md              # Project context
├── RULES.md               # Agent behavior rules
├── MEMORY.md              # Session memory
├── TASKS.md               # Task tracking
├── ARCHITECTURE.md        # Full architecture design
├── config.yaml            # Single config template
├── docker-compose.yaml    # Plug-and-play deployment
├── docker/
│   └── Dockerfile         # n8n + workflow auto-load
├── workflows/
│   ├── main-scheduler.json
│   └── inbound-reply-handler.json
└── credentials/
    └── example/
```

## Common Commands
- `docker compose up -d` — Start the service
- `docker compose down` — Stop
- `docker compose logs -f` — View logs
- `sudo darwin-rebuild switch --flake ~/.dotfiles#mac` — Rebuild nix

## Conventions
- Everything configurable from `config.yaml` — no hardcoded values
- Google Sheets as the client data source (familiar, no extra tooling)
- Status-driven state machine for client journey
- Well-commented n8n workflows

## Context Awareness
At the start of every session, read MEMORY.md and TASKS.md.
Update them when significant work is completed.
