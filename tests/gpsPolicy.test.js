import test from "node:test";
import assert from "node:assert/strict";
import {
  GPS_STALE_AFTER_MINUTES,
  getGpsStatus,
} from "../utils/gpsPolicy.js";

test("GPS status distinguishes recent, stale and expired location updates", () => {
  const now = new Date("2026-12-02T10:00:00.000Z").getTime();

  assert.equal(getGpsStatus(new Date(now - 30_000), now), "Online");
  assert.equal(getGpsStatus(new Date(now - 2 * 60_000), now), "Stale");
  assert.equal(
    getGpsStatus(
      new Date(now - (GPS_STALE_AFTER_MINUTES + 1) * 60_000),
      now
    ),
    "Unavailable"
  );
  assert.equal(getGpsStatus(null, now), "Unavailable");
});
