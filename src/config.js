const fs = require("fs");
const path = require("path");

function loadDotEnv() {
  const envPath = path.join(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;

  const raw = fs.readFileSync(envPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (!process.env[key]) process.env[key] = value;
  }
}

function boolEnv(name, fallback = false) {
  const value = process.env[name];
  if (value == null || value === "") return fallback;
  return ["1", "true", "yes", "on"].includes(String(value).toLowerCase());
}

function intEnv(name, fallback) {
  const value = process.env[name];
  if (value == null || value === "") return fallback;
  const parsed = parseInt(value, 10);
  if (Number.isNaN(parsed)) {
    throw new Error(`Invalid integer env ${name}=${value}`);
  }
  return parsed;
}

function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env ${name}`);
  return value;
}

function loadConfig() {
  loadDotEnv();

  return {
    dbUrl: requireEnv("CONTROL_PLANE_DATABASE_URL"),
    workerId: process.env.DISPATCHER_WORKER_ID || `dispatcher-${process.pid}`,
    role: process.env.DISPATCHER_ROLE || "all",
    pollMs: intEnv("DISPATCHER_POLL_MS", 5000),
    heartbeatMs: intEnv("DISPATCHER_HEARTBEAT_MS", 20000),
    leaseMs: intEnv("DISPATCHER_LEASE_MS", 120000),
    maxGlobalActive: intEnv("DISPATCHER_MAX_GLOBAL_ACTIVE", 2),
    defaultTimezone:
      process.env.DISPATCHER_DEFAULT_TIMEZONE || "America/Mexico_City",
    launchMode: process.env.DISPATCHER_LAUNCH_MODE || "dry-run",
    webhookUrl: process.env.DISPATCHER_LAUNCH_WEBHOOK_URL || "",
    webhookToken: process.env.DISPATCHER_LAUNCH_WEBHOOK_TOKEN || "",
    enableHealthServer: boolEnv("DISPATCHER_ENABLE_HEALTH_SERVER", true),
    healthPort: intEnv("DISPATCHER_HEALTH_PORT", 8081),
    bridgePort: intEnv("BRIDGE_PORT", 8082),
    bridgeToken: process.env.BRIDGE_TOKEN || "",
    bridgeMode: process.env.BRIDGE_MODE || "dry-run",
    bridgeReleaseCommand: process.env.BRIDGE_RELEASE_COMMAND || "",
    bridgeReleaseTimeoutMs: intEnv("BRIDGE_RELEASE_TIMEOUT_MS", 30000),
  };
}

module.exports = { loadConfig };
