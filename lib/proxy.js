const dns = require("dns").promises;
const { Readable } = require("stream");

const MAX_HTML_BYTES = 5 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15000;

function isPrivateAddress(host) {
  const value = String(host || "").toLowerCase().replace(/^\[|\]$/g, "");
  if (!value || value === "localhost" || value.endsWith(".local") || value.endsWith(".internal")) {
    return true;
  }
  if (value === "::1" || value === "0.0.0.0") return true;

  const v4 = value.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const a = Number(v4[1]);
    const b = Number(v4[2]);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }

  if (value.includes(":")) {
    if (value.startsWith("fe80:") || value.startsWith("fc") || value.startsWith("fd")) return true;
    const mapped = value.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]);
  }
  return false;
}

async function assertPublicUrl(url) {
  if (!/^https?:$/.test(url.protocol)) {
    const error = new Error("Only http and https URLs are allowed");
    error.status = 400;
    throw error;
  }
  if (isPrivateAddress(url.hostname)) {
    const error = new Error("That address is not allowed");
    error.status = 400;
    throw error;
  }
  if (netIsIp(url.hostname)) return;

  let records;
  try {
    records = await dns.lookup(url.hostname, { all: true, verbatim: true });
  } catch {
    const error = new Error("Could not resolve that host");
    error.status = 400;
    throw error;
  }
  if (!records.length || records.some((record) => isPrivateAddress(record.address))) {
    const error = new Error("That address is not allowed");
    error.status = 400;
    throw error;
  }
}

function netIsIp(hostname) {
  const value = hostname.replace(/^\[|\]$/g, "");
  return /^(\d+\.){3}\d+$/.test(value) || value.includes(":");
}

function buildInjection(base) {
  const safeBase = JSON.stringify(base).replace(/</g, "\\u003c");
  const attrBase = base.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  return (
    `<base href="${attrBase}">` +
    `<script>(function(){
var BASE=${safeBase};
var media=null;
function post(m){try{parent.postMessage(m,location.origin)}catch(e){}}
addEventListener("message",function(e){
  var d=e.data;
  if(e.source===parent&&d&&d.type==="config"){try{media=new RegExp(d.media,d.flags)}catch(_){}}
});
post({type:"ready",url:BASE});
function handle(href){
  var u;try{u=new URL(href,BASE)}catch(_){return false}
  if(u.protocol!=="http:"&&u.protocol!=="https:")return false;
  if(media&&media.test(u.pathname)&&!/\\/lightbox\\/?$/.test(u.pathname)){
    u.pathname=u.pathname.replace(/\\/+$/,"")+"/lightbox";
    window.open(u.href,"_blank","noopener");
    return true;
  }
  post({type:"nav",url:u.href});
  return true;
}
document.addEventListener("click",function(e){
  if(e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.defaultPrevented)return;
  var a=e.target.closest&&e.target.closest("a[href]");
  if(!a||typeof a.href!=="string")return;
  var raw=a.getAttribute("href")||"";
  if(/^\\s*(javascript|mailto|tel|data|blob):/i.test(raw))return;
  if(raw.charAt(0)==="#"){
    e.preventDefault();
    var id=raw.slice(1);
    try{id=decodeURIComponent(id)}catch(_){}
    var el=id&&document.getElementById(id);
    if(el)el.scrollIntoView();else if(!id)scrollTo(0,0);
    return;
  }
  if(handle(a.href)){e.preventDefault();e.stopImmediatePropagation();}
},true);
document.addEventListener("submit",function(e){
  var f=e.target;
  if(!f||f.tagName!=="FORM"||(f.method||"get").toLowerCase()!=="get")return;
  try{
    var u=new URL(f.getAttribute("action")||BASE,BASE);
    new FormData(f).forEach(function(v,k){if(typeof v==="string")u.searchParams.set(k,v)});
    e.preventDefault();
    handle(u.href);
  }catch(_){}
},true);
})();</script>`
  );
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]
  ));
}

function sendHtml(res, status, html) {
  res.statusCode = status;
  res.setHeader("content-type", "text/html; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.setHeader("x-content-type-options", "nosniff");
  res.end(html);
}

async function readHtml(response) {
  const reader = response.body && response.body.getReader ? response.body.getReader() : null;
  if (!reader) return response.text();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_HTML_BYTES) {
      await reader.cancel();
      const error = new Error("Page is too large to display");
      error.status = 502;
      throw error;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function handleProxy(req, res) {
  const target = req.query && req.query.url;
  let url;
  try {
    url = new URL(target);
  } catch {
    return sendHtml(res, 400, "<body>Invalid URL</body>");
  }

  try {
    await assertPublicUrl(url);
    const upstream = await fetch(url.href, {
      redirect: "follow",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        "user-agent": req.headers["user-agent"] || "Mozilla/5.0",
        accept: req.headers.accept || "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        "accept-language": req.headers["accept-language"] || "en-US,en;q=0.9",
      },
    });

    let finalUrl;
    try {
      finalUrl = new URL(upstream.url || url.href);
      await assertPublicUrl(finalUrl);
    } catch (error) {
      error.status = error.status || 400;
      throw error;
    }

    const type = upstream.headers.get("content-type") || "application/octet-stream";
    res.setHeader("cache-control", "no-store");
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("referrer-policy", "no-referrer");

    if (type.toLowerCase().includes("text/html")) {
      let html = await readHtml(upstream);
      html = html.replace(/<meta[^>]+http-equiv=["']?content-security-policy[^>]*>/gi, "");
      html = html.replace(/<meta[^>]+http-equiv=["']?x-frame-options[^>]*>/gi, "");
      const inject = buildInjection(finalUrl.href);
      if (/<head[^>]*>/i.test(html)) html = html.replace(/<head[^>]*>/i, (match) => match + inject);
      else if (/<html[^>]*>/i.test(html)) html = html.replace(/<html[^>]*>/i, (match) => `${match}<head>${inject}</head>`);
      else html = `<!doctype html><head>${inject}</head>${html}`;
      return sendHtml(res, upstream.status, html);
    }

    res.statusCode = upstream.status;
    res.setHeader("content-type", type);
    if (!upstream.body) return res.end();
    Readable.fromWeb(upstream.body).pipe(res);
  } catch (error) {
    const status = error.status || 502;
    const message = status === 400 ? error.message : "Couldn't load this page.";
    sendHtml(res, status, `<body style="font:14px system-ui;padding:24px;color:#333"><b>${escapeHtml(message)}</b></body>`);
  }
}

module.exports = { handleProxy, isPrivateAddress, assertPublicUrl };
