// Links whose path matches this open in a new tab with /lightbox appended.
// e.g. site.com/media/123  ->  site.com/media/123/lightbox
// /media/user and /media/users (and paths under them) stay in this frame.
const MEDIA_PATTERN = /\/media\/(?!users?(?:\/|$))[^/]+/i;
const LAST_URL_KEY = "mini-browser:url";

const $ = (id) => document.getElementById(id);
const frame = $("frame");
const input = $("url");
const progress = $("progress");
const backBtn = $("back");
const fwdBtn = $("fwd");

let hist = [];
let idx = -1;

function normalize(value) {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.href;
  } catch {
    return null;
  }
}

function setBusy(on) {
  progress.classList.remove("on", "done");
  void progress.offsetWidth;
  progress.classList.add(on ? "on" : "done");
}

function syncButtons() {
  backBtn.disabled = idx <= 0;
  fwdBtn.disabled = idx >= hist.length - 1;
}

function remember(url) {
  try { localStorage.setItem(LAST_URL_KEY, url); } catch { /* private mode */ }
}

function show(url) {
  input.value = url;
  remember(url);
  setBusy(true);
  frame.src = `/api/proxy?url=${encodeURIComponent(url)}`;
  syncButtons();
}

function load(url) {
  if (hist[idx] === url) return show(url);
  hist = hist.slice(0, idx + 1);
  hist.push(url);
  idx = hist.length - 1;
  show(url);
}

function go(url) {
  const next = normalize(url);
  if (!next) {
    input.setCustomValidity("Enter a valid http(s) address");
    input.reportValidity();
    return;
  }
  input.setCustomValidity("");
  load(next);
  frame.focus();
}

$("bar").addEventListener("submit", (event) => {
  event.preventDefault();
  go(input.value);
});

backBtn.onclick = () => { if (idx > 0) { idx -= 1; show(hist[idx]); } };
fwdBtn.onclick = () => { if (idx < hist.length - 1) { idx += 1; show(hist[idx]); } };
$("reload").onclick = () => { if (idx >= 0) show(hist[idx]); };

frame.addEventListener("load", () => setBusy(false));

window.addEventListener("message", (event) => {
  if (event.origin !== location.origin || event.source !== frame.contentWindow) return;
  const data = event.data || {};
  if (data.type === "ready") {
    event.source.postMessage(
      { type: "config", media: MEDIA_PATTERN.source, flags: MEDIA_PATTERN.flags },
      location.origin
    );
    if (typeof data.url === "string" && idx >= 0) {
      hist[idx] = data.url;
      input.value = data.url;
      remember(data.url);
    }
    setBusy(false);
  } else if (data.type === "nav" && typeof data.url === "string") {
    const next = normalize(data.url);
    if (next) load(next);
  }
});

window.addEventListener("keydown", (event) => {
  if (!event.altKey || event.metaKey || event.ctrlKey) return;
  if (event.key === "ArrowLeft") { event.preventDefault(); backBtn.click(); }
  else if (event.key === "ArrowRight") { event.preventDefault(); fwdBtn.click(); }
});

input.addEventListener("focus", () => input.select());
input.addEventListener("input", () => input.setCustomValidity(""));

const saved = localStorage.getItem(LAST_URL_KEY);
if (saved) input.value = saved;
input.focus();
