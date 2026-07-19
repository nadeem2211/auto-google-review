#!/usr/bin/env node
/**
 * ═══════════════════════════════════════════════════════════════
 * Auto Google Review — Config Reader
 * ═══════════════════════════════════════════════════════════════
 * Reads config.yaml from /etc/auto-google-review/ and outputs
 * the resolved configuration as JSON to stdout.
 *
 * Usage: agr-config
 *        agr-config /path/to/custom/config.yaml
 *
 * Environment variables override config values. Prefix with AGR_:
 *   AGR_BUSINESS_NAME        → business.name
 *   AGR_GOOGLE_PLACE_ID      → business.google_place_id
 *   AGR_TWILIO_ACCOUNT_SID   → messaging.twilio.account_sid
 *   ... (dot-separated path, uppercase, underscore)
 *
 * This allows Docker Compose to override config without modifying
 * the YAML file.
 * ═══════════════════════════════════════════════════════════════
 */

const fs = require("fs");
const path = require("path");
const yaml = require("js-yaml");

const CONFIG_PATH = process.argv[2] || "/etc/auto-google-review/config.yaml";
const ENV_PREFIX = "AGR_";

function resolveConfig() {
  // 1. Load YAML
  if (!fs.existsSync(CONFIG_PATH)) {
    console.error(`Config file not found: ${CONFIG_PATH}`);
    process.exit(1);
  }

  const raw = fs.readFileSync(CONFIG_PATH, "utf-8");
  const config = yaml.load(raw);

  // 2. Override with environment variables (AGR_*)
  Object.keys(process.env).forEach((key) => {
    if (!key.startsWith(ENV_PREFIX)) return;

    const configPath = key
      .slice(ENV_PREFIX.length)
      .toLowerCase()
      .replace(/_([a-z])/g, (_, c) => `.${c}`)
      .split(".");

    let target = config;
    for (let i = 0; i < configPath.length - 1; i++) {
      if (!target[configPath[i]]) target[configPath[i]] = {};
      target = target[configPath[i]];
    }
    target[configPath[configPath.length - 1]] = process.env[key];
  });

  // 3. Build derived values
  config._derived = {
    review_link: `https://search.google.com/local/writereview?placeid=${config.business.google_place_id}`,
  };

  return config;
}

try {
  const config = resolveConfig();
  console.log(JSON.stringify(config, null, 2));
} catch (err) {
  console.error(`Failed to read config: ${err.message}`);
  process.exit(1);
}
