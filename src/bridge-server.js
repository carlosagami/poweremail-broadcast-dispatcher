const http = require("http");
const { exec } = require("child_process");
const { promisify } = require("util");

const logger = require("./logger");
const { loadConfig } = require("./config");
const { createDb } = require("./db");
const { createBridgeRepository } = require("./bridge-repository");
const { chunkError } = require("./utils");

const execAsync = promisify(exec);

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1024 * 1024) {
        reject(new Error("Request body too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (err) {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, status, payload) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(payload));
}

function isAuthorized(req, token) {
  if (!token) return false;
  const header = req.headers.authorization || "";
  return header === `Bearer ${token}`;
}

function validatePayload(payload) {
  const required = [
    "dispatch_id",
    "tenant_id",
    "tenant_key",
    "sendy_campaign_id",
    "flow_type",
  ];
  for (const key of required) {
    if (payload[key] == null || payload[key] === "") {
      throw new Error(`Missing required field ${key}`);
    }
  }
}

async function runReleaseCommand(config, payload, launchJobId) {
  if (!config.bridgeReleaseCommand) {
    throw new Error("BRIDGE_RELEASE_COMMAND is empty");
  }

  const env = {
    ...process.env,
    LAUNCH_JOB_ID: String(launchJobId),
    DISPATCH_ID: String(payload.dispatch_id),
    DISPATCH_CAMPAIGN_ID: String(payload.dispatch_campaign_id || ""),
    TENANT_ID: String(payload.tenant_id),
    TENANT_KEY: String(payload.tenant_key),
    SENDY_CAMPAIGN_ID: String(payload.sendy_campaign_id),
    FLOW_TYPE: String(payload.flow_type || "broadcast"),
    SOURCE_SYSTEM: String(payload.source_system || ""),
    SOURCE_OBJECT_ID: String(payload.source_object_id || ""),
    EXPECTED_DOMAIN: String(payload.expected_domain || ""),
    SUBJECT: String(payload.subject || ""),
  };

  return execAsync(config.bridgeReleaseCommand, {
    env,
    timeout: config.bridgeReleaseTimeoutMs,
    maxBuffer: 1024 * 1024,
  });
}

async function main() {
  const config = loadConfig();
  const db = createDb(config);
  const repo = createBridgeRepository(db);
  const state = { dbReady: false };

  await repo.ping();
  state.dbReady = true;

  if (!config.bridgeToken) {
    throw new Error("BRIDGE_TOKEN is required");
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (req.method === "GET" && req.url === "/healthz") {
        return sendJson(res, 200, {
          ok: true,
          service: "poweremail-dispatcher-bridge",
          mode: config.bridgeMode,
        });
      }

      if (req.method === "GET" && req.url === "/readyz") {
        return sendJson(res, state.dbReady ? 200 : 503, {
          ready: Boolean(state.dbReady),
        });
      }

      if (req.method === "POST" && req.url === "/launch") {
        if (!isAuthorized(req, config.bridgeToken)) {
          return sendJson(res, 401, { ok: false, error: "unauthorized" });
        }

        const payload = await readJson(req);
        validatePayload(payload);

        const launchJob = await repo.createLaunchJob(payload, config.workerId);
        logger.info("bridge.launch.accepted", {
          launch_job_id: launchJob.launch_job_id,
          dispatch_id: payload.dispatch_id,
          tenant_key: payload.tenant_key,
          sendy_campaign_id: payload.sendy_campaign_id,
          flow_type: payload.flow_type,
          bridge_mode: config.bridgeMode,
        });

        if (config.bridgeMode === "dry-run") {
          await repo.setLaunchJobState(launchJob.launch_job_id, "accepted", {
            release_command: config.bridgeReleaseCommand || null,
          });
          return sendJson(res, 202, {
            ok: true,
            launch_job_id: launchJob.launch_job_id,
            launch_state: "accepted",
            bridge_mode: "dry-run",
          });
        }

        const result = await runReleaseCommand(
          config,
          payload,
          launchJob.launch_job_id
        );

        await repo.setLaunchJobState(launchJob.launch_job_id, "triggered", {
          release_command: config.bridgeReleaseCommand,
          release_exit_code: 0,
          release_stdout: result.stdout || null,
          release_stderr: result.stderr || null,
        });

        logger.info("bridge.launch.triggered", {
          launch_job_id: launchJob.launch_job_id,
          dispatch_id: payload.dispatch_id,
          tenant_key: payload.tenant_key,
          sendy_campaign_id: payload.sendy_campaign_id,
        });

        return sendJson(res, 202, {
          ok: true,
          launch_job_id: launchJob.launch_job_id,
          launch_state: "triggered",
          bridge_mode: config.bridgeMode,
        });
      }

      return sendJson(res, 404, { ok: false, error: "not_found" });
    } catch (err) {
      logger.error("bridge.request_failed", { error: chunkError(err) });
      return sendJson(res, 500, { ok: false, error: err.message });
    }
  });

  server.listen(config.bridgePort, () => {
    logger.info("bridge.started", {
      worker_id: config.workerId,
      bridge_mode: config.bridgeMode,
      bridge_port: config.bridgePort,
    });
  });
}

main().catch((err) => {
  logger.error("bridge.fatal", { error: chunkError(err) });
  process.exit(1);
});
