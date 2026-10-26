import { strict as assert } from "node:assert";
import { test } from "node:test";
import { MESSAGE_MAX_AGE_SECONDS, mediaStoragePath, purgeCutoff } from "../policy";

test("maximum age is 7 days", () => {
  assert.equal(MESSAGE_MAX_AGE_SECONDS, 604800);
});

test("cutoff is 7 days before now", () => {
  const now = new Date("2026-10-22T10:00:00Z");
  assert.equal(purgeCutoff(now).toISOString(), "2026-10-15T10:00:00.000Z");
});

test("media path comes from the message's own location", () => {
  assert.equal(mediaStoragePath("c1", "m1"), "media/c1/m1");
});
