const test = require("node:test");
const assert = require("node:assert/strict");
const { isPrivateAddress, assertPublicUrl } = require("../lib/proxy");

test("blocks private and local hosts", () => {
  for (const host of ["localhost", "127.0.0.1", "10.1.2.3", "192.168.0.4", "172.16.0.1", "169.254.1.1", "::1", "app.local"]) {
    assert.equal(isPrivateAddress(host), true, host);
  }
  assert.equal(isPrivateAddress("example.com"), false);
  assert.equal(isPrivateAddress("1.1.1.1"), false);
});

test("rejects non-http and private URLs", async () => {
  await assert.rejects(assertPublicUrl(new URL("file:///c:/windows")), /http/);
  await assert.rejects(assertPublicUrl(new URL("http://127.0.0.1/")), /not allowed/);
});

test("allows a public host", async () => {
  await assertPublicUrl(new URL("https://example.com/"));
});
