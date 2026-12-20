'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

// Any OpenAI-compatible chat-completions endpoint works:
// OpenAI, OpenRouter, Groq, Together, a local Ollama/LM Studio server, etc.
const AI_BASE_URL = (process.env.AI_BASE_URL || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
const AI_API_KEY = (process.env.AI_API_KEY || '').trim().replace(/^["']|["']$/g, '').trim();
const AI_MODEL = (process.env.AI_MODEL || 'gpt-4o-mini').trim();
const ASSISTANT_NAME = process.env.ASSISTANT_NAME || 'Yashutra';
const SYSTEM_PROMPT =
  process.env.SYSTEM_PROMPT ||
  [
    `You are ${ASSISTANT_NAME}, a helpful general-purpose AI assistant open to everyone.`,
    'Be clear, friendly, and practical. Answer directly first, then add useful detail.',
    'If you are unsure, say so instead of inventing facts.',
    'Use markdown sparingly: short headings, lists, and code blocks when they help.',
  ].join(' ');

const MAX_MESSAGES = Number(process.env.MAX_MESSAGES || 30);
const MAX_MESSAGE_CHARS = Number(process.env.MAX_MESSAGE_CHARS || 8000);
const MAX_TOKENS = Number(process.env.MAX_TOKENS || 1200);
const TEMPERATURE = Number(process.env.TEMPERATURE || 0.7);
const RATE_LIMIT_MAX = Number(process.env.RATE_LIMIT_MAX || 30);
const RATE_LIMIT_WINDOW_MS = Number(process.env.RATE_LIMIT_WINDOW_MS || 10 * 60 * 1000);
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const UPSTREAM_TIMEOUT_MS = Number(process.env.UPSTREAM_TIMEOUT_MS || 60000);

const ICONS = require('./icons');
const PUBLIC_DIR = path.join(__dirname, 'public');
const STATIC_FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/admin': ['admin.html', 'text/html; charset=utf-8'],
  '/admin.html': ['admin.html', 'text/html; charset=utf-8'],
  '/admin.js': ['admin.js', 'text/javascript; charset=utf-8'],
  '/robots.txt': ['robots.txt', 'text/plain; charset=utf-8'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
  '/sw.js': ['sw.js', 'text/javascript; charset=utf-8'],
  '/icon.svg': ['icon.svg', 'image/svg+xml'],
  '/icon-192.png': ['icon-192.png', 'image/png'],
  '/icon-512.png': ['icon-512.png', 'image/png'],
  '/icon-maskable-512.png': ['icon-maskable-512.png', 'image/png'],
  '/sitemap.xml': ['sitemap.xml', 'application/xml; charset=utf-8'],
  '/f707b6f8ef844ba4adf5874826de6a87.txt': ['f707b6f8ef844ba4adf5874826de6a87.txt', 'text/plain; charset=utf-8'],
};

const rateLimitBuckets = new Map();

// Model allowlists (verified Dec 2026). Gemini runs on the server key;
// OpenAI/Claude run only with the visitor's own key, proxied to fixed
// provider URLs (SSRF-safe), never logged or stored server-side.
const MODELS = {
  gemini: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.1-flash-lite'],
  openai: ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna'],
  anthropic: ['claude-fable-5-2', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
};
const PROVIDER_URLS = {
  openai: 'https://api.openai.com/v1/chat/completions',
  anthropic: 'https://api.anthropic.com/v1/messages',
};


function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'",
  );
}

function clientIp(req) {
  if (TRUST_PROXY) {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
      return forwarded.split(',')[0].trim();
    }
  }
  return req.socket.remoteAddress || 'unknown';
}

function isRateLimited(req) {
  const now = Date.now();
  const ip = clientIp(req);
  const bucket = (rateLimitBuckets.get(ip) || []).filter(
    (timestamp) => now - timestamp < RATE_LIMIT_WINDOW_MS,
  );
  bucket.push(now);
  rateLimitBuckets.set(ip, bucket);

  // Occasional cleanup so the map cannot grow forever on a public deployment.
  if (rateLimitBuckets.size > 10000) {
    for (const [key, timestamps] of rateLimitBuckets) {
      if (!timestamps.some((timestamp) => now - timestamp < RATE_LIMIT_WINDOW_MS)) {
        rateLimitBuckets.delete(key);
      }
    }
  }
  return bucket.length > RATE_LIMIT_MAX;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 256 * 1024) {
        reject(Object.assign(new Error('Request body is too large.'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(Object.assign(new Error('Request body must be valid JSON.'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function validateMessages(input) {
  if (!Array.isArray(input) || input.length === 0) {
    throw Object.assign(new Error('Send at least one message.'), { status: 400 });
  }
  if (input.length > MAX_MESSAGES) {
    throw Object.assign(new Error(`Send at most ${MAX_MESSAGES} messages at a time.`), {
      status: 400,
    });
  }
  return input.map((message) => {
    if (!message || !['user', 'assistant'].includes(message.role)) {
      throw Object.assign(new Error('Each message role must be "user" or "assistant".'), {
        status: 400,
      });
    }
    if (typeof message.content !== 'string' || !message.content.trim()) {
      throw Object.assign(new Error('Each message needs text content.'), { status: 400 });
    }
    if (message.content.length > MAX_MESSAGE_CHARS) {
      throw Object.assign(
        new Error(`Each message must be at most ${MAX_MESSAGE_CHARS} characters.`),
        { status: 400 },
      );
    }
    return { role: message.role, content: message.content };
  });
}

async function handleChat(req, res) {
  if (isRateLimited(req)) {
    return sendJson(res, 429, {
      error: 'Too many requests. Please wait a few minutes and try again.',
    });
  }

  let messages, provider = 'gemini', model = AI_MODEL, userKey = '';
  try {
    const body = await readJsonBody(req);
    messages = validateMessages(body.messages);
    provider = body.provider || 'gemini';
    if (!MODELS[provider]) throw Object.assign(new Error('Unknown provider.'), { status: 400 });
    model = body.model || (provider === 'gemini' ? AI_MODEL : MODELS[provider][0]);
    if (!MODELS[provider].includes(model)) {
      // Allow the configured default even if not in the picker list.
      if (!(provider === 'gemini' && model === AI_MODEL)) {
        throw Object.assign(new Error('That model is not available in Yashutra.'), { status: 400 });
      }
    }
    if (provider !== 'gemini') {
      userKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
      if (!userKey || userKey.length > 512) {
        throw Object.assign(new Error('This model needs your own API key. Add it in ⚙️ API keys.'), { status: 400 });
      }
    }
  } catch (error) {
    return sendJson(res, error.status || 400, { error: error.message });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  let upstream;
  try {
    const upstreamUrl = provider === 'gemini' ? `${AI_BASE_URL}/chat/completions` : PROVIDER_URLS[provider];
    const upstreamHeaders = { 'Content-Type': 'application/json' };
    let upstreamBody;
    if (provider === 'anthropic') {
      upstreamHeaders['x-api-key'] = userKey;
      upstreamHeaders['anthropic-version'] = '2023-06-01';
      upstreamBody = { model, system: SYSTEM_PROMPT, messages, max_tokens: MAX_TOKENS, stream: true };
    } else if (provider === 'openai') {
      upstreamHeaders.Authorization = `Bearer ${userKey}`;
      upstreamBody = { model, messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...messages], max_completion_tokens: MAX_TOKENS, stream: true };
    } else {
      if (AI_API_KEY) upstreamHeaders.Authorization = `Bearer ${AI_API_KEY}`;
      upstreamBody = { model, messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...messages], temperature: TEMPERATURE, max_tokens: MAX_TOKENS, stream: true };
    }
    upstream = await fetch(upstreamUrl, {
      method: 'POST',
      signal: controller.signal,
      headers: upstreamHeaders,
      body: JSON.stringify(upstreamBody),
    });
  } catch (error) {
    clearTimeout(timeout);
    console.error(
      'AI provider fetch failed:',
      error && error.name,
      error && error.message,
      error && error.cause && error.cause.name,
      error && error.cause && error.cause.code,
      error && error.cause && error.cause.message,
    );
    const timedOut = error && error.name === 'AbortError';
    return sendJson(res, 502, {
      error: timedOut
        ? 'The AI provider took too long to respond. Please try again.'
        : 'Could not reach the AI provider. Check AI_BASE_URL and try again.',
    });
  }

  if (!upstream.ok || !upstream.body) {
    clearTimeout(timeout);
    let detail = '';
    try {
      const text = await upstream.text();
      try {
        const parsed = JSON.parse(text);
        detail = parsed?.error?.message || parsed?.message || '';
      } catch {
        detail = '';
      }
    } catch {
      detail = '';
    }
    // Do not echo provider internals (or anything that might contain a key) to visitors.
    console.error(`AI provider error (${provider}, ${upstream.status})${provider === 'gemini' ? `: ${detail || 'no detail'}` : ''}`);
    return sendJson(res, 502, {
      error:
        upstream.status === 401 || upstream.status === 403
          ? (provider === 'gemini'
            ? 'The AI provider rejected the server credentials. The site owner should check AI_API_KEY.'
            : 'Your API key was rejected. Check the key in ⚙️ API keys.')
          : 'The AI provider returned an error. Please try again in a moment.',
    });
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  const sendEvent = (data) => res.write(`data: ${JSON.stringify(data)}\n\n`);
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    for await (const chunk of upstream.body) {
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const data = trimmed.slice(5).trim();
        if (data === '[DONE]') continue;
        try {
          const parsed = JSON.parse(data);
          const delta = provider === 'anthropic'
            ? (parsed?.type === 'content_block_delta' ? parsed?.delta?.text || '' : '')
            : parsed?.choices?.[0]?.delta?.content || parsed?.choices?.[0]?.message?.content || '';
          if (delta) sendEvent({ delta });
        } catch {
          // Ignore keep-alive / non-JSON lines from compatible providers.
        }
      }
    }
    sendEvent({ done: true });
  } catch (error) {
    console.error('Streaming error:', error);
    sendEvent({ error: 'The response was interrupted. Please try again.' });
  } finally {
    clearTimeout(timeout);
    res.end();
  }
}

const server = http.createServer(async (req, res) => {
  setSecurityHeaders(res);
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  try {
    if (req.method === 'GET' && url.pathname === '/healthz') {
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'GET' && url.pathname === '/api/config') {
      return sendJson(res, 200, {
        assistantName: ASSISTANT_NAME,
        model: AI_MODEL,
        providerConfigured: Boolean(AI_API_KEY) || !AI_BASE_URL.includes('api.openai.com'),
        models: MODELS,
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/chat') {
      return await handleChat(req, res);
    }

    if (req.method === 'GET' && url.pathname.startsWith('/icon-') && ICONS[url.pathname.slice(1)]) {
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
      return res.end(Buffer.from(ICONS[url.pathname.slice(1)], 'base64'));
    }

    if (req.method === 'GET' && STATIC_FILES[url.pathname]) {
      const [filename, contentType] = STATIC_FILES[url.pathname];
      const file = await fs.promises.readFile(path.join(PUBLIC_DIR, filename));
      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': filename === 'index.html' ? 'no-cache' : 'public, max-age=3600',
      });
      return res.end(file);
    }

    return sendJson(res, 404, { error: 'Not found.' });
  } catch (error) {
    console.error(error);
    if (!res.headersSent) return sendJson(res, 500, { error: 'Something went wrong.' });
    return res.end();
  }
});

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log(`${ASSISTANT_NAME} listening on http://${HOST}:${PORT}`);
    console.log(`Provider: ${AI_BASE_URL} · Model: ${AI_MODEL}`);
    if (!AI_API_KEY && AI_BASE_URL.includes('api.openai.com')) {
      console.warn('Warning: AI_API_KEY is not set, so chat requests will fail until you set it.');
    }
  });
}

module.exports = { server, validateMessages };
