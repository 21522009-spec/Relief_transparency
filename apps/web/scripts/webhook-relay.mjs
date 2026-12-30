import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

const ROUTE = "/api/webhooks/sepay";
const MAX_BODY_BYTES = 16 * 1024;
const DEFAULT_TARGET = `http://127.0.0.1:3000${ROUTE}`;
const FAILURE_BODY = JSON.stringify({ success: false });

export function validateTarget(target) {
  let url;
  try {
    url = new URL(target);
  } catch {
    throw new TypeError("Invalid webhook target URL");
  }

  if (
    url.protocol !== "http:" ||
    url.hostname !== "127.0.0.1" ||
    url.pathname !== ROUTE ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.port === "3101"
  ) {
    throw new TypeError("Target must be an HTTP loopback URL for the SePay webhook route");
  }
  return url;
}

function reply(res, statusCode, payload) {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
    "cache-control": "no-store",
  });
  res.end(payload);
}

async function readBoundedBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      const error = new Error("Request body too large");
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

async function readBoundedResponse(response) {
  const reader = response.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 1024) {
        await reader.cancel();
        throw new Error("Upstream response too large");
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks, size);
  } finally {
    reader.releaseLock();
  }
}

export function createWebhookRelay({ target = DEFAULT_TARGET } = {}) {
  const upstream = validateTarget(target);
  const server = createServer({ maxHeaderSize: 8 * 1024 }, async (req, res) => {
    if (req.method !== "POST" || req.url !== ROUTE) {
      req.resume();
      reply(res, 404, FAILURE_BODY);
      return;
    }

    const contentType = req.headers["content-type"];
    if (typeof contentType !== "string" || contentType.split(";", 1)[0].trim().toLowerCase() !== "application/json") {
      req.resume();
      reply(res, 415, FAILURE_BODY);
      return;
    }

    try {
      const body = await readBoundedBody(req);
      const headers = new Headers({ "content-type": contentType });
      for (const name of ["x-sepay-signature", "x-sepay-timestamp"]) {
        const value = req.headers[name];
        if (typeof value === "string") headers.set(name, value);
      }

      const response = await fetch(upstream, {
        method: "POST",
        headers,
        body,
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
      const responseBody = await readBoundedResponse(response);
      let success = false;
      if (response.status === 200 || response.status === 201) {
        try {
          const payload = JSON.parse(responseBody.toString("utf8"));
          success = payload !== null && typeof payload === "object" && payload.success === true;
        } catch {
          success = false;
        }
      }
      // Upstream response details and headers are deliberately discarded.
      reply(res, success ? 200 : 502, success ? JSON.stringify({ success: true }) : FAILURE_BODY);
    } catch (error) {
      reply(res, error?.statusCode === 413 ? 413 : 502, FAILURE_BODY);
    }
  });

  server.headersTimeout = 5_000;
  server.requestTimeout = 15_000;
  server.keepAliveTimeout = 2_000;
  server.maxRequestsPerSocket = 100;
  server.maxConnections = 64;
  return server;
}

async function main() {
  const target = process.env.RELIEF_WEBHOOK_TARGET ?? DEFAULT_TARGET;
  const server = createWebhookRelay({ target });
  server.on("error", () => {
    process.exitCode = 1;
  });
  server.listen(3101, "127.0.0.1", () => {
    process.stdout.write("Webhook relay listening at http://127.0.0.1:3101\n");
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    process.stderr.write("Unable to start webhook relay\n");
    process.exitCode = 1;
  });
}
