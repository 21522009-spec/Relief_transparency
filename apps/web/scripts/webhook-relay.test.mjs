import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { createWebhookRelay } from "./webhook-relay.mjs";

let upstream;
let relay;
let upstreamUrl;
let relayUrl;
let seen = [];
let redirect = false;
let responseStatus = 200;
let responseBody = '{"success":true,"debug":"must not escape"}';

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve(server.address().port);
    });
  });
}

function close(server) {
  return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

async function request(path, options = {}) {
  return fetch(`${relayUrl}${path}`, { ...options, redirect: "manual" });
}

before(async () => {
  upstream = createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      seen.push({
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: Buffer.concat(chunks),
      });
      if (redirect) {
        res.writeHead(302, { location: "http://127.0.0.1:1/should-not-be-requested" });
      } else {
        res.writeHead(responseStatus, { "content-type": "application/json", "set-cookie": "secret=upstream" });
        res.end(responseBody);
      }
      if (redirect) res.end();
    });
  });
  const upstreamPort = await listen(upstream);
  upstreamUrl = `http://127.0.0.1:${upstreamPort}/api/webhooks/sepay`;
  relay = createWebhookRelay({ target: upstreamUrl });
  const relayPort = await listen(relay);
  relayUrl = `http://127.0.0.1:${relayPort}`;
});

after(async () => {
  await close(relay);
  await close(upstream);
});

test("forwards exact raw bytes and only the allowed headers", async () => {
  seen = [];
  const raw = Buffer.from('{ "amount": 100, "unicode": "☃" }');
  const response = await request("/api/webhooks/sepay", {
    method: "POST",
    headers: {
      "content-type": "application/json; charset=utf-8",
      "x-sepay-signature": "synthetic-signature",
      "x-sepay-timestamp": "synthetic-timestamp",
      cookie: "session=secret",
      authorization: "Bearer secret",
      "x-forwarded-for": "203.0.113.5",
    },
    body: raw,
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { success: true });
  assert.equal(response.headers.get("set-cookie"), null);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, "/api/webhooks/sepay");
  assert.deepEqual(seen[0].body, raw);
  assert.equal(seen[0].headers["content-type"], "application/json; charset=utf-8");
  assert.equal(seen[0].headers["x-sepay-signature"], "synthetic-signature");
  assert.equal(seen[0].headers["x-sepay-timestamp"], "synthetic-timestamp");
  for (const name of ["cookie", "authorization", "x-forwarded-for"]) assert.equal(seen[0].headers[name], undefined);
});

test("non-webhook routes, query strings, encoded paths, and other methods never reach upstream", async () => {
  seen = [];
  for (const [path, method] of [
    ["/", "POST"],
    ["/admin", "POST"],
    ["/api/webhooks/sepay?x=1", "POST"],
    ["/api/webhooks/%73epay", "POST"],
    ["/api/webhooks/sepay", "GET"],
  ]) {
    const response = await request(path, { method });
    assert.equal(response.status, 404);
  }
  assert.equal(seen.length, 0);
});

test("oversized payload returns 413 without forwarding", async () => {
  seen = [];
  const response = await request("/api/webhooks/sepay", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: Buffer.alloc(16 * 1024 + 1, 0x61),
  });
  assert.equal(response.status, 413);
  assert.equal(seen.length, 0);
});

test("wrong media type returns 415 without forwarding", async () => {
  seen = [];
  const response = await request("/api/webhooks/sepay", {
    method: "POST",
    headers: { "content-type": "text/plain" },
    body: "synthetic",
  });
  assert.equal(response.status, 415);
  assert.equal(seen.length, 0);
});

test("unreachable upstream returns a generic 502", async () => {
  const unused = createWebhookRelay({ target: "http://127.0.0.1:1/api/webhooks/sepay" });
  const port = await listen(unused);
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/webhooks/sepay`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { success: false });
  } finally {
    await close(unused);
  }
});

test("redirect response is not followed and becomes a generic 502", async () => {
  seen = [];
  redirect = true;
  try {
    const response = await request("/api/webhooks/sepay", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { success: false });
    assert.equal(seen.length, 1);
  } finally {
    redirect = false;
  }
});

test("200 with success false is rejected", async () => {
  responseStatus = 200;
  responseBody = '{"success":false}';
  try {
    const response = await request("/api/webhooks/sepay", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { success: false });
  } finally {
    responseBody = '{"success":true,"debug":"must not escape"}';
  }
});

test("200 with HTML is rejected", async () => {
  responseStatus = 200;
  responseBody = "<html>synthetic error page</html>";
  try {
    const response = await request("/api/webhooks/sepay", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { success: false });
  } finally {
    responseBody = '{"success":true,"debug":"must not escape"}';
  }
});

test("204 is rejected even though it is a successful HTTP status", async () => {
  responseStatus = 204;
  try {
    const response = await request("/api/webhooks/sepay", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { success: false });
  } finally {
    responseStatus = 200;
  }
});

test("upstream response larger than 1024 bytes is rejected", async () => {
  responseStatus = 200;
  responseBody = JSON.stringify({ success: true, padding: "x".repeat(1100) });
  try {
    const response = await request("/api/webhooks/sepay", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { success: false });
  } finally {
    responseBody = '{"success":true,"debug":"must not escape"}';
  }
});
