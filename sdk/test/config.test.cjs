const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { configureVerification } = require("../dist/ui/configureVerification.js");

describe("resolve", () => {
  it("hosted baseUrl resolves to humanly.addrite.uk", () => {
    const cfg = configureVerification({ baseUrl: "default", apiKey: "key" });
    assert.equal(cfg.backend.baseUrl, "https://humanly.addrite.uk");
  });

  it("backend headers returns Authorization Bearer key", async () => {
    const cfg = configureVerification({ baseUrl: "default", apiKey: "key" });
    const headers = await cfg.backend.headers();
    assert.equal(headers["Authorization"], "Bearer key");
  });

  it("default forbids custom headers", () => {
    assert.throws(() => {
      configureVerification({
        baseUrl: "default",
        apiKey: "key",
        headers: { "X-Custom": "val" },
      });
    }, /Custom headers require self-hosting/);
  });

  it("invalid key with whitespace throws", () => {
    assert.throws(() => {
      configureVerification({ baseUrl: "default", apiKey: "bad key" });
    }, /Invalid apiKey/);
  });
});
