const http = require("http");
const fs = require("fs");
const path = require("path");
const { handleProxy } = require("./lib/proxy");

const root = __dirname;
const port = Number(process.env.PORT) || 3000;
const files = {
  "/index.html": "text/html; charset=utf-8",
  "/style.css": "text/css; charset=utf-8",
  "/script.js": "text/javascript; charset=utf-8",
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${port}`);
  if (url.pathname === "/api/proxy") {
    req.query = Object.fromEntries(url.searchParams);
    return handleProxy(req, res);
  }

  const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
  const type = files[pathname];
  if (!type) {
    res.statusCode = 404;
    return res.end("Not found");
  }
  fs.readFile(path.join(root, pathname), (error, body) => {
    if (error) {
      res.statusCode = 404;
      return res.end("Not found");
    }
    res.setHeader("content-type", type);
    res.end(body);
  });
});

server.listen(port, () => {
  console.log(`Mini browser at http://localhost:${port}`);
});
