import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { get } from "node:http";
import pg from "pg";
import { nasaKey } from "../lib/src/apod.js";

test("GET /apod requires App Check and runs without a database", async (t) => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  t.after(() => {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  });
  const connect = t.mock.method(pg.Pool.prototype, "connect", () => {
    throw new Error("Unexpected database connection");
  });
  const { initializeApp, deleteApp } = await import("firebase-admin/app");
  const { getAppCheck } = await import("firebase-admin/app-check");
  const app = initializeApp({ projectId: "demo-apod" });
  t.after(() => deleteApp(app));
  t.mock.method(getAppCheck(), "verifyToken", async (token) => {
    assert.equal(token, "local-test");
    return {};
  });
  t.mock.method(nasaKey, "value", () => "local-placeholder");
  const upstream = t.mock.method(global, "fetch", async () => ({
    ok: true,
    json: async () => [
      { title: "Moon", url: "https://science.nasa.gov/moon/" },
    ],
  }));
  const server = (await import("../lib/src/app.js"))
    .createAppV4()
    .listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const request = (headers) =>
    new Promise((resolve, reject) => {
      get(
        {
          host: "127.0.0.1",
          port: server.address().port,
          path: "/apod",
          headers,
        },
        (res) => {
          let body = "";
          res.on("data", (chunk) => {
            body += chunk;
          });
          res.on("end", () => resolve({ status: res.statusCode, body }));
        },
      ).on("error", reject);
    });
  assert.equal((await request({})).status, 401);
  assert.equal(upstream.mock.callCount(), 0);
  const result = await request({ "X-Firebase-AppCheck": "local-test" });
  assert.equal(result.status, 200);
  assert.equal(JSON.parse(result.body).title, "Moon");
  assert.equal(connect.mock.callCount(), 0);
});
