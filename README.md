# Yashutra

A general AI assistant that anyone can use. It's a small, dependency-free
Node.js app: a chat web page plus a tiny server that safely holds your API
key and streams answers from any OpenAI-compatible model provider.

Not affiliated with OpenAI. Yashutra is open for everyone to use online.
Copyright (c) 2026 Yash Rathore. All rights reserved — see LICENSE.

## Build your own with your AI agent

Want your coding agent (Claude Code, Codex, Cursor) to build and deploy an
AI chat website like this for you? Get the **Yashutra AI Chat Starter**
skill on Agensi: https://www.agensi.io/skills/yashutra-ai-chat-starter-build-deploy-your-ai-website

## What you get

- A clean chat UI that works on phones and desktops, with light/dark mode
- Streaming answers, suggestion prompts, and chat history kept in the
  visitor's own browser (nothing is stored on your server)
- Your API key stays on the server — visitors never see it
- Built-in abuse guardrails: per-IP rate limiting, message size/history
  limits, a fixed system prompt visitors can't override, and safe rendering
  of model output
- Works with OpenAI, OpenRouter, Groq, Together, or a local open model via
  Ollama / LM Studio — switch by changing two environment variables

## Run it locally

Requires Node.js 18 or newer. There is nothing to install.

```bash
AI_API_KEY=sk-your-key-here npm start
```

Then open <http://localhost:3000>.

### Use a local open model instead (free, no key)

With [Ollama](https://ollama.com) running and a model pulled
(`ollama pull llama3.1`):

```bash
AI_BASE_URL=http://localhost:11434/v1 AI_MODEL=llama3.1 npm start
```

## Deploy it publicly

The app reads `PORT` from the environment, so most hosts work as-is.
Set these environment variables on your host:

| Variable | Required | Example |
| --- | --- | --- |
| `AI_API_KEY` | Yes (hosted providers) | `sk-...` |
| `AI_BASE_URL` | No | `https://api.openai.com/v1` |
| `AI_MODEL` | No | `gpt-4o-mini` |
| `ASSISTANT_NAME` | No | `Yashutra` |
| `SYSTEM_PROMPT` | No | `You are a helpful assistant...` |
| `TRUST_PROXY` | Behind a proxy | `1` |

### Render (easiest)

1. Push this folder to a GitHub repo.
2. In Render, choose **New → Blueprint** and select the repo — `render.yaml`
   is already set up.
3. When prompted, paste your `AI_API_KEY`.
4. Deploy. Render gives you a public URL anyone can open.

### Railway / Fly.io / any Node host

Create a new service from this repo, set the environment variables above
(including `TRUST_PROXY=1`), and use `npm start` as the start command.

### Docker (any VPS)

```bash
docker build -t yashutra .
docker run -p 3000:3000 -e AI_API_KEY=sk-your-key-here yashutra
```

Put it behind HTTPS (your host or a reverse proxy like Caddy/nginx) before
sharing the link widely.

## Make it yours

- **Name & personality:** set `ASSISTANT_NAME` and `SYSTEM_PROMPT`.
- **Model & cost:** pick a cheaper/faster model in `AI_MODEL`, cap replies
  with `MAX_TOKENS`, and tighten `RATE_LIMIT_MAX` if traffic grows.
  Remember: every visitor's chat spends *your* API credits, so set a
  spending limit in your provider account too.
- **Look:** edit `public/styles.css` (colors are CSS variables at the top)
  and the suggestions in `public/index.html`.

## Configuration reference

See `.env.example` for every variable, including rate limits and timeouts.

## Tests

```bash
npm test
```

The tests run the server against a mock AI provider, so no API key is needed.

## Security notes

- Never commit a real `AI_API_KEY`; use your host's environment settings.
- Chat history lives in each visitor's browser (`localStorage`) and is sent
  to your server only to continue the conversation.
- The rate limiter is in-memory and per-instance — fine for a single small
  deployment. For serious traffic, put the app behind a CDN/WAF rate limit
  and consider adding accounts or a captcha.
