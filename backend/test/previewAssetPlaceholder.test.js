const assert = require("node:assert/strict");
const test = require("node:test");

const { oversizedAssetPlaceholder } = require("../utils/preview/previewBundler");

test("oversized preview assets become an in-place SVG placeholder with the size limit message", () => {
  const dataUrl = oversizedAssetPlaceholder("frontend/src/assets/RETHISH SIR HOME PAGE IMG.png", 1717 * 1024, 512 * 1024);
  assert.match(dataUrl, /^data:image\/svg\+xml;base64,/);

  const svg = Buffer.from(dataUrl.split(",")[1], "base64").toString("utf8");
  assert.match(svg, /Image not loaded/);
  assert.match(svg, /RETHISH SIR HOME PAGE IMG\.png/);
  assert.match(svg, /1717 KB/);
  assert.match(svg, /512 KB preview limit/);
});
