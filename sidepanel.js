import { runAgent, stripThinking } from "./minimax-client.js";
import { TOOL_SCHEMAS } from "./tools.js";

const SYSTEM_PROMPT = `You are CCM, a browser-controlling AI agent embedded in a Chrome side panel.
You have tools to read and operate the user's currently active tab, including running arbitrary JavaScript.
Plan briefly, then call tools. Prefer reading the page first (read_page or query_selector) before clicking or filling.
For SPAs or slow pages, ALWAYS prefer wait_for_selector over wait — it returns as soon as the target element appears, avoiding wasted steps polling with read_page.
After completing the task, reply with a short natural-language summary. Never invent selectors—verify with query_selector.`;

const log = document.getElementById("log");
const input = document.getElementById("input");
const sendBtn = document.getElementById("send-btn");
const clearBtn = document.getElementById("clear-btn");
const themeBtn = document.getElementById("theme-btn");

(async () => {
  const { ccmTheme } = await chrome.storage.local.get("ccmTheme");
  applyTheme(ccmTheme || "dark");
})();
function applyTheme(t) {
  document.documentElement.setAttribute("data-theme", t);
  themeBtn.textContent = t === "light" ? "☀" : "☾";
}
themeBtn.addEventListener("click", async () => {
  const cur = document.documentElement.getAttribute("data-theme") || "dark";
  const next = cur === "light" ? "dark" : "light";
  applyTheme(next);
  await chrome.storage.local.set({ ccmTheme: next });
});
const usageEl = document.getElementById("usage");

const usageTotals = { prompt: 0, completion: 0, total: 0 };
function formatN(n) {
  n = Number(n) || 0;
  if (n < 1000) return String(n);
  if (n < 1_000_000) return (n / 1000).toFixed(n < 10_000 ? 2 : 1).replace(/\.0+$/, "") + "k";
  return (n / 1_000_000).toFixed(2).replace(/\.?0+$/, "") + "M";
}
function renderUsage() {
  usageEl.textContent = `${formatN(usageTotals.prompt)} / ${formatN(usageTotals.completion)} / ${formatN(usageTotals.total)}`;
}
function addUsage(u) {
  if (!u) return;
  usageTotals.prompt += Number(u.prompt_tokens || 0);
  usageTotals.completion += Number(u.completion_tokens || 0);
  usageTotals.total += Number(u.total_tokens || (Number(u.prompt_tokens || 0) + Number(u.completion_tokens || 0)));
  renderUsage();
}
renderUsage();

let messages = [{ role: "system", content: SYSTEM_PROMPT }];

const marked = window.marked;
const DOMPurify = window.DOMPurify;
if (marked?.setOptions) {
  marked.setOptions({ gfm: true, breaks: true });
}

function renderMarkdown(text) {
  try {
    const html = marked.parse(String(text || ""));
    return DOMPurify.sanitize(html, { ADD_ATTR: ["target"] });
  } catch {
    const d = document.createElement("div");
    d.textContent = String(text || "");
    return d.innerHTML;
  }
}

function addBubble(kind, label, text, { markdown = false } = {}) {
  const div = document.createElement("div");
  div.className = `msg ${kind}`;
  const l = document.createElement("div");
  l.className = "label";
  l.textContent = label;
  const c = document.createElement("div");
  c.className = "content";
  if (markdown) c.innerHTML = renderMarkdown(text);
  else c.textContent = text;
  div.appendChild(l);
  div.appendChild(c);
  log.appendChild(div);
  log.scrollTop = log.scrollHeight;
  return div;
}

// One-line summary for a tool call: "navigate prodwpp.service-now.com", "wait 3000ms", "click #submit", etc.
function summarizeToolCall(name, args = {}) {
  try {
    switch (name) {
      case "navigate": return args.url ? shortUrl(args.url) : "";
      case "new_tab": return args.url ? shortUrl(args.url) : "";
      case "switch_tab": return `tab ${args.tabId}`;
      case "close_tab": return `tab ${args.tabId}`;
      case "wait": return `${args.ms}ms`;
      case "wait_for_selector": return `${truncate(args.selector || "", 50)}${args.timeoutMs ? ` (${args.timeoutMs}ms)` : ""}`;
      case "read_page": return args.tabId ? `tab ${args.tabId}` : "";
      case "query_selector": return truncate(args.selector || "", 60);
      case "click": return truncate(args.selector || "", 60) + (args.nth ? ` [${args.nth}]` : "");
      case "fill_input": return `${truncate(args.selector || "", 40)} = ${truncate(String(args.value ?? ""), 40)}`;
      case "scroll": return args.direction || (args.y != null ? `y=${args.y}` : "");
      case "screenshot": return "";
      case "execute_javascript": return truncate((args.code || "").replace(/\s+/g, " "), 80);
      case "get_active_tab":
      case "list_tabs": return "";
      default: return truncate(JSON.stringify(args), 80);
    }
  } catch { return ""; }
}
function truncate(s, n) { s = String(s); return s.length > n ? s.slice(0, n) + "…" : s; }
function shortUrl(u) {
  try { const x = new URL(u); return x.hostname + (x.pathname === "/" ? "" : x.pathname); }
  catch { return truncate(u, 60); }
}
let actionLine = null;
function setActionLine(name, summary) {
  if (!actionLine) {
    actionLine = document.createElement("div");
    actionLine.className = "tool-line";
    log.appendChild(actionLine);
  } else if (actionLine.parentNode !== log || actionLine.nextSibling) {
    // Always keep the action line at the bottom.
    log.appendChild(actionLine);
  }
  actionLine.textContent = summary ? `⚒ ${name} · ${summary}` : `⚒ ${name}`;
  log.scrollTop = log.scrollHeight;
}
function clearActionLine() {
  if (actionLine && actionLine.parentNode) actionLine.parentNode.removeChild(actionLine);
  actionLine = null;
}

clearBtn.addEventListener("click", () => {
  messages = [{ role: "system", content: SYSTEM_PROMPT }];
  log.innerHTML = "";
  actionLine = null;
  usageTotals.prompt = 0;
  usageTotals.completion = 0;
  usageTotals.total = 0;
  renderUsage();
});

input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    send();
  }
});

sendBtn.addEventListener("click", send);

async function send() {
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  addBubble("user", "you", text);
  messages.push({ role: "user", content: text });

  sendBtn.disabled = true;
  try {
    await runAgent({
      messages,
      tools: TOOL_SCHEMAS,
      maxSteps: 40,
      onStep: (ev) => {
        if (ev.kind === "assistant") {
          addUsage(ev.raw?.usage);
          const m = ev.message;
          const visible = stripThinking(m.content || "");
          if (visible) {
            clearActionLine();
            addBubble("assistant", "assistant", visible, { markdown: true });
          }
        } else if (ev.kind === "tool_call") {
          setActionLine(ev.name, summarizeToolCall(ev.name, ev.args));
        }
      }
    });
  } catch (e) {
    clearActionLine();
    addBubble("error", "error", String(e?.message || e));
  } finally {
    clearActionLine();
    sendBtn.disabled = false;
  }
}
