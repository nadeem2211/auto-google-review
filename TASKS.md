# Tasks

## Current
- [ ] Decide on next steps (first git commit / deploy to OCI VM)

## Upcoming
- [ ] Multi-business support (tenant layer)
- [ ] Analytics dashboard (conversion rates, opt-outs)
- [ ] Review detection via Google Business Profile API (future)
- [ ] ntfy.sh integration for business owner notifications

## Done
- [x] Write `config.yaml` template with all variables and documentation
- [x] Create `docker-compose.yaml` for plug-and-play deployment
- [x] Create `docker/Dockerfile` with n8n + helper scripts
- [x] Create docker helper scripts (read-config.js, init-workflows.sh, entrypoint.sh)
- [x] Build n8n Workflow 1: Main Scheduler (15 nodes)
- [x] Build n8n Workflow 2: Inbound Reply Handler (8 nodes)
- [x] Create workflow generator script (scripts/generate-workflows.js)
- [x] Write deployment guide with OCI VM steps + free domain suggestions
- [x] Create .gitignore
- [x] Create package.json with dev deps (js-yaml for simulation)
- [x] Run simulation: **All 4 phases passed** (state machine, inbound replies, terminal states)

## Done
- [x] Create project directory & git init
- [x] Scaffold project context files (AGENTS.md, RULES.md, MEMORY.md, TASKS.md)
- [x] Discover and document nix deterministic management
- [x] Write architecture design document (ARCHITECTURE.md)
- [x] Design 3-step message flow with DONE keyword handling
- [x] Configure all project files and templates
