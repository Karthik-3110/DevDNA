const assert = require("node:assert/strict");
const test = require("node:test");

test("safeStorage handles both working and sandbox-blocked window storage", async () => {
  const {
    safeGetItem,
    safeSetItem,
    safeRemoveItem,
    safeSessionGetItem,
    safeSessionSetItem,
    safeSessionRemoveItem,
  } = await import("../../frontend/src/lib/safeStorage.js");

  const originalWindow = globalThis.window;
  try {
    // 1. Working storage
    const store = new Map();
    const session = new Map();
    const makeStorage = (map) => ({
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => { map.set(k, String(v)); },
      removeItem: (k) => { map.delete(k); },
    });
    globalThis.window = {
      localStorage: makeStorage(store),
      sessionStorage: makeStorage(session),
    };

    assert.equal(safeGetItem("theme"), null);
    assert.equal(safeSetItem("theme", "dark"), true);
    assert.equal(safeGetItem("theme"), "dark");
    assert.equal(safeRemoveItem("theme"), true);
    assert.equal(safeGetItem("theme"), null);

    assert.equal(safeSessionSetItem("mode", "preview"), true);
    assert.equal(safeSessionGetItem("mode"), "preview");
    assert.equal(safeSessionRemoveItem("mode"), true);
    assert.equal(safeSessionGetItem("mode"), null);

    // 2. Sandboxed document where accessing window.localStorage / sessionStorage throws
    globalThis.window = {};
    Object.defineProperty(globalThis.window, "localStorage", {
      get() {
        throw new Error("Failed to read the 'localStorage' property from 'Window': The document is sandboxed and lacks the 'allow-same-origin' flag.");
      },
    });
    Object.defineProperty(globalThis.window, "sessionStorage", {
      get() {
        throw new Error("Failed to read the 'sessionStorage' property from 'Window': The document is sandboxed and lacks the 'allow-same-origin' flag.");
      },
    });

    assert.equal(safeGetItem("theme"), null);
    assert.equal(safeSetItem("theme", "dark"), false);
    assert.equal(safeRemoveItem("theme"), false);
    assert.equal(safeSessionGetItem("mode"), null);
    assert.equal(safeSessionSetItem("mode", "preview"), false);
    assert.equal(safeSessionRemoveItem("mode"), false);
  } finally {
    globalThis.window = originalWindow;
  }
});
