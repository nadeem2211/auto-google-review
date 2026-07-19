# Architecture — Auto Google Review

## Overview

An n8n-based automation flow that helps local businesses collect Google reviews from their served clients via SMS/WhatsApp. Designed as a **single Docker container** with plug-and-play deployment, configured entirely from one YAML file.

---

## High-Level Flow

```
┌─────────────┐     ┌─────────────────┐     ┌────────────────┐
│  Client Data │────▶│  n8n Workflow   │────▶│  Twilio (SMS)  │
│  (Google     │     │  (scheduled)    │     │  / WhatsApp    │
│   Sheets)    │     │                 │     │                │
└─────────────┘     │  ┌───────────┐   │     └───────┬────────┘
                    │  │  Config   │   │             │
                    │  │  YAML     │   │             │ replies
                    │  └───────────┘   │             │
                    │                 │     ┌───────▼────────┐
                    │                 │◀────│  Twilio        │
                    │  ┌───────────┐   │     │  Webhook      │
                    │  │  Works    │   │     └───────┬────────┘
                    │  │  State    │   │             │
                    │  │  Sheet    │   │     ┌───────▼────────┐
                    └──┴───────────┴───┘     │  n8n Webhook   │
                                             │  (process      │
                                             │   reply)       │
                                             └────────────────┘
```

---

## Key Components

### 1. Single Config File (`config.yaml`)

Everything configurable, no hardcoded values:

```yaml
business:
  name: "My Business Name"
  google_place_id: "ChIJ...placeholder_or_real_id"

google:
  places_api_key: "AIza..."

messaging:
  provider: twilio
  twilio:
    account_sid: "AC..."
    auth_token: "abc123"
    from_number: "+14155551234"       # SMS
    whatsapp_from: "+14155551234"     # same number if WhatsApp enabled
  default_channel: sms                # sms | whatsapp

client_source:
  type: google_sheets                 # google_sheets | csv
  google_sheets:
    sheet_id: "1abc..."
    tab_name: "Clients"

state_sheet:
  sheet_id: "1abc..."                 # Same or different sheet
  tab_name: "State"

messages:
  greeting: "Hi {{name}}, thank you for choosing {{business_name}}! We hope you loved our service. Reply YES if you're happy, or let us know how we can improve."
  review_request: "Great to hear you're happy! Could you spare 30 seconds to leave a Google review? It helps others find us. {{review_link}}"
  follow_up: "Hi {{name}} — just a kind reminder. If you enjoyed {{business_name}}'s service, a Google review would mean the world to us! {{review_link}}"

timing:
  greeting_to_request: 1h             # wait after greeting before sending request
  follow_up_delay: 3d                 # wait after request before follow-up
  max_follow_ups: 1                   # max number of follow-ups
  scan_interval: 30m                  # how often the workflow runs

opt_out_keywords:
  - "stop"
  - "no"
  - "unsubscribe"

positive_keywords:
  - "yes"
  - "sure"
  - "ok"
  - "happy"
```

### 2. Client Data Source

**Recommended: Google Sheets** — free, familiar to small business owners, easy to edit.

Columns in `Clients` tab:
| name | phone | service_date | service_type | notes |
|------|-------|-------------|-------------|-------|
| John | +12025551234 | 2026-07-15 | Oil Change | First time customer |

> Alternative: CSV file mounted into the container. Google Sheets is preferred because the business can add clients on-the-fly without touching the server.

**State tracking** is maintained in a separate `State` tab (or same sheet, different tab):
| phone | status | greeted_at | requested_at | followed_up_at | review_done | last_reply |
|-------|--------|-----------|-------------|---------------|-------------|-----------|
| +12025551234 | greeted | 2026-07-18T10:00Z | | | FALSE | |
| +12025551235 | review_done | 2026-07-17T14:00Z | 2026-07-17T14:01Z | | TRUE | |

Status values: `new` → `greeted` → `review_requested` → `review_done` | `opted_out` | `no_response`

### 3. Messaging — Twilio (SMS + WhatsApp)

Twilio handles both SMS and WhatsApp from a single API. One phone number can do both.

- **Outbound:** n8n Twilio node sends messages
- **Inbound:** Twilio webhook → n8n webhook URL → process reply → update state sheet

> Regarding **ntfy** — ntfy.sh is a push notification service (like pub-sub), not an SMS gateway. It won't work for SMS delivery to clients. Twilio is the right choice here.

### 4. Message Flow (3-Step Sequence)

```
Step 1: GREETING
─────────────────
Client added → Send greeting SMS asking if they're happy
              ↓
         Reply "YES" → Go to Step 2
         Reply "NO"  → Log feedback (future), mark opted_out
         No reply    → After greeting_to_request delay, go to Step 2 anyway

Step 2: REVIEW REQUEST
───────────────────────
Send review request with Google review link
  Include: "Reply DONE once you've posted your review"
              ↓
         Reply "DONE"  → Mark review_done → STOP (no follow-up)
         Reply "STOP"  → Mark opted_out → STOP
         No reply
           │
           ├── Already followed up? → Mark no_response → STOP
           └── Not yet followed up  → Go to Step 3

Step 3: FOLLOW-UP (optional)
─────────────────────────────
After follow_up_delay, send a gentle reminder
  Message: "If you already left a review — thank you! If not, we'd love your feedback: {{review_link}}"
              ↓
         Reply "DONE"  → Mark review_done → STOP
         Reply "STOP"  → Mark opted_out  → STOP
         No reply      → Mark no_response → STOP
```

> **Why both "greeting" and "request"?** Businesses told us that a cold review request feels spammy. The greeting warms up the lead, and we only request a review if they're happy (or after a delay if they don't reply).

### How We Know a Review Was Posted
The short answer: **Google doesn't expose a public API that tells you who posted a review**, so we rely on the client self-reporting via SMS reply.

Here's the approach:
1. In the **review request message** (Step 2), include the instruction: *"Reply DONE once you've posted your review."*
2. If they reply **DONE** → immediately mark `review_done` → no further messages ever
3. If they don't reply → we send the follow-up (Step 3), but the follow-up message is **gracefully worded** to assume they might have already done it: *"If you already left a review — thank you! If not..."*
4. The follow-up also invites them to reply **DONE** if they already posted

**Why not the Google Business Profile API?**
- It requires complex OAuth per business
- Reviews returned by the API are anonymous — you can't match a specific client to a specific review
- Adds significant complexity for an unreliable result

**Future option:** We could add a click-tracking link (short URL that redirects to Google review page). Clicking doesn't guarantee a review was posted, but it's a stronger signal than nothing. Not in v1.

### 5. Google Review Link Generation

```
https://search.google.com/local/writereview?placeid=PLACE_ID
```

Generated dynamically from the `google_place_id` in config. If the Place ID is a placeholder, the link won't work — the business just updates the config when they get their Place ID.

**Alternative explored:** Google Business Profile API for review monitoring — this would require OAuth with each business's Google account and is significantly more complex. Not recommended for v1.

---

## n8n Workflow Design

### Workflow 1: Main Scheduler (runs every 30 min)

```
[SCHEDULER]
    │
[READ CONFIG YAML]  ← Load everything from config.yaml
    │
[READ CLIENTS]      ← Read Google Sheets "Clients" tab for NEW rows
    │
[READ STATE]        ← Read Google Sheets "State" tab for existing rows
    │
[MERGE]             ← Merge new clients (status=new) with existing
    │
[LOOP over clients]
    │
    ├── Status = new ──────────────────────────────► [SEND GREETING SMS]
    │                                                    │
    │                                            [UPDATE STATE: greeted]
    │
    ├── Status = greeted, elapsed > 1h ──────────► [SEND REVIEW REQUEST]
    │                                                    │
    │                                            [UPDATE STATE: requested]
    │
    ├── Status = requested, elapsed > 3d ─────────► [SEND FOLLOW-UP SMS]
    │       │                                             │
    │       │                                     [UPDATE STATE: followed_up]
    │       └── already followed up ─────────────► [UPDATE STATE: no_response]
    │
    └── Status = done/opted_out/no_response ─────► [SKIP]
```

### Workflow 2: Inbound Reply Handler (Webhook)

```
[WEBHOOK]           ← Twilio forwards incoming SMS here
    │
[PARSE REPLY]       ← Extract From, Body from Twilio payload
    │
[READ STATE]        ← Look up client by phone number
    │
[DECIDE]
    ├── Body matches opt_out_keywords ────────────► [UPDATE STATE: opted_out]
    ├── Body matches positive_keywords ───────────► Immediately send review request
    │                                                   │
    │                                           [UPDATE STATE: requested]
    └── Else ─────────────────────────────────────► [UPDATE STATE: notes]
```

---

## Deployment

### Docker Image (Single Container)

```yaml
# docker-compose.yaml
version: "3.8"
services:
  auto-google-review:
    image: nadeemanjum/auto-google-review:latest
    ports:
      - "5678:5678"   # n8n web UI
    volumes:
      - ./config.yaml:/etc/auto-google-review/config.yaml:ro
      - ./credentials:/etc/auto-google-review/credentials:ro
      - ./data:/home/node/.n8n
    environment:
      - N8N_PORT=5678
      - N8N_PROTOCOL=https          # if behind reverse proxy
      - WEBHOOK_URL=https://yourdomain.com
```

The Docker image would contain:
- n8n (pre-installed with workflow)
- Workflow templates (auto-imported on first run)
- Config file watcher (optional — or just restart on config change)

### OCI VM Deployment Steps

1. Provision Oracle Linux / Ubuntu VM
2. Install Docker + Docker Compose
3. Place config.yaml and credentials
4. `docker compose up -d`
5. Configure nginx reverse proxy + SSL (Let's Encrypt)
6. Point Twilio webhook to `https://yourdomain.com/webhook/inbound-sms`

This setup can be scripted and reused across any Linux VM — not locked to OCI.

---

## Files in This Project

```
auto-google-review/
├── AGENTS.md            # Project context
├── RULES.md             # Agent behavior rules
├── MEMORY.md            # Session memory
├── TASKS.md             # Task tracking
├── ARCHITECTURE.md      # This file
├── docker/
│   └── Dockerfile       # n8n + workflow auto-load
├── docker-compose.yaml  # Plug-and-play deployment
├── config.yaml          # Single config file (template)
├── workflows/
│   ├── main-scheduler.json        # n8n workflow export
│   └── inbound-reply-handler.json # n8n workflow export
└── credentials/
    └── example/          # Credential templates
```

---

## Open Questions / Future Considerations

- **Review detection:** Can't reliably detect if a client posted a review (Google doesn't expose this via API). We rely on client's "DONE" reply or just stop after follow-up.
- **Analytics dashboard:** Future — lightweight stats page showing conversion rates, opt-outs, etc.
- **Multi-business mode:** Future — if you want to run this as a SaaS for multiple businesses, we'd add a tenant layer.
- **SMS costs:** Twilio SMS costs ~$0.0079/msg in US. WhatsApp is free for businesses (until Meta changes pricing). Worth considering WhatsApp as primary channel.
