'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

// Any OpenAI-compatible chat-completions endpoint works:
// OpenAI, OpenRouter, Groq, Together, a local Ollama/LM Studio server, etc.
const AI_BASE_URL = (process.env.AI_BASE_URL || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
const AI_API_KEY = (process.env.AI_API_KEY || '').trim().replace(/^["']|["']$/g, '').trim();
const AI_MODEL = (process.env.AI_MODEL || 'gpt-4o-mini').trim();
const FREEAI_API_KEY = (process.env.FREEAI_API_KEY || '').trim();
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

// Email OTP login via Brevo (preferred, sends to everyone with a verified
// sender) with Resend as fallback. The owner sets BREVO_API_KEY and/or
// RESEND_API_KEY in the hosting panel; without either the OTP endpoints
// return a clear 503 and password login keeps working. Codes are stored
// only as salted hashes, never logged.
// NOTE: storage is in-memory, so on serverless (Vercel) a code lives only in
// the warm function instance that created it — if verify lands on a cold
// instance the user may need to request a fresh code. A shared store
// (e.g. Upstash Redis) would remove that limit.
const RESEND_API_KEY = (process.env.RESEND_API_KEY || '').trim();
const BREVO_API_KEY = (process.env.BREVO_API_KEY || '').trim();
const OTP_FROM = (process.env.OTP_FROM || 'Yashutra <onboarding@resend.dev>').trim();
const OTP_FROM_EMAIL = (process.env.OTP_FROM_EMAIL || 'ajayrathorekg@gmail.com').trim();
const OTP_CONFIGURED = Boolean(BREVO_API_KEY || RESEND_API_KEY);
// Google login (optional): owner creates an OAuth Web client ID in Google
// Cloud Console and sets GOOGLE_CLIENT_ID in the hosting panel. The ID is
// public by design; ID tokens are verified server-side against Google.
const GOOGLE_CLIENT_ID = (process.env.GOOGLE_CLIENT_ID || '').trim();
// Free image creation via Pollinations (no API key). Server proxy keeps the
// site CSP same-origin and lets us validate prompt/style/seed.
const IMAGE_STYLES = {
  photo: 'ultra realistic photograph, natural lighting, sharp detail, 8k',
  '2d': '2D cartoon illustration, flat colors, clean outlines, cute animation style',
  '3d': '3D render, Pixar style, soft studio lighting, detailed, cute',
  anime: 'anime style illustration, vibrant colors, detailed, studio quality',
};
function buildImageUrl(prompt, style, seed) {
  const suffix = IMAGE_STYLES[style] || IMAGE_STYLES.photo;
  const full = `${prompt}, ${suffix}`;
  // 768px + explicit model generates much faster than 1024 on the free
  // tier; referrer identifies the app to Pollinations.
  return `https://image.pollinations.ai/prompt/${encodeURIComponent(full)}?width=768&height=768&nologo=true&model=flux&referrer=yashutra&seed=${seed}`;
}
async function fetchImageBuffer(target, timeoutMs) {
  const upstream = await fetch(target, {
    headers: { Accept: 'image/*', 'User-Agent': 'Yashutra/1.0 (+https://yashutra.vercel.app)' },
    signal: AbortSignal.timeout(timeoutMs),
    redirect: 'follow',
  }).catch(() => null);
  if (!upstream || !upstream.ok) return null;
  const type = (upstream.headers.get('content-type') || '').split(';')[0];
  if (!type.startsWith('image/')) return null;
  const body = Buffer.from(await upstream.arrayBuffer().catch(() => new ArrayBuffer(0)));
  // Reject tiny placeholder/error images Pollinations serves while busy.
  return body.length > 5000 ? { buffer: body, type } : null;
}
// Last-resort real-photo fallback: Wikimedia Commons keyword search
// (free, no key). Used only when AI generation is rate-limited, so the
// user still gets a relevant picture instead of an error.
async function wikimediaFallback(prompt) {
  const keywords = prompt.replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/)
    .filter((w) => w.length > 2 && !/^(the|and|with|playing|cute|beautiful|picture|photo|image)$/i.test(w))
    .slice(0, 4).join(' ') || prompt;
  const api = 'https://commons.wikimedia.org/w/api.php?action=query&generator=search'
    + `&gsrsearch=${encodeURIComponent(keywords + ' filetype:bitmap')}&gsrnamespace=6&gsrlimit=8`
    + '&prop=imageinfo&iiprop=url|mime&iiurlwidth=1024&format=json';
  const data = await fetch(api, {
    headers: { 'User-Agent': 'Yashutra/1.0 (+https://yashutra.vercel.app)' },
    signal: AbortSignal.timeout(12000),
  }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const pages = Object.values(data?.query?.pages || {})
    .sort((a, b) => (a.index || 99) - (b.index || 99));
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    if (!info?.thumburl || !/^image\/(jpeg|png|webp)$/.test(info.mime || '')) continue;
    const got = await fetchImageBuffer(info.thumburl, 15000);
    if (got) return got;
    // Server egress may be blocked even when search worked; let the
    // browser fetch the thumbnail directly from Wikimedia.
    return { redirectUrl: info.thumburl };
  }
  return null;
}
async function handleImage(req, res, url) {
  const prompt = (url.searchParams.get('prompt') || '').trim().slice(0, 300);
  const style = IMAGE_STYLES[url.searchParams.get('style')] ? url.searchParams.get('style') : 'photo';
  let seed = Number.parseInt(url.searchParams.get('seed') || '', 10);
  if (!Number.isFinite(seed) || seed < 0 || seed > 999999999) seed = Math.floor(Math.random() * 1000000000);
  if (!prompt) return sendJson(res, 400, { error: 'Please describe the picture first.' });
  if (isRateLimited(req)) return sendJson(res, 429, { error: 'Too many pictures. Please wait a little and try again.' });
  const directUrl = buildImageUrl(prompt, style, seed);
  try {
    // Pollinations free tier allows ~1 image/45s PER NETWORK. Serverless
    // egress IPs are shared, so the proxy often hits 402 FREE_LIMIT even
    // though the same URL works from the user's own browser. Strategy:
    // 1) one proxy attempt, 2) Wikimedia photo fallback, 3) redirect the
    // browser to Pollinations directly (user's own network limit).
    // Rapid retries only deepen the limit, so do not loop here.
    const forceFallback = url.searchParams.get('fallback') === 'photo';
    let got = forceFallback ? null : await fetchImageBuffer(directUrl, 30000);
    let source = 'pollinations';
    if (!got && forceFallback) { got = await wikimediaFallback(prompt); source = 'wikimedia-fallback'; }
    if (got?.redirectUrl) {
      res.writeHead(302, { Location: got.redirectUrl, 'Cache-Control': 'no-store' });
      return res.end();
    }
    if (!got) {
      res.writeHead(302, { Location: directUrl, 'Cache-Control': 'no-store' });
      return res.end();
    }
    res.writeHead(200, {
      'Content-Type': got.type,
      'Content-Length': got.buffer.length,
      'Cache-Control': 'public, max-age=86400',
      'Content-Disposition': 'inline; filename="yashutra-image.jpg"',
      'X-Yashutra-Image-Source': source,
    });
    return res.end(got.buffer);
  } catch {
    res.writeHead(302, { Location: directUrl, 'Cache-Control': 'no-store' });
    return res.end();
  }
}
const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_SENDS_PER_HOUR = 5;

const ICONS = require('./icons');
const EXPLORER_WEBP_B64 = require('./explorer');
const PUBLIC_DIR = path.join(__dirname, 'public');
const STATIC_FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/admin': ['admin.html', 'text/html; charset=utf-8'],
  '/admin.html': ['admin.html', 'text/html; charset=utf-8'],
  '/privacy': ['privacy.html', 'text/html; charset=utf-8'],
  '/privacy.html': ['privacy.html', 'text/html; charset=utf-8'],
  '/admin.js': ['admin.js', 'text/javascript; charset=utf-8'],
  '/robots.txt': ['robots.txt', 'text/plain; charset=utf-8'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
  '/sw.js': ['sw.js', 'text/javascript; charset=utf-8'],
  '/icon.svg': ['icon.svg', 'image/svg+xml'],
  '/explorer-girl.webp': ['explorer-girl.webp', 'image/webp'],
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
  freeai: ['auto/coding:free'],
};
const PROVIDER_URLS = {
  openai: 'https://api.openai.com/v1/chat/completions',
  anthropic: 'https://api.anthropic.com/v1/messages',
  freeai: 'https://www.freeai.com/api/v1/chat/completions',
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
    "default-src 'self'; script-src 'self' https://accounts.google.com; style-src 'self' https://accounts.google.com; img-src 'self' data: blob: https://*.googleusercontent.com https://image.pollinations.ai https://upload.wikimedia.org https://thumb.wikimedia.org https://picsum.photos https://fastly.picsum.photos; connect-src 'self' https://accounts.google.com; frame-src https://accounts.google.com; base-uri 'none'; form-action 'self'",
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

// --- Email OTP ---
const otpStore = new Map(); // email -> { salt, hash, expiresAt, attempts }
const otpSendLog = new Map(); // email -> [timestamps]
const otpIpBuckets = new Map(); // ip -> [timestamps]

function normalizeEmail(input) {
  if (typeof input !== 'string') return '';
  const email = input.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
}

function hashOtp(salt, email, code) {
  return crypto.createHash('sha256').update(`${salt}:${email}:${code}`).digest('hex');
}

function createOtpRecord(email, code, now = Date.now()) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { salt, hash: hashOtp(salt, email, code), expiresAt: now + OTP_TTL_MS, attempts: 0 };
}

// Returns { ok: true } or { ok: false, reason }. Mutates attempts.
function verifyOtpRecord(record, email, code, now = Date.now()) {
  if (!record) return { ok: false, reason: 'no-code' };
  if (now > record.expiresAt) return { ok: false, reason: 'expired' };
  if (record.attempts >= OTP_MAX_ATTEMPTS) return { ok: false, reason: 'too-many-attempts' };
  record.attempts += 1;
  const candidate = Buffer.from(hashOtp(record.salt, email, code), 'hex');
  const expected = Buffer.from(record.hash, 'hex');
  const match = candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
  if (!match) {
    return { ok: false, reason: record.attempts >= OTP_MAX_ATTEMPTS ? 'too-many-attempts' : 'wrong-code' };
  }
  return { ok: true };
}

function otpIpLimited(req, max) {
  const now = Date.now();
  const ip = clientIp(req);
  const bucket = (otpIpBuckets.get(ip) || []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  bucket.push(now);
  otpIpBuckets.set(ip, bucket);
  return bucket.length > max;
}

async function handleOtpSend(req, res) {
  if (otpIpLimited(req, 10)) {
    return sendJson(res, 429, { error: 'Too many code requests. Please wait a few minutes.' });
  }
  let email = '';
  try {
    email = normalizeEmail((await readJsonBody(req)).email);
  } catch (error) {
    return sendJson(res, error.status || 400, { error: error.message });
  }
  if (!email) return sendJson(res, 400, { error: 'Please enter a valid email.' });
  if (!OTP_CONFIGURED) {
    return sendJson(res, 503, {
      error: 'OTP email not configured yet. Please use password login for now.',
      otpConfigured: false,
    });
  }

  const now = Date.now();
  const sends = (otpSendLog.get(email) || []).filter((t) => now - t < 60 * 60 * 1000);
  if (sends.length && now - sends[sends.length - 1] < OTP_RESEND_COOLDOWN_MS) {
    return sendJson(res, 429, { error: 'Please wait 1 minute before asking for a new code.' });
  }
  if (sends.length >= OTP_MAX_SENDS_PER_HOUR) {
    return sendJson(res, 429, { error: 'Too many codes for this email. Try again in an hour.' });
  }

  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  otpStore.set(email, createOtpRecord(email, code, now));
  sends.push(now);
  otpSendLog.set(email, sends);
  if (otpStore.size > 10000) {
    for (const [key, record] of otpStore) if (now > record.expiresAt) otpStore.delete(key);
  }

  const subject = `${code} is your Yashutra login code`;
  const text = `Your Yashutra login code is ${code}. It works for 10 minutes. If you did not ask for this code, ignore this email.`;
  const html = `<p>Your Yashutra login code is:</p><p style="font-size:32px;font-weight:800;letter-spacing:6px">${code}</p><p>It works for 10 minutes. If you did not ask for this code, ignore this email.</p>`;
  let upstream;
  try {
    if (BREVO_API_KEY) {
      const brevoBase = (process.env.BREVO_BASE_URL || 'https://api.brevo.com').replace(/\/+$/, '');
      upstream = await fetch(`${brevoBase}/v3/smtp/email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', accept: 'application/json', 'api-key': BREVO_API_KEY },
        body: JSON.stringify({
          sender: { name: 'Yashutra', email: OTP_FROM_EMAIL },
          to: [{ email }],
          subject,
          textContent: text,
          htmlContent: html,
        }),
      });
    } else {
      const resendBase = (process.env.RESEND_BASE_URL || 'https://api.resend.com').replace(/\/+$/, '');
      upstream = await fetch(`${resendBase}/emails`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESEND_API_KEY}` },
        body: JSON.stringify({ from: OTP_FROM, to: [email], subject, text, html }),
      });
    }
  } catch (error) {
    otpStore.delete(email);
    console.error('OTP email fetch failed:', error && error.name);
    return sendJson(res, 502, { error: 'Could not send the code email. Please try again.' });
  }
  if (!upstream.ok) {
    otpStore.delete(email);
    // Status only — never log the code, key, or recipient.
    console.error(`OTP email provider error (${upstream.status})`);
    return sendJson(res, 502, { error: 'Could not send the code email. Please try again.' });
  }
  return sendJson(res, 200, { ok: true, message: 'Code sent. Check your email.' });
}

async function handleOtpVerify(req, res) {
  if (otpIpLimited(req, 30)) {
    return sendJson(res, 429, { error: 'Too many attempts. Please wait a few minutes.' });
  }
  let email = '';
  let code = '';
  try {
    const body = await readJsonBody(req);
    email = normalizeEmail(body.email);
    code = typeof body.code === 'string' ? body.code.trim() : '';
  } catch (error) {
    return sendJson(res, error.status || 400, { error: error.message });
  }
  if (!email) return sendJson(res, 400, { error: 'Please enter a valid email.' });
  if (!/^\d{6}$/.test(code)) return sendJson(res, 400, { error: 'Enter the 6-digit code from your email.' });

  const record = otpStore.get(email);
  const result = verifyOtpRecord(record, email, code);
  if (!result.ok) {
    if (result.reason === 'expired' || result.reason === 'too-many-attempts') otpStore.delete(email);
    const messages = {
      'no-code': 'No code found for this email. Please ask for a new code.',
      expired: 'This code has expired. Please ask for a new code.',
      'too-many-attempts': 'Too many wrong tries. Please ask for a new code.',
      'wrong-code': 'Wrong code. Please check your email and try again.',
    };
    return sendJson(res, 401, { error: messages[result.reason] || messages['wrong-code'] });
  }
  otpStore.delete(email);
  return sendJson(res, 200, { ok: true, email });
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
    if (provider === 'freeai' && !FREEAI_API_KEY) {
      throw Object.assign(new Error('FreeAI is not configured yet. The site owner should check FREEAI_API_KEY.'), { status: 503 });
    }
    if (provider !== 'gemini' && provider !== 'freeai') {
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
    } else if (provider === 'freeai') {
      upstreamHeaders.Authorization = `Bearer ${FREEAI_API_KEY}`;
      upstreamBody = { model, messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...messages], temperature: TEMPERATURE, max_tokens: MAX_TOKENS, stream: true };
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
          ? (provider === 'gemini' || provider === 'freeai'
            ? 'The AI provider rejected the server credentials. The site owner should check the server API key.'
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

async function handleGoogleAuth(req, res) {
  if (!GOOGLE_CLIENT_ID) {
    return sendJson(res, 503, { error: 'Google login setup pending. Please use email login for now.', googleConfigured: false });
  }
  let credential = '';
  try {
    credential = String((await readJsonBody(req)).credential || '');
  } catch (error) {
    return sendJson(res, error.status || 400, { error: error.message });
  }
  if (!credential || credential.length > 4096) {
    return sendJson(res, 400, { error: 'Missing Google credential.' });
  }
  try {
    const verifyBase = (process.env.GOOGLE_TOKENINFO_URL || 'https://oauth2.googleapis.com/tokeninfo').replace(/\/+$/, '');
    const upstream = await fetch(`${verifyBase}?id_token=${encodeURIComponent(credential)}`);
    const data = await upstream.json().catch(() => ({}));
    const email = normalizeEmail(data.email);
    if (!upstream.ok || data.aud !== GOOGLE_CLIENT_ID || !email || String(data.email_verified) !== 'true') {
      return sendJson(res, 401, { error: 'Google sign-in could not be verified. Please try again.' });
    }
    return sendJson(res, 200, {
      ok: true,
      email,
      name: String(data.name || '').slice(0, 80),
      picture: String(data.picture || '').slice(0, 500),
    });
  } catch {
    return sendJson(res, 502, { error: 'Could not reach Google to verify sign-in. Please try again.' });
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
        otpConfigured: OTP_CONFIGURED,
        googleConfigured: Boolean(GOOGLE_CLIENT_ID),
        googleClientId: GOOGLE_CLIENT_ID || null,
        freeaiConfigured: Boolean(FREEAI_API_KEY),
        models: MODELS,
      });
    }

    if (req.method === 'GET' && url.pathname === '/api/image') {
      return await handleImage(req, res, url);
    }

    if (req.method === 'POST' && url.pathname === '/api/chat') {
      return await handleChat(req, res);
    }

    if (req.method === 'POST' && url.pathname === '/api/otp/send') {
      return await handleOtpSend(req, res);
    }

    if (req.method === 'POST' && url.pathname === '/api/auth/google') {
      return await handleGoogleAuth(req, res);
    }

    if (req.method === 'POST' && url.pathname === '/api/otp/verify') {
      return await handleOtpVerify(req, res);
    }

    if (req.method === 'GET' && url.pathname.startsWith('/icon-') && ICONS[url.pathname.slice(1)]) {
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
      return res.end(Buffer.from(ICONS[url.pathname.slice(1)], 'base64'));
    }

    if (req.method === 'GET' && url.pathname === '/explorer-girl.webp') {
      res.writeHead(200, { 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=86400' });
      return res.end(Buffer.from(EXPLORER_WEBP_B64, 'base64'));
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

module.exports = {
  server,
  validateMessages,
  // Exported for unit tests only.
  imageInternals: { buildImageUrl, IMAGE_STYLES },
  otpInternals: { normalizeEmail, createOtpRecord, verifyOtpRecord, OTP_TTL_MS, OTP_MAX_ATTEMPTS },
};
