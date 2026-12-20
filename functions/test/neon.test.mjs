import test from "node:test";
import assert from "node:assert/strict";
import { DBController } from "../lib/src/controllers/db.controller.js";

test("the deployed Neon alias selects the development credentials", async () => {
  Object.assign(process.env, {
    NODE_ENV: "production",
    DB_ENV: "Neon",
    DB_NAME: "test",
    NEON_HOST_DEV: "shared.example.invalid",
    NEON_USER_DEV: "test",
    NEON_PASS_DEV: "placeholder",
    NEON_HOST_PROD: "other.invalid",
  });
  const db = new DBController();
  const pool = await db.startUpDBService();
  try {
    assert.equal(
      new URL(pool.options.connectionString).hostname,
      process.env.NEON_HOST_DEV,
    );
  } finally {
    await db.closeDB();
  }
});
