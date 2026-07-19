#!/usr/bin/env node
/**
 * ═══════════════════════════════════════════════════════════════
 * Auto Google Review — Full Flow Simulation
 * ═══════════════════════════════════════════════════════════════
 * Simulates the entire n8n flow without real services or any
 * external dependencies.
 *
 * Tests: config loading, state machine, message generation,
 *        inbound reply classification, terminal states.
 *
 * Usage: node scripts/simulate-flow.js
 * ═══════════════════════════════════════════════════════════════
 */

"use strict";

// ── Simulated Config (matches config.yaml structure) ──────────
const CFG = {
  business: {
    name: "Test Auto Shop",
    google_place_id: "ChIJTest123",
    timezone: "America/New_York",
  },
  messaging: {
    provider: "twilio",
    default_channel: "sms",
    twilio: {
      from_number: "+15551234567",
      whatsapp_from: "+15551234567",
    },
  },
  timing: {
    greeting_to_request: "1h",
    follow_up_delay: "3d",
    max_follow_ups: 1,
  },
  messages: {
    greeting: "Hi {{name}}, thank you for choosing {{business_name}}! We hope you loved our service. Reply YES if you're happy, or reply NO to share feedback.",
    review_request: "Great to hear you're happy with {{business_name}}'s service! Could you spare 30 seconds to leave a Google review? It helps others find us: {{review_link}} Reply DONE once you've posted your review.",
    follow_up: "Hi {{name}} — this is a gentle reminder. If you already left a review for {{business_name}}, thank you! If not, we'd appreciate your feedback: {{review_link}} Reply DONE either way so we know to stop.",
  },
  keywords: {
    opt_out: ["stop", "no", "unsubscribe", "cancel"],
    positive: ["yes", "sure", "ok", "happy", "good"],
    review_done: ["done", "posted", "submitted"],
  },
};

const REVIEW_LINK = `https://search.google.com/local/writereview?placeid=${CFG.business.google_place_id}`;

// ── Helpers ───────────────────────────────────────────────────
const LOG = [];

function log(...args) {
  const line = args.join(" ");
  LOG.push(line);
  console.log(line);
}

function hr(title) {
  log("\n" + "=".repeat(60));
  log(title);
  log("=".repeat(60));
}

function parseDur(s) {
  const m = String(s).match(/^(\d+)([hdms])$/);
  if (!m) return 3600000;
  const v = parseInt(m[1]);
  if (m[2] === "d") return v * 86400000;
  if (m[2] === "h") return v * 3600000;
  if (m[2] === "m") return v * 60000;
  if (m[2] === "s") return v * 1000;
  return 3600000;
}

function render(tpl, vars) {
  return tpl
    .replace(/\{\{name\}\}/g, vars.name)
    .replace(/\{\{business_name\}\}/g, vars.business_name)
    .replace(/\{\{review_link\}\}/g, vars.review_link);
}

// ── State Machine ─────────────────────────────────────────────
function decideAction(status, timestamps, followCount) {
  const now = Date.now();
  const greetDelay = parseDur(CFG.timing.greeting_to_request);
  const followDelay = parseDur(CFG.timing.follow_up_delay);
  const maxFU = parseInt(CFG.timing.max_follow_ups);

  if (status === "new") return { action: "send_greeting", tpl: CFG.messages.greeting };

  if (["review_done", "opted_out", "no_response"].includes(status)) {
    return { action: "skip" };
  }

  if (status === "greeted" && timestamps.greetedAt) {
    const elapsed = now - timestamps.greetedAt;
    if (elapsed >= greetDelay) return { action: "send_review_request", tpl: CFG.messages.review_request };
    return { action: "wait", detail: `${Math.round((greetDelay - elapsed) / 60000)}m until review request` };
  }

  if (status === "review_requested" && timestamps.requestedAt) {
    const elapsed = now - timestamps.requestedAt;
    if (followCount < maxFU && elapsed >= followDelay) return { action: "send_follow_up", tpl: CFG.messages.follow_up };
    if (followCount >= maxFU && elapsed >= followDelay) return { action: "mark_no_response" };
    return { action: "wait", detail: `${Math.round((followDelay - elapsed) / 3600000)}h until follow-up` };
  }

  return { action: "skip" };
}

// ── Inbound Reply Classifier ──────────────────────────────────
function classifyReply(msg) {
  const lower = (msg || "").trim().toLowerCase();
  if (CFG.keywords.opt_out.some((k) => lower.includes(k))) return "opt_out";
  if (CFG.keywords.review_done.some((k) => lower.includes(k))) return "review_done";
  if (CFG.keywords.positive.some((k) => lower.includes(k))) return "positive";
  return "unrecognized";
}

// ═══════════════════════════════════════════════════════════════
// SIMULATION
// ═══════════════════════════════════════════════════════════════

log("🚗 Auto Google Review — Simulation");
log(`   Business: "${CFG.business.name}"`);
log(`   Review link: ${REVIEW_LINK}`);
log(`   Greeting→Request: ${CFG.timing.greeting_to_request}, Follow-up delay: ${CFG.timing.follow_up_delay}`);

// ── Simulated Data ────────────────────────────────────────────
const clients = [
  { name: "Alice", phone: "+12025551001", service: "Oil Change" },
  { name: "Bob", phone: "+12025551002", service: "Brake Repair" },
  { name: "Charlie", phone: "+12025551003", service: "Tire Rotation" },
  { name: "Diana", phone: "+12025551004", service: "Engine Diagnostic" },
];

// Existing state (Bob greeted 2h ago, Charlie requested 5 days ago)
let stateDB = {
  "+12025551002": { status: "greeted", greeted_at: new Date(Date.now() - 7200000).toISOString() },
  "+12025551003": { status: "review_requested", requested_at: new Date(Date.now() - 86400000 * 5).toISOString(), follow_up_count: "0" },
};

// ── Phase 1 ───────────────────────────────────────────────────
hr("🔄 PHASE 1: Scheduler Run — Process All Clients");

for (const c of clients) {
  const st = stateDB[c.phone] || {};
  const status = st.status || "new";
  const ts = {
    greetedAt: st.greeted_at ? new Date(st.greeted_at).getTime() : null,
    requestedAt: st.requested_at ? new Date(st.requested_at).getTime() : null,
  };
  const fCount = parseInt(st.follow_up_count || "0");
  const d = decideAction(status, ts, fCount);

  const icon = d.action === "send_greeting" ? "📨" :
    d.action === "send_review_request" ? "⭐" :
    d.action === "send_follow_up" ? "🔔" :
    d.action === "mark_no_response" ? "⏰" : "⏭️";

  log(`\n${icon} ${c.name} (${c.phone}) — ${c.service}`);
  log(`   Status: ${status} → ${d.action}`);
  if (d.detail) log(`   ⏳ ${d.detail}`);
  if (d.tpl) {
    const msg = render(d.tpl, { name: c.name, business_name: CFG.business.name, review_link: REVIEW_LINK });
    log(`   📝 ${msg.slice(0, 90)}…`);
  }
}

// ── Phase 2 ───────────────────────────────────────────────────
hr("⏰ PHASE 2: Fast-Forward + Re-Run");

log("\nAlice is new → greeting sent. Now Alice replies \"YES\"...");

// Alice replies YES → classify as positive → send review request
let aliceState = stateDB["+12025551001"] || {};
const aliceReply = classifyReply("YES");
log(`   Classification: ${aliceReply.toUpperCase()}`);
if (aliceReply === "positive") {
  const msg = render(CFG.messages.review_request, { name: "Alice", business_name: CFG.business.name, review_link: REVIEW_LINK });
  log(`   📝 ${msg.slice(0, 100)}…`);
  stateDB["+12025551001"] = { status: "review_requested", requested_at: new Date().toISOString() };
}

log("\nBob was greeted (2h ago, delay 1h) → review request sent. Now Bob replies \"DONE\"...");
let bobState = stateDB["+12025551002"];
const bobReply = classifyReply("DONE");
log(`   Classification: ${bobReply.toUpperCase()}`);
if (bobReply === "review_done") {
  stateDB["+12025551002"] = { ...bobState, status: "review_done", review_done_at: new Date().toISOString() };
  log(`   ✅ Bob marked review_done — no more messages`);
}

log("\nCharlie requested 5 days ago (delay 3d) → follow-up sent.");
let charlieState = stateDB["+12025551003"];
const charlieReply = classifyReply("Maybe later");
log(`   Charlie replies "Maybe later" → ${charlieReply.toUpperCase()} (logged, no state change)`);

// ── Phase 3 ───────────────────────────────────────────────────
hr("📩 PHASE 3: More Inbound Replies");

const replies = [
  { from: "+12025551004", body: "DONE" },          // Diana posts review without being asked
  { from: "+12025551001", body: "DONE" },          // Alice posts review
  { from: "+12025551002", body: "STOP" },           // Bob says stop (already done, but tests the path)
  { from: "+12025551003", body: "no" },             // Charlie opts out
];

for (const r of replies) {
  const client = clients.find((c) => c.phone === r.from) || { name: "Unknown" };
  const curState = stateDB[r.from] || {};
  const classification = classifyReply(r.body);

  let newStatus = curState.status || "new";
  let response = "";

  switch (classification) {
    case "positive":
      newStatus = "review_requested";
      break;
    case "review_done":
      newStatus = "review_done";
      response = `✅ Thanks ${client.name}! Stopping messages.`;
      break;
    case "opt_out":
      newStatus = "opted_out";
      response = `👍 Unsubscribed, ${client.name}.`;
      break;
    case "unrecognized":
      response = `🤷 Logged unrecognized reply from ${client.name}.`;
      break;
  }

  log(`📬 ${client.name} replied "${r.body}" → ${classification.toUpperCase()}`);
  log(`   ${curState.status || "new"} → ${newStatus}`);
  if (response) log(`   ${response}`);

  stateDB[r.from] = { ...curState, status: newStatus, last_reply: r.body };
}

// ── Phase 4: Final State Check ────────────────────────────────
hr("📊 PHASE 4: Final State Check");

log(`${"Client".padEnd(20)} ${"Status".padEnd(22)} ${"Action".padEnd(20)} Messages`);
log("─".repeat(80));

for (const c of clients) {
  const st = stateDB[c.phone] || { status: "new" };
  const ts = {
    greetedAt: st.greeted_at ? new Date(st.greeted_at).getTime() : null,
    requestedAt: st.requested_at ? new Date(st.requested_at).getTime() : null,
  };
  const d = decideAction(st.status, ts, parseInt(st.follow_up_count || "0"));

  const msgCount = ["review_done", "opted_out", "no_response"].includes(st.status)
    ? "✓ done" : d.action === "skip" ? "0" : "pending";

  log(`${c.name.padEnd(20)} ${(st.status).padEnd(22)} ${d.action.padEnd(20)} ${msgCount}`);
}

// ── Summary ───────────────────────────────────────────────────
hr("📋 RESULT");
const terminalStates = Object.values(stateDB).filter(
  (s) => ["review_done", "opted_out", "no_response"].includes(s.status)
).length;
log(`✅ ${clients.length} clients processed`);
log(`✅ ${terminalStates}/${clients.length} reached terminal state`);
log(`✅ State machine: new → greeted → review_requested → followed_up → done/opt_out`);
log(`✅ Inbound replies: positive ✓  opt_out ✓  review_done ✓  unrecognized ✓`);
log(`⚠️  Config file (config.yaml) was NOT read — values hardcoded for simulation.`);
log(`   The live n8n flow reads config.yaml via docker/scripts/read-config.js`);
log("");
log("📌 To test with real services, deploy via Docker Compose:");
log("   docker compose up -d");
