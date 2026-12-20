import { test } from "node:test";
import assert from "node:assert/strict";
import { getApod, nasaKey } from "../lib/src/apod.js";
import { getSecrets } from "../lib/src/secret-config.js";

const entry = {
  title: "Moon",
  explanation: "Lunar eclipse",
  url: "https://science.nasa.gov/moon/",
  hdurl: "https://assets.science.nasa.gov/moon.jpg",
  media_type: "image",
  alt: "Red moon",
};

async function request(t, data, ok = true) {
  t.mock.method(nasaKey, "value", () => "local-placeholder");
  const fetchMock = t.mock.method(global, "fetch", async () => ({
    ok,
    json: async () => data,
  }));
  const res = {
    code: 200,
    status(code) {
      this.code = code;
      return this;
    },
    json(body) {
      this.body = body;
    },
  };
  await getApod({ query: { url: "https://example.org" } }, res);
  const [url] = fetchMock.mock.calls[0].arguments;
  assert.equal(
    url.origin + url.pathname,
    "https://science.nasa.gov/wp-json/wp/v2/apod-basic/",
  );
  assert.equal(url.searchParams.get("api_key"), "local-placeholder");
  assert.equal(url.searchParams.get("per_page"), "1");
  assert.equal(JSON.stringify(res.body).includes("local-placeholder"), false);
  return res;
}

test("the server secret is outside the controller list", () => {
  for (const env of ["development", "production"]) {
    assert.equal(
      getSecrets(env).some((s) => s.name === nasaKey.name),
      false,
    );
  }
});

test("empty, unsafe and failed requests return a generic retryable error", async (t) => {
  for (const data of [
    [],
    [{ ...entry, url: "https://example.org/" }],
    [{ ...entry, title: "local-placeholder" }],
    null,
  ]) {
    const res = await request(t, data, data !== null);
    assert.equal(res.code, 502);
    assert.deepEqual(res.body, { error: "APOD unavailable" });
    t.mock.restoreAll();
  }
});

test("returns only card fields and reuses the daily result", async (t) => {
  const res = await request(t, [
    {
      ...entry,
      explanation:
        '<strong>Explanation:</strong> <a href="https://science.nasa.gov/">Lunar</a> eclipse<br />&amp; stars.',
      basic_html: "unused",
    },
  ]);
  assert.equal(res.code, 200);
  assert.deepEqual(res.body, {
    title: entry.title,
    explanation: "Explanation: Lunar eclipse & stars.",
    url: entry.url,
    hdurl: entry.hdurl,
    alt: entry.alt,
  });
  await getApod({}, res);
  assert.equal(global.fetch.mock.callCount(), 1);
});

test("after expiry a video links to the article without an image", async (t) => {
  const now = Date.now();
  t.mock.method(Date, "now", () => now + 600000);
  const res = await request(t, [{ ...entry, media_type: "video" }]);
  assert.equal(res.body.hdurl, undefined);
  assert.equal(res.body.url, entry.url);
});
