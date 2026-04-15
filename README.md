# CCM — MiniMax Browser Agent (Chrome Extension)

A Claude-for-Chrome style browser agent powered by **MiniMax-M2.7-highspeed** via [minimaxi.com](https://www.minimaxi.com) function calling.

## Features

- Side panel chat UI on any page.
- Function-calling agent loop with tools:
  - `get_active_tab`, `list_tabs`, `new_tab`, `switch_tab`, `close_tab`, `navigate`
  - `read_page`, `query_selector`
  - `click`, `fill_input`, `scroll`, `screenshot`
  - **`execute_javascript`** — run arbitrary JS in the active tab (MAIN or ISOLATED world)
  - `wait`

## Install (unpacked)

1. Add icons at `icons/icon16.png`, `icons/icon48.png`, `icons/icon128.png` (any PNG works; the extension loads without them but Chrome will warn).
2. Visit `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, select this folder.
3. Click the extension's toolbar icon → side panel opens.
4. Open **Options** (link in side panel header), paste your MiniMax API key, Save.
5. Type a task in the side panel, e.g. *"Read this page and summarize the headings"* or *"Run JS to list all link hrefs"*.

## API

- Endpoint: `POST https://api.minimaxi.com/v1/text/chatcompletion_v2`
- Model: `MiniMax-M2.7-highspeed`
- Auth: `Authorization: Bearer <key>`
- Format: OpenAI-compatible `messages` + `tools` + `tool_choice: auto`.

## Files

```
manifest.json        MV3 manifest
background.js        service worker; tool dispatcher
tools.js             tool schemas + executors (chrome.scripting based)
minimax-client.js    HTTP client + agent loop
sidepanel.html/js/css   chat UI
options.html/js      API key + model config
```

## Security note

`execute_javascript` runs arbitrary code in the page. Only use the agent on tabs you trust, and review the tool-call bubbles in the side panel before complex actions.
