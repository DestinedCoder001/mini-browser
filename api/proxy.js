const { handleProxy } = require("../lib/proxy");

module.exports = function proxy(req, res) {
  const url = new URL(req.url, "http://localhost");
  req.query = Object.fromEntries(url.searchParams);
  return handleProxy(req, res);
};
