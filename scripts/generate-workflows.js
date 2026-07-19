#!/usr/bin/env node
/**
 * ═══════════════════════════════════════════════════════════════
 * Auto Google Review — n8n Workflow Generator
 * ═══════════════════════════════════════════════════════════════
 * Generates n8n workflow JSON files from a simple node description.
 *
 * Usage: node generate-workflows.js
 * Output: ./workflows/workflow-main.json  (scheduler)
 *         ./workflows/workflow-inbound.json (reply handler)
 *
 * Edit this file to modify workflows, then re-run to regenerate.
 * ═══════════════════════════════════════════════════════════════
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const WORKFLOWS_DIR = path.join(__dirname, "..", "workflows");

function uuid() {
  return crypto.randomUUID();
}

function node(name, type, params, opts = {}) {
  return {
    id: uuid(),
    name,
    type,
    typeVersion: opts.typeVersion || 1,
    position: opts.position || [250, 300],
    parameters: params,
    notes: opts.notes || "",
    ...(opts.credentials ? { credentials: opts.credentials } : {}),
  };
}

// ═══════════════════════════════════════════════════════════════
// WORKFLOW 1: Main Scheduler
// ═══════════════════════════════════════════════════════════════
function buildMainWorkflow() {
  const nodes = [];
  const conns = {};
  let y = 300;

  // 1. Schedule Trigger
  const scheduleTrigger = node(
    "Schedule Trigger",
    "n8n-nodes-base.scheduleTrigger",
    {
      rule: {
        interval: [
          {
            field: "cronExpression",
            expression: "{{$vars.scan_interval || '*/30 * * * *'}}",
          },
        ],
      },
    },
    { position: [250, y], notes: "Runs on configurable cron interval from config.yaml" }
  );
  nodes.push(scheduleTrigger);

  y += 200;

  // 2. Read Config
  const readConfig = node(
    "Read Config",
    "n8n-nodes-base.executeCommand",
    {
      command: "/usr/local/bin/agr-config",
    },
    {
      position: [250, y],
      notes: "Executes the config reader script which outputs JSON",
    }
  );
  nodes.push(readConfig);
  conns[scheduleTrigger.name] = {
    main: [[{ node: readConfig.name, type: "main", index: 0 }]],
  };

  y += 200;

  // 3. Parse Config
  const parseConfig = node(
    "Parse Config",
    "n8n-nodes-base.code",
    {
      jsCode: `// Parse the JSON output from Read Config
const raw = $input.first().json.stdout;
if (!raw) throw new Error("No config output received");
const config = JSON.parse(raw);

// Return config fields as individual items for downstream use
return [
  {
    json: {
      business_name: config.business.name,
      google_place_id: config.business.google_place_id,
      timezone: config.business.timezone,
      review_link: config._derived.review_link,
      sheet_id: config.client_source.google_sheets.sheet_id,
      clients_tab: config.client_source.google_sheets.clients_tab,
      state_tab: config.client_source.google_sheets.state_tab,
      twilio_from: config.messaging.default_channel === 'whatsapp'
        ? config.messaging.twilio.whatsapp_from
        : config.messaging.twilio.from_number,
      default_channel: config.messaging.default_channel,
      greeting_template: config.messages.greeting,
      review_request_template: config.messages.review_request,
      follow_up_template: config.messages.follow_up,
      greeting_to_request: config.timing.greeting_to_request,
      follow_up_delay: config.timing.follow_up_delay,
      max_follow_ups: config.timing.max_follow_ups,
      batch_size: config.advanced.batch_size,
      quiet_hours_start: config.advanced.quiet_hours_start,
      quiet_hours_end: config.advanced.quiet_hours_end,
      keywords_opt_out: config.keywords.opt_out,
      keywords_positive: config.keywords.positive,
      keywords_review_done: config.keywords.review_done,
    },
  },
];`,
    },
    {
      position: [250, y],
      notes: "Extracts config fields and makes them accessible as workflow variables",
    }
  );
  nodes.push(parseConfig);
  conns[readConfig.name] = {
    main: [[{ node: parseConfig.name, type: "main", index: 0 }]],
  };

  y += 200;

  // 4. Get Clients from Google Sheets
  const getClients = node(
    "Get Clients",
    "n8n-nodes-base.googleSheets",
    {
      operation: "get",
      sheetId: "={{$json.sheet_id}}",
      range: "={{$json.clients_tab}}",
      options: {
        returnAll: true,
      },
    },
    {
      position: [250, y],
      notes: "Reads all clients from the configured Google Sheet tab",
      credentials: { googleSheets: "Google Sheets Account" },
    }
  );
  nodes.push(getClients);
  conns[parseConfig.name] = {
    main: [[{ node: getClients.name, type: "main", index: 0 }]],
  };

  y += 200;

  // 5. Get State from Google Sheets
  const getState = node(
    "Get State",
    "n8n-nodes-base.googleSheets",
    {
      operation: "get",
      sheetId: "={{$json.sheet_id}}",
      range: "={{$json.state_tab}}",
      options: {
        returnAll: true,
      },
    },
    {
      position: [550, y],
      notes: "Reads current state tracking data",
      credentials: { googleSheets: "Google Sheets Account" },
    }
  );
  nodes.push(getState);

  y += 200;

  // 6. Merge & Route Clients
  const mergeRouter = node(
    "Merge & Route",
    "n8n-nodes-base.code",
    {
      jsCode: `// Merge client list with state tracking and determine next action

const config = $input.all()[0];  // Config node output
const clients = $input.all()[1]; // Clients sheet data
const states = $input.all()[2];  // State sheet data

// Build state lookup by phone
const stateByPhone = {};
for (const s of states) {
  const phone = s.json.phone || s.json.Phone || s.json.PHONE;
  if (phone) stateByPhone[phone.trim()] = s.json;
}

const now = new Date();
const results = [];

for (const client of clients) {
  const phone = client.json.phone || client.json.Phone || client.json.PHONE;
  if (!phone) continue;

  const name = client.json.name || client.json.Name || client.json.NAME || 'there';
  const state = stateByPhone[phone.trim()] || {};

  const status = state.status || 'new';
  const greetedAt = state.greeted_at ? new Date(state.greeted_at) : null;
  const requestedAt = state.requested_at ? new Date(state.requested_at) : null;
  const followedUpAt = state.followed_up_at ? new Date(state.followed_up_at) : null;
  const followUpCount = parseInt(state.follow_up_count || '0');

  // Parse timing
  const greetDelayMs = parseDuration(config.json.greeting_to_request || '1h');
  const followDelayMs = parseDuration(config.json.follow_up_delay || '3d');
  const maxFollowUps = parseInt(config.json.max_follow_ups || '1');

  let action = 'skip';
  let template = '';

  if (status === 'new') {
    action = 'send_greeting';
    template = config.json.greeting_template;
  } else if (status === 'greeted' && greetedAt) {
    if (now - greetedAt >= greetDelayMs) {
      action = 'send_review_request';
      template = config.json.review_request_template;
    } else {
      action = 'wait';
    }
  } else if (status === 'review_requested' && requestedAt) {
    if (followUpCount < maxFollowUps && now - requestedAt >= followDelayMs) {
      action = 'send_follow_up';
      template = config.json.follow_up_template;
    } else if (followUpCount >= maxFollowUps && now - requestedAt >= followDelayMs) {
      action = 'mark_no_response';
    } else {
      action = 'wait';
    }
  } else if (status === 'greeted' && !greetedAt) {
    // Edge case: greeted but no timestamp → treat as new
    action = 'send_greeting';
    template = config.json.greeting_template;
  }
  // review_done, opted_out, no_response → action stays 'skip'

  const reviewLink = config.json.review_link;

  results.push({
    json: {
      phone: phone.trim(),
      name,
      status,
      action,
      message_template: template
        .replace(/{{name}}/g, name)
        .replace(/{{business_name}}/g, config.json.business_name)
        .replace(/{{review_link}}/g, reviewLink),
      twilio_from: config.json.twilio_from,
      default_channel: config.json.default_channel,
      greeted_at: greetedAt ? greetedAt.toISOString() : null,
      requested_at: requestedAt ? requestedAt.toISOString() : null,
      follow_up_count: followUpCount,
      sheet_id: config.json.sheet_id,
      state_tab: config.json.state_tab,
      service: client.json.service_type || client.json.service || '',
      service_date: client.json.service_date || client.json.date || '',
      notes: state.notes || '',
    },
  });
}

return results;

// Helper: parse "1h", "3d", "30m" to milliseconds
function parseDuration(str) {
  const match = str.match(/^(\\d+)([hdms])$/);
  if (!match) return 3600000; // default 1h
  const val = parseInt(match[1]);
  switch (match[2]) {
    case 'd': return val * 86400000;
    case 'h': return val * 3600000;
    case 'm': return val * 60000;
    case 's': return val * 1000;
    default: return 3600000;
  }
}`,
    },
    {
      position: [400, y],
      notes: "Merges client data with state, determines next action per client",
    }
  );
  nodes.push(mergeRouter);
  conns[getClients.name] = {
    main: [[{ node: mergeRouter.name, type: "main", index: 0 }]],
  };
  conns[getState.name] = {
    main: [[{ node: mergeRouter.name, type: "main", index: 1 }]],
  };
  // Also connect config to mergeRouter
  // Actually, n8n merge nodes work differently. Let me use a different approach.
  // We'll connect Parse Config → Get Clients, and Get State separately.
  // But Merge & Route needs all three inputs.
  // For n8n, we can use the "Merge" node type to combine streams.
  // Or we can chain them differently.
  //
  // Better approach: Use a single chain
  // Schedule → Read Config → Parse Config → Get Clients → Get State → Merge & Route
  // But Get State would execute after Get Clients in a linear chain.
  //
  // Actually the cleanest way: 
  // Schedule → Read Config → Parse Config → [Get Clients + Get State in parallel]
  // Then merge both into the router.
  //
  // Let me restructure: After Parse Config, we split into two parallel branches:
  // Branch A: Get Clients
  // Branch B: Get State (also from Parse Config)
  // Then Merge (n8n-nodes-base.merge) combines both back.
  //
  // For now, let me use a simpler linear approach with a workaround.
  // We'll chain: Parse Config → Get Clients → (pass config data through) 
  // But this won't work cleanly with n8n's linear model.
  //
  // Let me restructure the whole workflow.

  return { nodes, connections: conns };
}

// Actually, let me redesign with a cleaner approach.
// I'll use n8n's built-in Merge node.

function buildMainWorkflowV2() {
  const nodes = [];
  const conns = {};
  let y = 200;

  // ── NODE 1: Schedule Trigger ──
  const sched = node(
    "Schedule Trigger",
    "n8n-nodes-base.scheduleTrigger",
    {
      rule: {
        interval: [{ field: "cronExpression", expression: "*/30 * * * *" }],
      },
    },
    { position: [250, y] }
  );
  nodes.push(sched);

  // ── NODE 2: Read Config ──
  y += 180;
  const readCfg = node(
    "Read Config",
    "n8n-nodes-base.executeCommand",
    { command: "/usr/local/bin/agr-config" },
    { position: [250, y] }
  );
  nodes.push(readCfg);
  conns[sched.name] = { main: [[{ node: readCfg.name, type: "main", index: 0 }]] };

  // ── NODE 3: Parse Config ──
  y += 180;
  const parseCfg = node(
    "Parse Config",
    "n8n-nodes-base.code",
    {
      jsCode: `const raw = $input.first().json.stdout;
if (!raw) throw new Error("No config output");
const c = JSON.parse(raw);
return [{
  json: {
    business_name: c.business.name,
    google_place_id: c.business.google_place_id,
    review_link: 'https://search.google.com/local/writereview?placeid=' + c.business.google_place_id,
    sheet_id: c.client_source.google_sheets.sheet_id,
    clients_tab: c.client_source.google_sheets.clients_tab,
    state_tab: c.client_source.google_sheets.state_tab,
    twilio_from: c.messaging.default_channel === 'whatsapp'
      ? c.messaging.twilio.whatsapp_from : c.messaging.twilio.from_number,
    default_channel: c.messaging.default_channel,
    messages: c.messages,
    timing: c.timing,
    keywords: c.keywords,
    advanced: c.advanced,
  }
}];`,
    },
    { position: [250, y] }
  );
  nodes.push(parseCfg);
  conns[readCfg.name] = { main: [[{ node: parseCfg.name, type: "main", index: 0 }]] };

  // ── NODE 4: Get Clients ──
  y += 180;
  const getClients = node(
    "Get Clients",
    "n8n-nodes-base.googleSheets",
    {
      operation: "get",
      sheetId: "={{$json.sheet_id}}",
      range: "={{$json.clients_tab}}",
      options: { returnAll: true },
    },
    {
      position: [100, y],
      credentials: { googleSheets: "Google Sheets Account" },
    }
  );
  nodes.push(getClients);
  conns[parseCfg.name] = {
    main: [[{ node: getClients.name, type: "main", index: 0 }]],
  };

  // ── NODE 5: Get State ──
  // Connected from Parse Config as a separate branch
  const getState = node(
    "Get State",
    "n8n-nodes-base.googleSheets",
    {
      operation: "get",
      sheetId: "={{ $node['Parse Config'].json.sheet_id }}",
      range: "={{ $node['Parse Config'].json.state_tab }}",
      options: { returnAll: true },
    },
    {
      position: [500, y],
      credentials: { googleSheets: "Google Sheets Account" },
    }
  );
  nodes.push(getState);

  // We need Parse Config to connect to both Get Clients AND Get State
  // n8n supports multiple outputs from one node
  // Actually in n8n, a node can have multiple output connections but only one "main" output by default
  // Unless we use "manual" connections
  // Let me use a different approach - add Get State after Get Clients with a Merge

  // Actually let me re-think this. In n8n, you can connect one output to multiple inputs
  // by connecting to different nodes. But the JSON format might need specific handling.
  // 
  // The connections format for splitting:
  // "Parse Config": { "main": [ [{ node: "Get Clients", ...}], [{ node: "Get State", ...}] ] }
  // Wait no, that's for different output branches (like Switch node).
  //
  // For splitting the same output to two nodes:
  // "Parse Config": { "main": [ [{ node: "Get Clients", ...}, { node: "Get State", ...}] ] }
  // This should work in n8n - multiple targets from the same output.
  conns[parseCfg.name] = {
    main: [
      [
        { node: getClients.name, type: "main", index: 0 },
        { node: getState.name, type: "main", index: 0 },
      ],
    ],
  };

  // ── NODE 6: Merge Clients + State ──
  y += 180;
  const merge = node(
    "Merge Clients & State",
    "n8n-nodes-base.merge",
    {
      mode: "combine",
      combineBy: "field",
      fieldName: { field1: "phone" },
      outputType: "both",
      options: {
        // join mode: inner/left/right/outer
      },
    },
    {
      position: [300, y],
      notes: "Left join: clients left, state right. Phone field is the key.",
      typeVersion: 2,
    }
  );
  nodes.push(merge);
  conns[getClients.name] = {
    main: [[{ node: merge.name, type: "main", index: 0 }]],
  };
  conns[getState.name] = {
    main: [[{ node: merge.name, type: "main", index: 1 }]],
  };

  // ── NODE 7: Route by Action ──
  y += 180;
  const router = node(
    "Route by Action",
    "n8n-nodes-base.code",
    {
      jsCode: `// Determine action for each merged client
const config = $node['Parse Config'].json;
const items = $input.all();

return items.map(item => {
  const c = item.json;
  const phone = c.phone || c.Phone || c.PHONE;
  if (!phone) return { json: { ...c, action: 'skip' } };

  const name = c.name || c.Name || c.NAME || 'there';
  const status = (c.status || 'new').toLowerCase();
  const now = new Date();
  const greetDelay = parseDur(config.timing.greeting_to_request || '1h');
  const followDelay = parseDur(config.timing.follow_up_delay || '3d');
  const maxFU = parseInt(config.timing.max_follow_ups || '1');
  const followCount = parseInt(c.follow_up_count || '0');

  // Parse timestamps
  const greetedAt = c.greeted_at ? new Date(c.greeted_at) : null;
  const reqAt = c.requested_at ? new Date(c.requested_at) : null;

  let action = 'skip';
  let template = '';
  const reviewLink = config.review_link;
  const bn = config.business_name;

  if (status === 'new') {
    action = 'send_greeting';
    template = config.messages.greeting;
  } else if (status === 'greeted' && greetedAt && (now - greetedAt) >= greetDelay) {
    action = 'send_review_request';
    template = config.messages.review_request;
  } else if (status === 'greeted') {
    action = 'wait';
  } else if (status === 'review_requested' && reqAt) {
    if (followCount < maxFU && (now - reqAt) >= followDelay) {
      action = 'send_follow_up';
      template = config.messages.follow_up;
    } else if (followCount >= maxFU && (now - reqAt) >= followDelay) {
      action = 'mark_no_response';
    } else {
      action = 'wait';
    }
  }

  return {
    json: {
      ...c,
      name,
      phone: phone.trim(),
      action,
      review_link: reviewLink,
      message_text: template
        .replace(/{{name}}/g, name)
        .replace(/{{business_name}}/g, bn)
        .replace(/{{review_link}}/g, reviewLink),
      config: config,
    }
  };
});

function parseDur(s) {
  const m = String(s).match(/^(\\d+)([hdms])$/);
  if (!m) return 3600000;
  const v = parseInt(m[1]);
  if (m[2] === 'd') return v * 86400000;
  if (m[2] === 'h') return v * 3600000;
  if (m[2] === 'm') return v * 60000;
  if (m[2] === 's') return v * 1000;
  return 3600000;
}`,
    },
    { position: [300, y] }
  );
  nodes.push(router);
  conns[merge.name] = {
    main: [[{ node: router.name, type: "main", index: 0 }]],
  };

  // ── NODE 8: Switch by Action ──
  y += 180;
  const switchNode = node(
    "Action Switch",
    "n8n-nodes-base.switch",
    {
      dataType: "string",
      value1: "={{$json.action}}",
      rules: [
        { value2: "send_greeting", output: 0 },
        { value2: "send_review_request", output: 1 },
        { value2: "send_follow_up", output: 2 },
        { value2: "mark_no_response", output: 3 },
        { value2: "skip", output: 4 },
        { value2: "wait", output: 5 },
      ],
      fallbackOutput: 4, // skip
    },
    { position: [300, y], typeVersion: 2 }
  );
  nodes.push(switchNode);
  conns[router.name] = {
    main: [[{ node: switchNode.name, type: "main", index: 0 }]],
  };

  // ── Output 0: Send Greeting ──
  y += 200;
  const greetTwilio = node(
    "Send Greeting SMS",
    "n8n-nodes-base.twilio",
    {
      resource: "message",
      operation: "create",
      to: "={{$json.phone}}",
      from: "={{$json.config.twilio_from}}",
      body: "={{$json.message_text}}",
      ...{ whatsapp: { to: "={{$json.phone}}", from: "={{$json.config.twilio_from}}" } },
    },
    {
      position: [100, y],
      credentials: { twilioApi: "Twilio API" },
      notes: "Sends greeting message via SMS/WhatsApp",
    }
  );
  nodes.push(greetTwilio);
  conns[switchNode.name] = {
    main: [
      [{ node: greetTwilio.name, type: "main", index: 0 }],  // output 0
      [],  // output 1
      [],  // output 2
      [],  // output 3
      [],  // output 4
      [],  // output 5
    ],
  };

  // Update state after greeting
  y += 180;
  const greetState = node(
    "Update State (Greeted)",
    "n8n-nodes-base.googleSheets",
    {
      operation: "appendOrUpdate",
      sheetId: "={{$json.config.sheet_id}}",
      range: "={{$json.config.state_tab}}",
      columns: {
        mapped: {
          phone: "={{$json.phone}}",
          status: "greeted",
          greeted_at: "={{new Date().toISOString()}}",
          name: "={{$json.name}}",
        },
      },
      options: {
        key: ["phone"],
      },
    },
    {
      position: [100, y],
      credentials: { googleSheets: "Google Sheets Account" },
    }
  );
  nodes.push(greetState);
  conns[greetTwilio.name] = {
    main: [[{ node: greetState.name, type: "main", index: 0 }]],
  };

  // ── Output 1: Send Review Request ──
  // Reset y for this branch
  const reqTwilio = node(
    "Send Review Request",
    "n8n-nodes-base.twilio",
    {
      resource: "message",
      operation: "create",
      to: "={{$json.phone}}",
      from: "={{$json.config.twilio_from}}",
      body: "={{$json.message_text}}",
    },
    {
      position: [450, 1100],
      credentials: { twilioApi: "Twilio API" },
    }
  );
  nodes.push(reqTwilio);
  // Update conns for output 1
  conns[switchNode.name].main[1] = [{ node: reqTwilio.name, type: "main", index: 0 }];

  const reqState = node(
    "Update State (Requested)",
    "n8n-nodes-base.googleSheets",
    {
      operation: "appendOrUpdate",
      sheetId: "={{$json.config.sheet_id}}",
      range: "={{$json.config.state_tab}}",
      columns: {
        mapped: {
          phone: "={{$json.phone}}",
          status: "review_requested",
          requested_at: "={{new Date().toISOString()}}",
        },
      },
      options: { key: ["phone"] },
    },
    {
      position: [450, 1300],
      credentials: { googleSheets: "Google Sheets Account" },
    }
  );
  nodes.push(reqState);
  conns[reqTwilio.name] = {
    main: [[{ node: reqState.name, type: "main", index: 0 }]],
  };

  // ── Output 2: Send Follow-up ──
  const fuTwilio = node(
    "Send Follow-up",
    "n8n-nodes-base.twilio",
    {
      resource: "message",
      operation: "create",
      to: "={{$json.phone}}",
      from: "={{$json.config.twilio_from}}",
      body: "={{$json.message_text}}",
    },
    {
      position: [800, 1100],
      credentials: { twilioApi: "Twilio API" },
    }
  );
  nodes.push(fuTwilio);
  conns[switchNode.name].main[2] = [{ node: fuTwilio.name, type: "main", index: 0 }];

  const fuState = node(
    "Update State (Followed Up)",
    "n8n-nodes-base.googleSheets",
    {
      operation: "appendOrUpdate",
      sheetId: "={{$json.config.sheet_id}}",
      range: "={{$json.config.state_tab}}",
      columns: {
        mapped: {
          phone: "={{$json.phone}}",
          status: "followed_up",
          followed_up_at: "={{new Date().toISOString()}}",
          follow_up_count: "={{parseInt($json.follow_up_count || '0') + 1}}",
        },
      },
      options: { key: ["phone"] },
    },
    {
      position: [800, 1300],
      credentials: { googleSheets: "Google Sheets Account" },
    }
  );
  nodes.push(fuState);
  conns[fuTwilio.name] = {
    main: [[{ node: fuState.name, type: "main", index: 0 }]],
  };

  // ── Output 3: Mark No Response ──
  const noRespState = node(
    "Update State (No Response)",
    "n8n-nodes-base.googleSheets",
    {
      operation: "appendOrUpdate",
      sheetId: "={{$json.config.sheet_id}}",
      range: "={{$json.config.state_tab}}",
      columns: {
        mapped: {
          phone: "={{$json.phone}}",
          status: "no_response",
        },
      },
      options: { key: ["phone"] },
    },
    {
      position: [1150, 1100],
      credentials: { googleSheets: "Google Sheets Account" },
    }
  );
  nodes.push(noRespState);
  conns[switchNode.name].main[3] = [{ node: noRespState.name, type: "main", index: 0 }];

  // Output 4 (skip) and 5 (wait) → no-op, just end

  return { nodes, connections: conns };
}

// ═══════════════════════════════════════════════════════════════
// WORKFLOW 2: Inbound Reply Handler
// ═══════════════════════════════════════════════════════════════
function buildInboundWorkflow() {
  const nodes = [];
  const conns = {};
  let y = 200;

  // 1. Webhook Trigger
  const webhook = node(
    "Twilio Webhook",
    "n8n-nodes-base.webhook",
    {
      path: "inbound-sms",
      options: {
        responseData: "allEntries",
        responseMode: "lastNode",
      },
      httpMethod: "POST",
    },
    { position: [250, y], notes: "Receives incoming SMS replies from Twilio" }
  );
  nodes.push(webhook);

  // 2. Parse Inbound
  y += 200;
  const parseReply = node(
    "Parse Reply",
    "n8n-nodes-base.code",
    {
      jsCode: `// Parse Twilio inbound webhook payload
const body = $input.first().json;
// Twilio sends x-www-form-urlencoded data
const from = body.From || body.from;
const message = body.Body || body.body;
const msgLower = (message || '').trim().toLowerCase();

return [{
  json: {
    phone: from,
    message: message,
    message_lower: msgLower,
    received_at: new Date().toISOString(),
  }
}];`,
    },
    { position: [250, y] }
  );
  nodes.push(parseReply);
  conns[webhook.name] = {
    main: [[{ node: parseReply.name, type: "main", index: 0 }]],
  };

  // 3. Check Against Keywords
  y += 200;
  const keywordRouter = node(
    "Keyword Router",
    "n8n-nodes-base.switch",
    {
      dataType: "string",
      value1: "={{$json.message_lower}}",
      rules: [
        // Output 0: opt_out
        { value2: "stop", output: 0 },
        { value2: "no", output: 0 },
        { value2: "unsubscribe", output: 0 },
        { value2: "cancel", output: 0 },
        // Output 1: review_done
        { value2: "done", output: 1 },
        { value2: "posted", output: 1 },
        { value2: "submitted", output: 1 },
        // Output 2: positive
        { value2: "yes", output: 2 },
        { value2: "sure", output: 2 },
        { value2: "ok", output: 2 },
        { value2: "happy", output: 2 },
        { value2: "good", output: 2 },
      ],
      fallbackOutput: 3, // other/unrecognized
    },
    { position: [250, y], typeVersion: 2 }
  );
  nodes.push(keywordRouter);
  conns[parseReply.name] = {
    main: [[{ node: keywordRouter.name, type: "main", index: 0 }]],
  };

  // 4a. Output 0: Opt Out → Update state
  y += 200;
  const optOutState = node(
    "Mark Opted Out",
    "n8n-nodes-base.googleSheets",
    {
      operation: "appendOrUpdate",
      sheetId: "={{$json.sheet_id || $node['Parse Config']?.json?.sheet_id}}",
      range: "={{$json.state_tab || $node['Parse Config']?.json?.state_tab}}",
      columns: {
        mapped: {
          phone: "={{$json.phone}}",
          status: "opted_out",
          last_reply: "={{$json.message}}",
          opted_out_at: "={{new Date().toISOString()}}",
        },
      },
      options: { key: ["phone"] },
    },
    {
      position: [100, y],
      credentials: { googleSheets: "Google Sheets Account" },
    }
  );
  nodes.push(optOutState);
  conns[keywordRouter.name] = {
    main: [
      [{ node: optOutState.name, type: "main", index: 0 }],  // output 0
      [],  // output 1
      [],  // output 2
      [],  // output 3
    ],
  };

  // 4b. Output 1: Review Done → Update state
  const doneState = node(
    "Mark Review Done",
    "n8n-nodes-base.googleSheets",
    {
      operation: "appendOrUpdate",
      sheetId: "={{$json.sheet_id || $node['Parse Config']?.json?.sheet_id}}",
      range: "={{$json.state_tab || $node['Parse Config']?.json?.state_tab}}",
      columns: {
        mapped: {
          phone: "={{$json.phone}}",
          status: "review_done",
          last_reply: "={{$json.message}}",
          review_done_at: "={{new Date().toISOString()}}",
        },
      },
      options: { key: ["phone"] },
    },
    {
      position: [350, y],
      credentials: { googleSheets: "Google Sheets Account" },
    }
  );
  nodes.push(doneState);
  conns[keywordRouter.name].main[1] = [{ node: doneState.name, type: "main", index: 0 }];

  // 4c. Output 2: Positive → Send review request immediately + update state
  const posTwilio = node(
    "Send Review Request (Positive Reply)",
    "n8n-nodes-base.twilio",
    {
      resource: "message",
      operation: "create",
      to: "={{$json.phone}}",
      from: "={{$json.config?.twilio_from || $node['Parse Config']?.json?.twilio_from}}",
      body: "=Great to hear you're happy! Could you spare 30 seconds to leave a Google review? It helps others find us. {{$node['Parse Config']?.json?.review_link}} Reply DONE once posted.",
    },
    {
      position: [600, y],
      credentials: { twilioApi: "Twilio API" },
    }
  );
  nodes.push(posTwilio);
  conns[keywordRouter.name].main[2] = [{ node: posTwilio.name, type: "main", index: 0 }];

  const posState = node(
    "Update State (Requested via Reply)",
    "n8n-nodes-base.googleSheets",
    {
      operation: "appendOrUpdate",
      sheetId: "={{$json.sheet_id || $node['Parse Config']?.json?.sheet_id}}",
      range: "={{$json.state_tab || $node['Parse Config']?.json?.state_tab}}",
      columns: {
        mapped: {
          phone: "={{$json.phone}}",
          status: "review_requested",
          requested_at: "={{new Date().toISOString()}}",
          last_reply: "={{$json.message}}",
        },
      },
      options: { key: ["phone"] },
    },
    {
      position: [600, y + 180],
      credentials: { googleSheets: "Google Sheets Account" },
    }
  );
  nodes.push(posState);
  conns[posTwilio.name] = {
    main: [[{ node: posState.name, type: "main", index: 0 }]],
  };

  // 4d. Output 3: Other → Log as note
  const otherState = node(
    "Log Unrecognized Reply",
    "n8n-nodes-base.googleSheets",
    {
      operation: "appendOrUpdate",
      sheetId: "={{$json.sheet_id || $node['Parse Config']?.json?.sheet_id}}",
      range: "={{$json.state_tab || $node['Parse Config']?.json?.state_tab}}",
      columns: {
        mapped: {
          phone: "={{$json.phone}}",
          last_reply: "={{$json.message}}",
          last_reply_at: "={{new Date().toISOString()}}",
        },
      },
      options: { key: ["phone"] },
    },
    {
      position: [850, y],
      credentials: { googleSheets: "Google Sheets Account" },
    }
  );
  nodes.push(otherState);
  conns[keywordRouter.name].main[3] = [{ node: otherState.name, type: "main", index: 0 }];

  return { nodes, connections: conns };
}

// ═══════════════════════════════════════════════════════════════
// Generate and write
// ═══════════════════════════════════════════════════════════════
const wfMain = buildMainWorkflowV2();
const wfInbound = buildInboundWorkflow();

const wfMainFull = {
  name: "AGR - Main Scheduler",
  nodes: wfMain.nodes,
  connections: wfMain.connections,
  settings: {
    saveManualExecutions: true,
    callerPolicy: "workflowsFromSameOwner",
  },
  tags: ["auto-google-review"],
};

const wfInboundFull = {
  name: "AGR - Inbound Reply Handler",
  nodes: wfInbound.nodes,
  connections: wfInbound.connections,
  settings: {
    saveManualExecutions: true,
    callerPolicy: "workflowsFromSameOwner",
  },
  tags: ["auto-google-review"],
};

fs.mkdirSync(WORKFLOWS_DIR, { recursive: true });
fs.writeFileSync(
  path.join(WORKFLOWS_DIR, "workflow-main.json"),
  JSON.stringify(wfMainFull, null, 2)
);
fs.writeFileSync(
  path.join(WORKFLOWS_DIR, "workflow-inbound.json"),
  JSON.stringify(wfInboundFull, null, 2)
);

console.log("✅ Generated:");
console.log("   • workflows/workflow-main.json");
console.log("   • workflows/workflow-inbound.json");
console.log("\n⚠️  IMPORTANT: After importing into n8n, configure credentials:");
console.log("   • Google Sheets Account — connect your Google account");
console.log("   • Twilio API — enter your Twilio Account SID + Auth Token");
