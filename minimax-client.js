// MiniMax chatcompletion_v2 client with tool-call loop.
const ENDPOINT = "https://api.minimaxi.com/v1/text/chatcompletion_v2";
const DEFAULT_MODEL = "MiniMax-M2.7-highspeed";

// MiniMax-M2.7-highspeed: ~200K-token context window, output up to 131K.
// We reserve a fixed output budget (MAX_OUTPUT_TOKENS) and fill the rest with input.
// Char→token ratio conservatively assumed ~3.5 chars/token for mixed CJK+English.
const MODEL_CONTEXT_TOKENS = 196608;
const MAX_OUTPUT_TOKENS = 8192;
const CHARS_PER_TOKEN = 3.5;
// Leave ~10% safety margin.
const SUBMIT_CHAR_BUDGET = Math.floor((MODEL_CONTEXT_TOKENS - MAX_OUTPUT_TOKENS) * CHARS_PER_TOKEN * 0.9);
const SUBMIT_CHAR_BUDGET_TIGHT = Math.floor(SUBMIT_CHAR_BUDGET * 0.25);
const MAX_TOOL_RESULT_CHARS = 8000;
const MAX_ASSISTANT_CONTENT_CHARS = 6000;

export async function getApiKey() {
  const { minimaxApiKey } = await chrome.storage.local.get("minimaxApiKey");
  if (!minimaxApiKey) throw new Error("MiniMax API key not set. Open the extension Options page.");
  return minimaxApiKey;
}

// Remove <think>...</think> blocks from a string.
export function stripThinking(text) {
  if (typeof text !== "string") return text;
  return text
    .replace(/<think[\s\S]*?<\/think>/gi, "")
    .replace(/<thinking[\s\S]*?<\/thinking>/gi, "")
    .trim();
}

// Clone+sanitize an assistant message before storing to history: drop reasoning, strip <think>, cap length.
function sanitizeAssistantMessage(msg) {
  const out = { role: "assistant" };
  if (msg.content != null) {
    let c = stripThinking(String(msg.content));
    if (c.length > MAX_ASSISTANT_CONTENT_CHARS) c = c.slice(0, MAX_ASSISTANT_CONTENT_CHARS) + "…";
    out.content = c;
  } else {
    out.content = "";
  }
  if (msg.tool_calls?.length) out.tool_calls = msg.tool_calls;
  return out;
}

function truncateToolResult(str) {
  if (typeof str !== "string") str = JSON.stringify(str);
  if (str.length > MAX_TOOL_RESULT_CHARS) {
    return str.slice(0, MAX_TOOL_RESULT_CHARS) + `\n…[truncated ${str.length - MAX_TOOL_RESULT_CHARS} chars]`;
  }
  return str;
}

// Replace huge binary payloads (e.g. screenshot dataUrls) with placeholders before sending back to the model.
function compactToolResult(name, value) {
  try {
    if (value && typeof value === "object") {
      if (name === "screenshot" && value.dataUrl) {
        return JSON.stringify({ ok: true, note: "screenshot captured (binary omitted)", bytes: value.dataUrl.length });
      }
    }
    return typeof value === "string" ? value : JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function charSize(messages) {
  // JSON-stringify size is a close-enough proxy for request body size.
  try { return JSON.stringify(messages).length; } catch { return Infinity; }
}

// Build a submission copy under a character budget. Never mutates the input array.
// Strategy: always keep system (index 0 if role==='system'); drop oldest messages
// from the tail end of the history, never splitting an assistant(tool_calls) / tool pair.
function buildSubmission(messages, budget = SUBMIT_CHAR_BUDGET) {
  const hasSystem = messages[0]?.role === "system";
  const system = hasSystem ? messages[0] : null;
  const rest = hasSystem ? messages.slice(1) : messages.slice();

  // Fast path.
  const full = system ? [system, ...rest] : rest.slice();
  if (charSize(full) <= budget) return full;

  // Drop from the front of `rest` until under budget.
  let start = 0;
  while (start < rest.length) {
    // Never start on a 'tool' message — it would dangle without its assistant tool_calls.
    while (start < rest.length && rest[start].role === "tool") start++;
    const candidate = system ? [system, ...rest.slice(start)] : rest.slice(start);
    if (charSize(candidate) <= budget) return candidate;
    start++;
  }

  // Pathological: even system+nothing is too big, or system alone is too big.
  // Return just system + the latest user message if any.
  const latestUserIdx = (() => {
    for (let i = rest.length - 1; i >= 0; i--) if (rest[i].role === "user") return i;
    return -1;
  })();
  if (latestUserIdx >= 0) {
    const latestUser = rest[latestUserIdx];
    const shrunk = system ? [system, latestUser] : [latestUser];
    if (charSize(shrunk) <= budget) return shrunk;
    // Truncate the user content itself.
    const trimmedUser = { ...latestUser, content: String(latestUser.content || "").slice(0, Math.max(1000, budget - charSize(system ? [system] : []) - 200)) };
    return system ? [system, trimmedUser] : [trimmedUser];
  }
  return system ? [system] : [];
}

export async function callMiniMax({ messages, tools, model = DEFAULT_MODEL, signal, budget = SUBMIT_CHAR_BUDGET }) {
  const key = await getApiKey();
  const trimmed = buildSubmission(messages, budget);
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`
    },
    body: JSON.stringify({
      model,
      messages: trimmed,
      tools,
      tool_choice: "auto",
      max_tokens: MAX_OUTPUT_TOKENS,
      stream: false
    }),
    signal
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`MiniMax HTTP ${res.status}: ${txt}`);
  }
  const data = await res.json();
  if (data?.base_resp && data.base_resp.status_code && data.base_resp.status_code !== 0) {
    throw new Error(`MiniMax ${data.base_resp.status_code}: ${data.base_resp.status_msg}`);
  }
  return data;
}

export async function invokeToolViaBackground(name, args) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type: "ccm.tool.invoke", name, args }, (resp) => {
      if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
      if (!resp?.ok) return reject(new Error(resp?.error || "tool failed"));
      resolve(resp.result);
    });
  });
}

// Run an agentic loop: send messages, execute tool_calls, append tool results, repeat.
export async function runAgent({ messages, tools, model, onStep, maxSteps = 12 }) {
  for (let step = 0; step < maxSteps; step++) {
    let data;
    try {
      data = await callMiniMax({ messages, tools, model });
    } catch (e) {
      // On context-window error, retry once with a much tighter budget — do NOT mutate history.
      if (/context window|2013/i.test(String(e?.message))) {
        data = await callMiniMax({ messages, tools, model, budget: SUBMIT_CHAR_BUDGET_TIGHT });
      } else {
        throw e;
      }
    }

    const choice = data?.choices?.[0];
    const rawMsg = choice?.message;
    if (!rawMsg) throw new Error("No message in response: " + JSON.stringify(data));

    const sanitized = sanitizeAssistantMessage(rawMsg);
    messages.push(sanitized);
    onStep?.({ kind: "assistant", message: sanitized, raw: data });

    const toolCalls = sanitized.tool_calls || [];
    if (!toolCalls.length) {
      return { messages, final: sanitized };
    }

    for (const tc of toolCalls) {
      const name = tc.function?.name;
      let args = {};
      try { args = tc.function?.arguments ? JSON.parse(tc.function.arguments) : {}; }
      catch (e) { args = { _parse_error: String(e), raw: tc.function?.arguments }; }

      onStep?.({ kind: "tool_call", name, args, id: tc.id });

      let resultStr;
      try {
        const r = await invokeToolViaBackground(name, args);
        resultStr = compactToolResult(name, r);
      } catch (e) {
        resultStr = JSON.stringify({ error: String(e?.message || e) });
      }
      resultStr = truncateToolResult(resultStr);
      onStep?.({ kind: "tool_result", name, id: tc.id, result: resultStr });

      messages.push({
        role: "tool",
        tool_call_id: tc.id,
        name,
        content: resultStr
      });
    }
  }
  throw new Error(`Agent exceeded maxSteps=${maxSteps}`);
}
