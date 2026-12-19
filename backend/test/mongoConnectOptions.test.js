const assert = require("node:assert/strict");
const test = require("node:test");

const {
  mongoConnectOptions,
  DEFAULT_HEARTBEAT_FREQUENCY_MS,
} = require("../config/db");

test("mongo heartbeat defaults to 60s instead of the driver-default 10s", () => {
  assert.equal(DEFAULT_HEARTBEAT_FREQUENCY_MS, 60_000);
  assert.deepEqual(mongoConnectOptions({}), { heartbeatFrequencyMS: 60_000 });
});

test("mongo heartbeat honours a valid env override", () => {
  assert.deepEqual(mongoConnectOptions({ MONGO_HEARTBEAT_FREQUENCY_MS: "10000" }), {
    heartbeatFrequencyMS: 10_000,
  });
  assert.deepEqual(mongoConnectOptions({ MONGO_HEARTBEAT_FREQUENCY_MS: "45000" }), {
    heartbeatFrequencyMS: 45_000,
  });
});

test("mongo heartbeat falls back to the default for invalid env values", () => {
  for (const bad of ["", "abc", "0", "-5000"]) {
    assert.deepEqual(
      mongoConnectOptions({ MONGO_HEARTBEAT_FREQUENCY_MS: bad }),
      { heartbeatFrequencyMS: DEFAULT_HEARTBEAT_FREQUENCY_MS },
      `value ${JSON.stringify(bad)} should fall back`,
    );
  }
});
