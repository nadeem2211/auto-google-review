# Auto Google Review — Deployment Guide

## Prerequisites

- **Linux VM** (Oracle Cloud, AWS, DigitalOcean, etc.) — 1 vCPU, 1GB RAM minimum
- **Docker + Docker Compose** installed on the VM
- **Domain name** (optional but recommended for HTTPS) — free options below
- **Twilio account** with SMS-enabled phone number (~$1/mo + $0.0079/msg)
- **Google Sheet** for client data

---

## Step 1: Provision Your OCI VM

```bash
# SSH into your OCI instance
ssh opc@<your-vm-ip>

# Install Docker (Oracle Linux 8/9)
sudo dnf config-manager --add-repo https://download.docker.com/linux/centos/docker-ce.repo
sudo dnf install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
sudo systemctl enable --now docker
sudo usermod -aG docker $USER

# Log out & back in for group changes to take effect
exit
```

> *Alternative (Ubuntu):* Use `apt install docker.io docker-compose-v2`

---

## Step 2: Deploy the Application

```bash
# On the VM
mkdir -p /opt/auto-google-review
cd /opt/auto-google-review

# Download the project (or git clone your repo)
git clone <your-repo-url> .

# OR copy files manually via SCP
# scp -r ./auto-google-review/* opc@<vm-ip>:/opt/auto-google-review/
```

### Configure Your Settings

```bash
cp config.yaml config.yaml.bak
nano config.yaml   # Edit with your business details
```

Key fields to update:

| Field | Where to Find It |
|---|---|
| `business.name` | Your business name |
| `business.google_place_id` | [Google Place ID Finder](https://developers.google.com/maps/documentation/places/web-service/place-id) |
| `google.places_api_key` | [Google Cloud Console](https://console.cloud.google.com/apis/credentials) |
| `messaging.twilio.*` | [Twilio Console](https://console.twilio.com) |
| `client_source.google_sheets.sheet_id` | Google Sheet URL → `/d/`...`/edit` |

### Set Up Google Sheets

Create a Google Sheet with **two tabs**:

**Tab 1: `Clients`**

| name | phone | service_date | service_type |
|---|---|---|---|
| John Doe | +12025551234 | 2026-07-15 | Oil Change |
| Jane Smith | +12025551235 | 2026-07-16 | Brake Repair |

**Tab 2: `State`** (will be auto-populated, but create it empty with headers)

| phone | status | greeted_at | requested_at | followed_up_at | follow_up_count | review_done | last_reply |
|---|---|---|---|---|---|---|---|
| | | | | | | | |

### Start the Service

```bash
docker compose up -d
docker compose logs -f   # Watch startup
```

Visit `http://<your-vm-ip>:5678` to access the n8n UI.

---

## Step 3: Configure n8n Credentials

In the n8n web UI:

1. Go to **Settings → Credentials**
2. Add **Google Sheets** credential:
   - Click "Add credential" → search "Google Sheets"
   - Authenticate with your Google account (the one owning the sheet)
3. Add **Twilio** credential:
   - Click "Add credential" → search "Twilio"
   - Enter Account SID and Auth Token from Twilio console
4. Open each workflow and **Activate** them (toggle in top-right)

---

## Step 4: Configure Twilio Webhook (for SMS replies)

In your **Twilio Console** → Phone Numbers → Active Numbers → Click your number:

1. Scroll to **Messaging**
2. Under "A MESSAGE COMES IN", set to Webhook:
   - URL: `http://<your-vm-ip>:5678/webhook/inbound-sms`
   - Method: HTTP POST
3. Click Save

> **⚠️ For production:** Set up HTTPS via Nginx + Let's Encrypt (see Appendix A)

---

## Step 5: Test the Flow

1. Add a test client row to the `Clients` tab in Google Sheets
2. Wait up to 30 min for the scheduler, or manually run the workflow in n8n UI
3. You should receive a greeting SMS on the test phone
4. Reply "YES" → expect review request with Google review link
5. Reply "DONE" → expect no further messages

---

## Appendix A: HTTPS Setup (Recommended)

```bash
# Install Nginx
sudo dnf install -y nginx
sudo systemctl enable --now nginx

# Install Certbot (Let's Encrypt)
sudo dnf install -y certbot python3-certbot-nginx

# Get SSL cert
sudo certbot --nginx -d your-domain.com

# Create Nginx config
sudo tee /etc/nginx/conf.d/auto-google-review.conf << 'EOF'
server {
    server_name your-domain.com;

    location / {
        proxy_pass http://127.0.0.1:5678;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
    }

    location /webhook/ {
        proxy_pass http://127.0.0.1:5678;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
EOF

# Update docker-compose.yaml: set WEBHOOK_URL=https://your-domain.com
# Then restart
docker compose down && docker compose up -d
sudo systemctl restart nginx
```

---

## Appendix B: Free Domain Suggestions

| Option | How It Works | Pros | Cons |
|---|---|---|---|
| **is-a.dev** | `yourname.is-a.dev` via GitHub | Free, DNS control, no ads | Requires GitHub PR setup |
| **vercel.app** | `your-project.vercel.app` | Free, auto HTTPS, easy | .app TLD, strictly Vercel |
| **nip.io** | `<ip>.nip.io` | Zero setup, resolves to your IP | No HTTPS, ugly URL |
| **sslip.io** | `<ip>.sslip.io` | Same as nip.io, maintained | No HTTPS |
| **duckdns.org** | `yourdomain.duckdns.org` | Free, DDNS support, HTTPS via cert | Requires cron for IP update |

**Recommendation:** For production, register a proper domain ($10/yr on Namecheap/Cloudflare). For testing, use `your-vm-ip.sslip.io` — zero configuration, just works.

---

## Appendix C: ntfy.sh for Business Owner Notifications (Optional)

Want a push notification to your phone when someone leaves a review or opts out?

1. Install the **ntfy** app on your phone (iOS/Android)
2. Subscribe to a topic: `https://ntfy.sh/my-business-reviews`
3. Enable ntfy in `config.yaml`:

```yaml
messaging:
  ntfy:
    enabled: true
    topic: "my-business-reviews"
    server: "https://ntfy.sh"
```

Now you'll get push notifications like:
- 🔔 *"John D. confirmed posting a review!"*
- 🔔 *"Jane S. opted out — no further messages"*
- 🔔 *"Daily summary: 3 reviews collected today"*

---

## Appendix D: Maintenance & Troubleshooting

### View Logs
```bash
docker compose logs -f --tail=100
```

### Restart After Config Change
```bash
docker compose down && docker compose up -d
```

### Backup n8n Data
```bash
docker run --rm -v n8n_data:/data -v $(pwd):/backup alpine tar czf /backup/n8n-backup-$(date +%Y%m%d).tar.gz -C /data .
```

### Reset Workflows (re-import templates)
```bash
docker compose down
docker run --rm -v agr_n8n_data:/data alpine rm -f /data/.workflows-imported
docker compose up -d
```

### Common Issues

| Issue | Fix |
|---|---|
| "Config file not found" | Check `config.yaml` is mounted at `/etc/auto-google-review/config.yaml` |
| Twilio messages not sending | Verify Twilio credentials in n8n UI → Settings → Credentials |
| SMS replies not working | Twilio webhook URL must be **publicly reachable** (use HTTPS if possible) |
| Google Sheets auth error | Re-authenticate Google Sheets credential in n8n UI |
| Workflows not importing | Run `docker compose down && docker compose up -d` to re-trigger import |
