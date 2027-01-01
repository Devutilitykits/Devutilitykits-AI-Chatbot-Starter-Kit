# Devutilitykits AI — Chatbot Starter Kit

A modern, responsive AI chat application starter with streamed answers, conversation history, provider/model switching, and a modular server-side provider setup.

## Features

- Polished responsive chat UI with light/dark theme
- Streaming responses using Server-Sent Events (SSE)
- Multiple persisted conversations (SQLite)
- Rename, search, switch, and delete conversations
- Provider/model selector and response temperature setting
- Markdown rendering, code blocks, suggested prompts, stop generation
- Provider integrations: OpenAI, Anthropic Claude, Google Gemini, and Ollama
- API keys remain server-side; never put secrets in `VITE_*` variables
- Express API and Vite React/TypeScript frontend

## Requirements

- Node.js 20+
- npm
- An API key for the hosted provider you want to use, or local Ollama

## Quick start

```bash
npm install
cp .env.example .env
```

On Windows PowerShell, copy the environment template with:

```powershell
Copy-Item .env.example .env
```

Add the API key for your selected provider to `.env`, then run:

```bash
npm run dev
```

Open **http://localhost:5173**. The Express API runs on port `3001`.

## Provider setup

| Provider | Environment variable | Example model |
|---|---|---|
| OpenAI | `OPENAI_API_KEY` | `gpt-4o-mini` |
| Anthropic | `ANTHROPIC_API_KEY` | `claude-3-5-sonnet-latest` |
| Google Gemini | `GEMINI_API_KEY` | `gemini-2.0-flash` |
| Ollama | No key by default | `llama3.2` |

For Ollama, install and start Ollama locally, pull a model (for example `ollama pull llama3.2`), and set `OLLAMA_BASE_URL` if your Ollama server is not at `http://localhost:11434`.

Provider keys are loaded only by the server from `.env`. Do not commit `.env` or expose provider secrets in frontend code.

## Production build

```bash
npm run build
npm start
```

The production server starts the API. Serve the generated `dist/` frontend using your preferred static hosting/reverse proxy and route `/api` requests to the Express server. For a simple local preview, run `npm run preview` alongside `npm start`.

## API endpoints

- `GET /api/health` — health check and supported provider IDs
- `GET /api/conversations` — list conversations
- `POST /api/conversations` — create a conversation
- `GET /api/conversations/:id/messages` — get messages
- `PATCH /api/conversations/:id` — rename a conversation
- `DELETE /api/conversations/:id` — delete a conversation and its messages
- `POST /api/chat/stream` — stream a provider response as SSE

## Adding a provider

Provider integration lives in `server/index.ts` inside `POST /api/chat/stream`. Add provider validation, key/config handling, and a streaming adapter there. The frontend provider list and model choices are in `src/App.tsx`. For a larger production app, extract each adapter into `server/providers/` and validate requests with a schema library.

## Important production hardening

This starter is a foundation, not a production SaaS security layer. Before public deployment, add user authentication and authorization, per-user conversation ownership, rate limits, request quotas, CSRF/origin protections as appropriate, input/output limits, provider timeout handling, audit logging, and a managed secret store. Configure CORS for your own domain instead of allowing all origins. SQLite is suitable for a starter or small single-instance deployment; consider PostgreSQL for larger multi-user workloads.

## License

MIT — free to use, modify, and distribute. See [LICENSE](LICENSE).

## Screenshots

Add your screenshots here, for example:

![Devutilitykits AI Chat](screenshots/Chat-Starter-Kit.png)

## License

Released under the MIT License. See `LICENSE`.

---
## DevUtilityKits

Explore more free online developer utilities and tools:

- **DevUtilityKits Website:** https://devutilitykits.com/
- **Browse Developer Tools:** https://devutilitykits.com/tools

## Contributing

Contributions and suggestions are welcome. Fork the repository, create a feature branch, make changes, and submit a pull request. Keep components reusable and responsive.

Made for developers by **DevUtilityKits** · https://devutilitykits.com/
