# Ollama Browser Agent

This project provides a local web interface that lets you hand control of Google Chrome to an Ollama-powered automation agent. The agent connects to Chrome through the DevTools protocol, executes the actions proposed by the language model, and lets you pause/resume whenever you want to take control back.

## Features

- Lightweight Node.js server with zero external dependencies.
- Works with any Ollama model that supports the chat API.
- Chrome controller built directly on top of the DevTools protocol (WebSocket) — no additional libraries required.
- Web dashboard to send instructions, monitor the action plan, pause/ resume execution, and reset the session.

## Prerequisites

1. **Ollama** running locally with your preferred model pulled (for example `ollama pull llama3`).
2. **Google Chrome** or Chromium launched with remote debugging enabled:
   ```bash
   /Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome \\
     --remote-debugging-port=9222 --user-data-dir=/tmp/ollama-agent
   ```
   > Adjust the executable path for your platform. Using a dedicated `user-data-dir` prevents Chrome from blocking the remote connection.
3. **Node.js 18+** (Node 22 is bundled in the execution environment).

## Getting started

1. Install dependencies (none beyond the standard library are required).
2. Start the server:
   ```bash
   node server.js
   ```
3. Open Google Chrome and navigate to [http://localhost:3000](http://localhost:3000).
4. Enter an instruction such as “Open example.com and read the first heading.” Press **Send instruction**.
5. Click **Resume agent** to hand control to the model. Press **Take back control** at any time to pause execution and regain manual control of the browser.

## How it works

- The server keeps a running conversation with the Ollama chat API.
- Every model response must be valid JSON describing the proposed actions. A strict system prompt enforces the format.
- Actions are executed sequentially through the Chrome DevTools Protocol using a handcrafted WebSocket client.
- The web UI keeps you informed of the automation status, pending actions, and any runtime errors.

## Safety tips

- Always monitor the automation session. The agent will keep running until it completes the action list or you press **Take back control**.
- Use a disposable Chrome profile (via `--user-data-dir`) to isolate the automation from your main browser data.
- Review the generated action plan before resuming the agent if you need extra assurance.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `Unable to discover Chrome target` error | Ensure Chrome is running with `--remote-debugging-port=9222` and that no firewall is blocking `localhost:9222`. |
| `Ollama request failed` | Make sure `ollama serve` is running locally and that the requested model has been pulled. |
| Actions stop midway | Click **Resume agent** after addressing the issue. The agent keeps the pending action queue intact while paused. |

## Project structure

```
public/           # Front-end interface (HTML, CSS, JS)
src/agent/        # Ollama client, instruction parser, agent session logic
src/automation/   # Chrome DevTools controller
server.js         # HTTP server exposing the REST API and static assets
```

Feel free to extend the action schema or plug in your own models to customize the automation workflow.
