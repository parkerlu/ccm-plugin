// Tool schemas (MiniMax / OpenAI-compatible function calling) + executors.

export const TOOL_SCHEMAS = [
  {
    type: "function",
    function: {
      name: "get_active_tab",
      description: "Return the currently active tab's id, url, title.",
      parameters: { type: "object", properties: {} }
    }
  },
  {
    type: "function",
    function: {
      name: "list_tabs",
      description: "List all open tabs in the current window.",
      parameters: { type: "object", properties: {} }
    }
  },
  {
    type: "function",
    function: {
      name: "new_tab",
      description: "Open a new tab with the given URL.",
      parameters: {
        type: "object",
        properties: { url: { type: "string" } },
        required: ["url"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "switch_tab",
      description: "Activate a tab by tabId.",
      parameters: {
        type: "object",
        properties: { tabId: { type: "number" } },
        required: ["tabId"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "close_tab",
      description: "Close a tab by tabId.",
      parameters: {
        type: "object",
        properties: { tabId: { type: "number" } },
        required: ["tabId"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "navigate",
      description: "Navigate the active tab (or specified tabId) to a URL.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string" },
          tabId: { type: "number" }
        },
        required: ["url"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "read_page",
      description: "Return the visible text and a simplified DOM outline of the active tab.",
      parameters: {
        type: "object",
        properties: {
          tabId: { type: "number" },
          maxChars: { type: "number", description: "Max characters of text to return (default 8000)." }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "query_selector",
      description: "Run document.querySelectorAll and return up to N matched elements with tag/text/attrs.",
      parameters: {
        type: "object",
        properties: {
          selector: { type: "string" },
          limit: { type: "number" },
          tabId: { type: "number" }
        },
        required: ["selector"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "click",
      description: "Click an element by CSS selector.",
      parameters: {
        type: "object",
        properties: {
          selector: { type: "string" },
          nth: { type: "number", description: "0-based index when multiple match." },
          tabId: { type: "number" }
        },
        required: ["selector"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "fill_input",
      description: "Set the value of an <input>/<textarea>/contenteditable matched by selector and dispatch input/change events.",
      parameters: {
        type: "object",
        properties: {
          selector: { type: "string" },
          value: { type: "string" },
          nth: { type: "number" },
          submit: { type: "boolean", description: "If true, dispatch Enter keydown after filling." },
          tabId: { type: "number" }
        },
        required: ["selector", "value"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "scroll",
      description: "Scroll the page. direction: up|down|top|bottom or absolute y pixels.",
      parameters: {
        type: "object",
        properties: {
          direction: { type: "string", enum: ["up", "down", "top", "bottom"] },
          y: { type: "number" },
          tabId: { type: "number" }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "screenshot",
      description: "Capture a PNG screenshot of the visible viewport. Returns a data URL.",
      parameters: {
        type: "object",
        properties: { tabId: { type: "number" } }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "execute_javascript",
      description: "Execute arbitrary JavaScript in the active tab's MAIN world. The code is wrapped in an async IIFE; the value of the last expression OR an explicit `return` is returned (must be JSON-serializable).",
      parameters: {
        type: "object",
        properties: {
          code: { type: "string", description: "JavaScript source. e.g. 'return document.title'" },
          tabId: { type: "number" },
          world: { type: "string", enum: ["MAIN", "ISOLATED"], description: "Default MAIN." }
        },
        required: ["code"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "wait_for_selector",
      description: "Poll the page until a CSS selector matches (or becomes visible), or timeout. Strongly preferred over wait() for SPAs.",
      parameters: {
        type: "object",
        properties: {
          selector: { type: "string" },
          timeoutMs: { type: "number", description: "Max wait in ms (default 10000, max 30000)." },
          visible: { type: "boolean", description: "If true, also require non-zero size and not display:none. Default true." },
          tabId: { type: "number" }
        },
        required: ["selector"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "wait",
      description: "Sleep for ms milliseconds (max 15000).",
      parameters: {
        type: "object",
        properties: { ms: { type: "number" } },
        required: ["ms"]
      }
    }
  }
];

async function getTargetTabId(tabId) {
  if (typeof tabId === "number") return tabId;
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab) throw new Error("No active tab");
  return tab.id;
}

async function runInPage(tabId, func, args = [], world = "MAIN") {
  const [{ result } = {}] = await chrome.scripting.executeScript({
    target: { tabId },
    world,
    func,
    args
  });
  return result;
}

export async function executeTool(name, args) {
  switch (name) {
    case "get_active_tab": {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      if (!tab) throw new Error("No active tab");
      return { id: tab.id, url: tab.url, title: tab.title };
    }
    case "list_tabs": {
      const tabs = await chrome.tabs.query({ currentWindow: true });
      return tabs.map((t) => ({ id: t.id, url: t.url, title: t.title, active: t.active }));
    }
    case "new_tab": {
      const tab = await chrome.tabs.create({ url: args.url });
      return { id: tab.id, url: tab.url };
    }
    case "switch_tab": {
      await chrome.tabs.update(args.tabId, { active: true });
      return { ok: true };
    }
    case "close_tab": {
      await chrome.tabs.remove(args.tabId);
      return { ok: true };
    }
    case "navigate": {
      const id = await getTargetTabId(args.tabId);
      await chrome.tabs.update(id, { url: args.url });
      return { ok: true, tabId: id };
    }
    case "read_page": {
      const id = await getTargetTabId(args.tabId);
      const maxChars = args.maxChars || 8000;
      return await runInPage(id, (maxChars) => {
        const text = (document.body?.innerText || "").slice(0, maxChars);
        const outline = [];
        const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_ELEMENT);
        let n = 0;
        while (walker.nextNode() && n < 200) {
          const el = walker.currentNode;
          if (["a", "button", "input", "textarea", "select", "h1", "h2", "h3"].includes(el.tagName.toLowerCase())) {
            outline.push({
              tag: el.tagName.toLowerCase(),
              id: el.id || undefined,
              name: el.getAttribute?.("name") || undefined,
              type: el.getAttribute?.("type") || undefined,
              text: (el.innerText || el.value || "").slice(0, 120),
              href: el.getAttribute?.("href") || undefined
            });
            n++;
          }
        }
        return { url: location.href, title: document.title, text, outline };
      }, [maxChars]);
    }
    case "query_selector": {
      const id = await getTargetTabId(args.tabId);
      const limit = args.limit || 20;
      return await runInPage(id, (selector, limit) => {
        const out = [];
        const nodes = document.querySelectorAll(selector);
        for (let i = 0; i < Math.min(nodes.length, limit); i++) {
          const el = nodes[i];
          const attrs = {};
          for (const a of el.attributes || []) attrs[a.name] = a.value;
          out.push({
            index: i,
            tag: el.tagName.toLowerCase(),
            text: (el.innerText || el.value || "").slice(0, 200),
            attrs
          });
        }
        return { count: nodes.length, items: out };
      }, [args.selector, limit]);
    }
    case "click": {
      const id = await getTargetTabId(args.tabId);
      return await runInPage(id, (selector, nth) => {
        const nodes = document.querySelectorAll(selector);
        const el = nodes[nth || 0];
        if (!el) throw new Error(`No element for selector "${selector}" at nth=${nth || 0}`);
        el.scrollIntoView({ block: "center" });
        el.click();
        return { ok: true, matched: nodes.length };
      }, [args.selector, args.nth]);
    }
    case "fill_input": {
      const id = await getTargetTabId(args.tabId);
      return await runInPage(id, (selector, value, nth, submit) => {
        const nodes = document.querySelectorAll(selector);
        const el = nodes[nth || 0];
        if (!el) throw new Error(`No element for selector "${selector}"`);
        el.focus();
        if (el.isContentEditable) {
          el.innerText = value;
        } else {
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set
            || Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
          if (setter) setter.call(el, value); else el.value = value;
        }
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
        if (submit) {
          el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true }));
        }
        return { ok: true };
      }, [args.selector, args.value, args.nth, !!args.submit]);
    }
    case "scroll": {
      const id = await getTargetTabId(args.tabId);
      return await runInPage(id, (direction, y) => {
        if (typeof y === "number") { window.scrollTo({ top: y, behavior: "instant" }); return { y: window.scrollY }; }
        const h = window.innerHeight;
        if (direction === "up") window.scrollBy({ top: -h * 0.8 });
        else if (direction === "down") window.scrollBy({ top: h * 0.8 });
        else if (direction === "top") window.scrollTo({ top: 0 });
        else if (direction === "bottom") window.scrollTo({ top: document.body.scrollHeight });
        return { y: window.scrollY };
      }, [args.direction, args.y]);
    }
    case "screenshot": {
      const id = await getTargetTabId(args.tabId);
      const tab = await chrome.tabs.get(id);
      const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
      return { dataUrl };
    }
    case "execute_javascript": {
      const id = await getTargetTabId(args.tabId);
      const world = args.world || "MAIN";
      return await runInPage(id, async (code) => {
        try {
          const fn = new Function(`return (async () => { ${code} })()`);
          const v = await fn();
          try { JSON.stringify(v); return { ok: true, value: v }; }
          catch { return { ok: true, value: String(v) }; }
        } catch (e) {
          return { ok: false, error: String(e?.message || e) };
        }
      }, [args.code], world);
    }
    case "wait_for_selector": {
      const id = await getTargetTabId(args.tabId);
      const timeoutMs = Math.min(30000, Math.max(100, Number(args.timeoutMs) || 10000));
      const requireVisible = args.visible !== false;
      return await runInPage(id, async (selector, timeoutMs, requireVisible) => {
        const deadline = Date.now() + timeoutMs;
        const isVisible = (el) => {
          if (!el) return false;
          const r = el.getBoundingClientRect();
          if (r.width === 0 && r.height === 0) return false;
          const s = getComputedStyle(el);
          return s.display !== "none" && s.visibility !== "hidden" && s.opacity !== "0";
        };
        while (Date.now() < deadline) {
          const el = document.querySelector(selector);
          if (el && (!requireVisible || isVisible(el))) {
            const r = el.getBoundingClientRect();
            return {
              ok: true,
              waitedMs: timeoutMs - (deadline - Date.now()),
              rect: { x: r.x, y: r.y, w: r.width, h: r.height },
              text: (el.innerText || el.value || "").slice(0, 200)
            };
          }
          await new Promise((r) => setTimeout(r, 150));
        }
        return { ok: false, error: "timeout", selector, timeoutMs };
      }, [args.selector, timeoutMs, requireVisible]);
    }
    case "wait": {
      const ms = Math.min(15000, Math.max(0, Number(args.ms) || 0));
      await new Promise((r) => setTimeout(r, ms));
      return { ok: true, ms };
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}
