'use strict';

const messagesEl = document.querySelector('#messages');
const welcomeEl = document.querySelector('#welcome');
const formEl = document.querySelector('#composer');
const inputEl = document.querySelector('#input');
const sendEl = document.querySelector('#send');
const clearEl = document.querySelector('#clear');
const nameEl = document.querySelector('#assistant-name');
const themeEl = document.querySelector('#theme');

const STORAGE_KEY = 'yashutra-history-v1';
const CHATS_KEY = 'yashutra-chats-v1';
const PROJECTS_KEY = 'yashutra-projects-v1';
const ACTIVE_CHAT_KEY = 'yashutra-active-chat-v1';
const ACTIVE_PROJECT_KEY = 'yashutra-active-project-v1';
let assistantName = 'Yashutra';
let sending = false;
let onChatsChanged = null;

function uid() {
  return globalThis.crypto?.randomUUID?.() || `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
function cleanMessages(value) {
  return Array.isArray(value)
    ? value.filter((m) => m && ['user', 'assistant'].includes(m.role) && typeof m.content === 'string')
    : [];
}
function chatTitle(messages) {
  const first = messages.find((m) => m.role === 'user')?.content || messages[0]?.content || 'New chat';
  const title = first.replace(/\s+/g, ' ').trim();
  return title.length > 48 ? `${title.slice(0, 48)}…` : title || 'New chat';
}
function loadProjects() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PROJECTS_KEY) || '[]');
    return Array.isArray(parsed)
      ? parsed.filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string' && p.name.trim())
      : [];
  } catch { return []; }
}
function loadChats() {
  try {
    const parsed = JSON.parse(localStorage.getItem(CHATS_KEY) || '[]');
    if (Array.isArray(parsed) && parsed.length) {
      return parsed
        .filter((c) => c && typeof c.id === 'string' && cleanMessages(c.messages).length)
        .map((c) => ({ ...c, messages: cleanMessages(c.messages), title: c.title || chatTitle(cleanMessages(c.messages)) }));
    }
  } catch {}
  // Migrate the old single-history save into the first recent chat.
  try {
    const legacy = cleanMessages(JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'));
    if (legacy.length) {
      const now = Date.now();
      return [{ id: uid(), title: chatTitle(legacy), projectId: null, messages: legacy, createdAt: now, updatedAt: now }];
    }
  } catch {}
  return [];
}
let projects = loadProjects();
let chats = loadChats();
let activeProjectId = (() => {
  try {
    const id = localStorage.getItem(ACTIVE_PROJECT_KEY);
    return id && projects.some((p) => p.id === id) ? id : null;
  } catch { return null; }
})();
let activeChatId = null;
let history = [];
(() => {
  let raw = null;
  try { raw = localStorage.getItem(ACTIVE_CHAT_KEY); } catch {}
  const sorted = [...chats].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const active = raw === '' ? null : chats.find((c) => c.id === raw) || (raw === null ? sorted[0] : null);
  if (active) {
    activeChatId = active.id;
    activeProjectId = active.projectId && projects.some((p) => p.id === active.projectId) ? active.projectId : null;
    history = cleanMessages(active.messages);
  }
})();

function persistProjects() {
  try { localStorage.setItem(PROJECTS_KEY, JSON.stringify(projects)); } catch {}
}
function persistChats() {
  try {
    localStorage.setItem(CHATS_KEY, JSON.stringify(chats));
    localStorage.setItem(ACTIVE_CHAT_KEY, activeChatId || '');
    localStorage.setItem(ACTIVE_PROJECT_KEY, activeProjectId || '');
    localStorage.setItem(STORAGE_KEY, JSON.stringify(history.slice(-30)));
  } catch {}
}
// Chat history saves automatically into Recent chats (and its project).
function saveHistory() {
  if (history.length) {
    const now = Date.now();
    const existing = chats.find((c) => c.id === activeChatId);
    if (existing) {
      existing.messages = history.slice(-100);
      existing.title = chatTitle(existing.messages);
      existing.updatedAt = now;
    } else {
      activeChatId = uid();
      chats.push({
        id: activeChatId,
        title: chatTitle(history),
        projectId: activeProjectId,
        messages: history.slice(-100),
        createdAt: now,
        updatedAt: now,
      });
    }
    if (chats.length > 100) {
      chats = [...chats].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 100);
    }
  }
  persistChats();
  onChatsChanged?.();
}
function newConversation(projectId = activeProjectId) {
  activeChatId = null;
  activeProjectId = projectId && projects.some((p) => p.id === projectId) ? projectId : null;
  history = [];
  persistChats();
  onChatsChanged?.();
}
function openConversation(id) {
  const chat = chats.find((c) => c.id === id);
  if (!chat) return false;
  activeChatId = chat.id;
  activeProjectId = chat.projectId && projects.some((p) => p.id === chat.projectId) ? chat.projectId : null;
  history = cleanMessages(chat.messages);
  persistChats();
  onChatsChanged?.();
  return true;
}
function deleteConversation(id) {
  const wasActive = id === activeChatId;
  chats = chats.filter((c) => c.id !== id);
  if (wasActive) { activeChatId = null; history = []; }
  persistChats();
  onChatsChanged?.();
  return wasActive;
}
function createProject(name) {
  const clean = String(name || '').trim().slice(0, 60);
  if (!clean) return null;
  const project = { id: uid(), name: clean, createdAt: Date.now(), updatedAt: Date.now() };
  projects.push(project);
  persistProjects();
  return project;
}
function deleteProject(id) {
  projects = projects.filter((p) => p.id !== id);
  for (const chat of chats) if (chat.projectId === id) chat.projectId = null;
  if (activeProjectId === id) activeProjectId = null;
  persistProjects();
  persistChats();
  onChatsChanged?.();
}
function clearAllConversations() {
  chats = [];
  projects = [];
  activeChatId = null;
  activeProjectId = null;
  history = [];
  persistProjects();
  persistChats();
  onChatsChanged?.();
}

function escapeHtml(text) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

// Tiny, safe markdown subset: fenced code, inline code, and bold.
// Everything is escaped first, so model output cannot inject HTML.
function renderMarkdown(text) {
  const escaped = escapeHtml(text);
  return escaped
    .replace(/```(?:\w+)?\n([\s\S]*?)```/g, '<pre><code>$1</code></pre>')
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
}

function addMessage(role, content, { error = false } = {}) {
  document.querySelector('#welcome')?.remove();
  const wrapper = document.createElement('article');
  wrapper.className = `message ${role}${error ? ' error' : ''}`;

  const label = document.createElement('div');
  label.className = 'role';
  label.textContent = role === 'user' ? 'You' : assistantName;

  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  bubble.innerHTML = renderMarkdown(content);

  wrapper.append(label, bubble);
  messagesEl.append(wrapper);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return bubble;
}

function showWelcome() {
  messagesEl.replaceChildren();
  const w = document.createElement('div');
  w.className = 'welcome'; w.id = 'welcome';
  w.innerHTML = '<h2>What can I help with?</h2><p>Ask a question, brainstorm an idea, draft something, or get help with code.</p>';
  messagesEl.append(w);
}
function renderConversation() {
  if (!history.length) { showWelcome(); return; }
  messagesEl.replaceChildren();
  for (const message of history) addMessage(message.role, message.content);
}
function renderHistory() { renderConversation(); }

async function loadConfig() {
  try {
    const response = await fetch('/api/config');
    if (!response.ok) return;
    const config = await response.json();
    if (config.assistantName) {
      assistantName = config.assistantName;
      nameEl.textContent = assistantName;
      document.title = assistantName;
    }
  } catch {
    // The default name is fine if config cannot be loaded.
  }
}

function autoResize() {
  inputEl.style.height = 'auto';
  inputEl.style.height = `${Math.min(inputEl.scrollHeight, 180)}px`;
}

async function sendMessage(text) {
  const content = text.trim();
  if (!content || sending) return;

  sending = true;
  sendEl.disabled = true;
  inputEl.value = '';
  autoResize();

  history.push({ role: 'user', content });
  saveHistory();
  addMessage('user', content);

  const bubble = addMessage('assistant', '');
  bubble.classList.add('typing');
  let answer = '';

  const videoMatch = content.match(/\b(?:make|create|generate)\b[^.?!]*\bvideo\b\s*(?:of|about|for)?\s*(.*)/i)
    || content.match(/\bvideo\b[^.?!]*\b(?:banao|bana do|banado)\b\s*(.*)/i);
  if (videoMatch) {
    try {
      const topic = (videoMatch[1] || '').trim() || content;
      const mins = content.match(/(\d)\s*(?:min|minute)/i);
      const durationSec = mins ? Math.min(180, Math.max(30, Number(mins[1]) * 60)) : 30;
      bubble.replaceChildren();
      const intro = document.createElement('div');
      intro.innerHTML = renderMarkdown(`🎬 Making your ${durationSec >= 60 ? (durationSec/60) + ' minute ' : durationSec + ' second '}video: **${topic}** … rendering takes time, keep tab open.`);
      const canvas = document.createElement('canvas');
      canvas.width = 640; canvas.height = 360; canvas.className = 'chat-video';
      const status = document.createElement('div');
      bubble.append(intro, canvas, status);
      const blob = await renderAnimatedVideo(canvas, topic, 'sunset', durationSec,
        (done, total, chapter) => { status.textContent = `${chapter} — ${Math.floor(done)}s / ${total}s`; }, /[\u0900-\u097F]|hindi/i.test(content) ? 'hi-IN' : 'en-IN');
      if (blob) {
        const dl = document.createElement('a');
        dl.className = 'chat-image-download'; dl.href = URL.createObjectURL(blob);
        dl.download = blob.type.includes('mp4') ? 'yashutra-video.mp4' : 'yashutra-video.webm'; dl.textContent = '⬇ Download video';
        bubble.append(dl);
        status.textContent = '✅ Video ready!';
      } else status.textContent = 'Watch above — download not supported in this browser.';
      history.push({ role: 'assistant', content: `Here is your video: ${topic}` });
      saveHistory();
    } catch (error) {
      bubble.innerHTML = renderMarkdown('Video could not be made. Please try again.');
    } finally {
      bubble.classList.remove('typing'); sending = false; sendEl.disabled = false; inputEl.focus();
    }
    return;
  }

  const imageRequest = detectImageRequest(content);
  if (imageRequest) {
    try {
      bubble.innerHTML = renderMarkdown('Making your picture, wait...');
      const item = generateImage(imageRequest.prompt, imageRequest.style, imageRequest.quality);
      item.url = await loadImageWithFallback(item, (m) => { bubble.innerHTML = renderMarkdown(m); }).catch(() => {
        throw new Error('Picture could not be created. Please try again in a minute.');
      });
      bubble.replaceChildren();
      const intro = document.createElement('div');
      intro.innerHTML = renderMarkdown(`Here is your picture: **${imageRequest.prompt}**`);
      const card = document.createElement('figure');
      card.className = 'chat-image-card';
      const img = document.createElement('img');
      img.className = 'chat-image'; img.src = item.url; img.alt = imageRequest.prompt;
      const fileName = `yashutra-picture.${item.ext || 'jpg'}`;
      const iconBtn = document.createElement('a');
      iconBtn.className = 'chat-image-download-icon'; iconBtn.href = item.url;
      iconBtn.download = fileName; iconBtn.title = 'Download picture';
      iconBtn.setAttribute('aria-label', 'Download picture');
      iconBtn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>';
      card.append(img, iconBtn);
      const dl = document.createElement('a');
      dl.className = 'chat-image-download'; dl.href = item.url;
      dl.download = fileName; dl.textContent = '⬇ Download';
      bubble.append(intro, card, dl);
      saveToGallery(item);
      history.push({ role: 'assistant', content: `Here is your picture: ${imageRequest.prompt}` });
      saveHistory();
      messagesEl.scrollTop = messagesEl.scrollHeight;
    } catch (error) {
      bubble.closest('.message')?.classList.add('error');
      bubble.innerHTML = renderMarkdown(error.message || 'Picture could not be created. Please try again.');
    } finally {
      bubble.classList.remove('typing');
      sending = false;
      sendEl.disabled = false;
      inputEl.focus();
    }
    return;
  }

  try {
    const pickerValue = document.querySelector('#model-picker')?.value || 'gemini:gemini-3.5-flash-lite';
    const sep = pickerValue.indexOf(':');
    const provider = pickerValue.slice(0, sep);
    const model = pickerValue.slice(sep + 1);
    const needsOwnKey = provider === 'openai' || provider === 'anthropic';
    const apiKey = needsOwnKey ? (localStorage.getItem(`yashutra-key-${provider}`) || '') : '';
    if (needsOwnKey && !apiKey) {
      document.querySelector('#keys-panel').hidden = false;
      throw new Error('This paid model needs your own API key. Paste it in ⚙️ Paid model API keys above, or choose a ✅ FREE Gemini/FreeAI model — those never need a key.');
    }
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: (() => { const msgs = history.slice(-30).map(m=>({...m})); try { if (localStorage.getItem('yashutra-deep-research')==='1' && msgs.length) { const last=msgs[msgs.length-1]; if(last.role==='user') last.content = 'DEEP RESEARCH MODE. Research this question thoroughly from your knowledge. Give a detailed, structured answer with: short summary, main sections with headings, key facts, different views if relevant, practical conclusion, and clearly say what is uncertain or may need checking. Do not invent sources, links or live web results. Question: ' + last.content; } } catch {} return msgs; })(), provider, model, ...(apiKey ? { apiKey } : {}) }),
    });

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || 'Something went wrong. Please try again.');
    }
    if (!response.body) throw new Error('Streaming is not supported by this browser.');

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split('\n\n');
      buffer = events.pop() || '';

      for (const event of events) {
        const line = event.split('\n').find((part) => part.startsWith('data:'));
        if (!line) continue;
        const data = JSON.parse(line.slice(5).trim());
        if (data.error) throw new Error(data.error);
        if (data.delta) {
          answer += data.delta;
          bubble.innerHTML = renderMarkdown(answer);
          messagesEl.scrollTop = messagesEl.scrollHeight;
        }
      }
    }

    if (!answer.trim()) throw new Error('The assistant returned an empty response.');
    history.push({ role: 'assistant', content: answer });
    saveHistory();
  } catch (error) {
    bubble.closest('.message')?.classList.add('error');
    bubble.innerHTML = renderMarkdown(error.message || 'Something went wrong. Please try again.');
  } finally {
    bubble.classList.remove('typing');
    sending = false;
    sendEl.disabled = false;
    inputEl.focus();
  }
}

formEl.addEventListener('submit', (event) => {
  event.preventDefault();
  sendMessage(inputEl.value);
});

inputEl.addEventListener('input', autoResize);
inputEl.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    formEl.requestSubmit();
  }
});

document.querySelectorAll('[data-prompt]').forEach((button) => {
  button.addEventListener('click', () => sendMessage(button.dataset.prompt || ''));
});

clearEl.addEventListener('click', () => {
  newConversation(activeProjectId);
  renderConversation();
  inputEl.focus();
});

loadConfig().then(renderHistory);
autoResize();

// Light/dark theme, remembered in the browser.
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  if (themeEl) themeEl.textContent = theme === 'dark' ? '☀️' : '🌙';
  try { localStorage.setItem('yashutra-theme', theme); } catch {}
}
applyTheme(localStorage.getItem('yashutra-theme') || 'light');
themeEl?.addEventListener('click', () =>
  applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'),
);
document.addEventListener('keydown', (event) => {
  if (event.key === '/' && document.activeElement !== inputEl) {
    event.preventDefault();
    inputEl.focus();
  }
});


// --- Image creation: free Pollinations via /api/image proxy, no API key ---
const IMAGE_GALLERY_KEY = 'yashutra-images-v1';
const imageToggle = document.querySelector('#image-toggle');
const imagePanel = document.querySelector('#image-panel');
const imagePrompt = document.querySelector('#image-prompt');
const imageStyle = document.querySelector('#image-style');
const imageMake = document.querySelector('#image-make');
const imageStatus = document.querySelector('#image-status');
const imageResult = document.querySelector('#image-result');
const imageImg = document.querySelector('#image-img');
const imageCaption = document.querySelector('#image-caption');
const imageDownload = document.querySelector('#image-download');
const imageRetry = document.querySelector('#image-retry');
const imageGallery = document.querySelector('#image-gallery');
const galleryTitle = document.querySelector('#gallery-title');
let lastImageRequest = null;

const IMAGE_QUALITY_PX = { hd: 1024, '2k': 2048, '4k': 3840, '8k': 7680 };
function imageUrl(prompt, style, seed, quality = '4k') {
  return `/api/image?prompt=${encodeURIComponent(prompt)}&style=${encodeURIComponent(style)}&quality=${encodeURIComponent(quality)}&seed=${seed}`;
}
function loadGallery() {
  try { const g = JSON.parse(localStorage.getItem(IMAGE_GALLERY_KEY) || '[]'); return Array.isArray(g) ? g : []; } catch { return []; }
}
function saveToGallery(item) {
  try {
    const saved = { ...item, url: item.sourceUrl || item.url }; // blob/data URLs don't survive reload
    const g = [saved, ...loadGallery().filter((x) => x.url !== saved.url)].slice(0, 24);
    localStorage.setItem(IMAGE_GALLERY_KEY, JSON.stringify(g));
  } catch {}
  renderGallery();
}
function renderGallery() {
  if (!imageGallery) return;
  const g = loadGallery();
  if (galleryTitle) galleryTitle.hidden = !g.length;
  imageGallery.replaceChildren();
  for (const item of g) {
    const fig = document.createElement('figure');
    const img = document.createElement('img');
    img.src = item.url; img.alt = item.prompt; img.loading = 'lazy';
    const cap = document.createElement('figcaption');
    cap.textContent = `${item.prompt} (${item.style}, ${(item.quality || 'hd').toUpperCase()}) `;
    const a = document.createElement('a');
    a.href = item.url; a.download = `yashutra-${item.quality || 'hd'}.jpg`; a.textContent = '⬇ Download full size';
    cap.append(a);
    fig.append(img, cap);
    imageGallery.append(fig);
  }
}
function generateImage(prompt, style, quality = '4k') {
  quality = '4k'; // always highest quality, no selector
  const seed = Math.floor(Math.random() * 1000000000);
  const url = imageUrl(prompt, style, seed, quality);
  return { prompt, style, quality, seed, url, sourceUrl: url, at: Date.now() };
}
// Only AI-generated images — never copied/stock photos, and never the
// provider's branded free-limit placeholder. We fetch the image as a
// blob (an <img> tag would display the placeholder body of an HTTP
// 402), validate status/type/size/hash, and if the free AI is at its
// limit we wait 45 seconds and retry automatically.
const PLACEHOLDER_SHA256 = '5b0c323c4889eeb9809c928cba3606c897a36fb3a17b0dc6caf225913b72a82d';
const PLACEHOLDER_BYTES = 83870;
async function isPlaceholderBlob(blob) {
  if (!blob || blob.size <= 5000) return true;
  if (blob.size !== PLACEHOLDER_BYTES || !crypto?.subtle) return false;
  try {
    const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    return hex === PLACEHOLDER_SHA256;
  } catch { return false; }
}
async function fetchPictureBlob(src, timeoutMs = 90000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try { response = await fetch(src, { signal: controller.signal }); }
  finally { clearTimeout(timer); }
  if (response.status === 429 || response.status === 402 || response.status === 503) {
    const data = await response.json().catch(() => ({}));
    const err = new Error('image_limit');
    err.retryAfterSeconds = Math.min(60, Math.max(30, Number(data.retryAfterSeconds) || Number(response.headers.get('retry-after')) || 45));
    throw err;
  }
  if (!response.ok) throw new Error('load failed');
  const blob = await response.blob();
  if (!blob.type.startsWith('image/') || await isPlaceholderBlob(blob)) {
    const err = new Error('image_limit'); err.retryAfterSeconds = 45; throw err;
  }
  return blob;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Remove any provider logo/watermark strip at the bottom by cropping
// the bottom 7% on a canvas; returns a clean blob URL for
// display/download at full size.
function cropLogoStrip(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const keep = Math.floor(img.naturalHeight * 0.93);
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth; canvas.height = keep;
        canvas.getContext('2d').drawImage(img, 0, 0, img.naturalWidth, keep, 0, 0, img.naturalWidth, keep);
        if (canvas.toBlob) canvas.toBlob((b) => resolve(b ? URL.createObjectURL(b) : src), 'image/jpeg', 0.95); else resolve(canvas.toDataURL('image/jpeg', 0.95));
      } catch { resolve(src); }
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
}
async function loadImageWithFallback(item, onWait) {
  // Try, and on free-limit wait 45s and retry automatically (up to
  // 3 retries), stepping quality down to the largest available.
  const ladder = ['4k', '2k', 'hd', 'hd'];
  let lastError;
  for (let attempt = 0; attempt < ladder.length; attempt++) {
    const quality = ladder[attempt];
    try {
      const url = imageUrl(item.prompt, item.style, Math.floor(Math.random() * 1000000000), quality);
      const blob = await fetchPictureBlob(url, 100000);
      item.ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
      const done = await cropLogoStrip(URL.createObjectURL(blob));
      item.quality = quality;
      return done;
    } catch (e) {
      lastError = e;
      if (attempt < ladder.length - 1) {
        const waitSec = e.retryAfterSeconds || 45;
        onWait?.('Making your picture, wait...');
        await sleep(waitSec * 1000);
      }
    }
  }
  throw lastError || new Error('AI busy');
}
async function makePicture() {
  const prompt = imagePrompt.value.trim();
  if (!prompt) { imageStatus.textContent = 'Please describe the picture first.'; imagePrompt.focus(); return; }
  const quality = '4k'; // always highest
  const item = generateImage(prompt, imageStyle.value, quality);
  lastImageRequest = { prompt, style: imageStyle.value, quality };
  imageMake.disabled = true;
  imageStatus.textContent = 'Making your picture, wait...';
  imageResult.hidden = true;
  try {
    const finalUrl = await loadImageWithFallback(item, (m) => { imageStatus.textContent = m; });
    item.url = finalUrl;
    imageImg.src = finalUrl;
    imageCaption.textContent = `${prompt} — ${item.quality.toUpperCase()} ${IMAGE_QUALITY_PX[item.quality]}px`;
    imageDownload.href = finalUrl;
    imageDownload.download = `yashutra-picture.${item.ext || 'jpg'}`;
    imageDownload.textContent = '⬇ Download';
    imageResult.hidden = false;
    imageStatus.textContent = '✅ Your picture is ready — download it below.';
    saveToGallery(item);
  } catch {
    imageStatus.textContent = '❌ Picture could not be created. Please tap Make again / Create picture to retry.';
    imageResult.hidden = false;
    imageImg.removeAttribute('src');
    imageCaption.textContent = prompt;
    imageDownload.removeAttribute('href');
  } finally {
    imageMake.disabled = false;
  }
}
imageToggle?.addEventListener('click', () => {
  imagePanel.hidden = !imagePanel.hidden;
  if (!imagePanel.hidden) { renderGallery(); imagePrompt.focus(); }
});
imageMake?.addEventListener('click', makePicture);
imagePrompt?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); makePicture(); } });
imageRetry?.addEventListener('click', () => {
  if (lastImageRequest) { imagePrompt.value = lastImageRequest.prompt; imageStyle.value = lastImageRequest.style; }
  makePicture();
});
renderGallery();

// Chat picture requests (English / Hindi / Hinglish): "make a picture of…",
// "3d photo banao…", "तस्वीर बनाओ…" → generate image right in chat.
function detectImageRequest(text) {
  const t = text.toLowerCase();
  const style = /\b3\s?d\b/.test(t) ? '3d' : /\b2\s?d\b|cartoon/.test(t) ? '2d' : /anime/.test(t) ? 'anime' : 'photo';
  const quality = '4k'; // always highest quality
  const en = /\b(make|create|draw|generate|paint|design|show me|give me)\b[^.?!]*\b(picture|image|photo|pic|drawing|painting|poster|wallpaper|3d|2d|anime)\b/.test(t)
    || /\b(picture|image|photo|pic|drawing)\b[^.?!]*\b(make|create|draw|generate|please)\b/.test(t);
  const hinglish = /\b(banao|bana do|banado|bana|dikhao|chahiye)\b/.test(t) && /\b(picture|image|photo|pic|tasveer|tasvir|drawing|3d|2d|anime)\b/.test(t)
    || /\b(picture|image|photo|pic|tasveer|tasvir)\b[^.?!]*\b(banao|bana|dikhao)\b/.test(t);
  const hindi = /(तस्वीर|फोटो|पिक्चर|इमेज|चित्र|ड्राइंग)/.test(text) && /(बनाओ|बना|दिखाओ|चाहिए|बनाकर)/.test(text);
  if (!en && !hinglish && !hindi) return null;
  let prompt = text
    .replace(/^(please\s+)?(make|create|draw|generate|paint|design|show me|give me)\s+(me\s+)?(a|an|the)?\s*/i, '')
    .replace(/\b(picture|image|photo|pic|drawing|painting|poster|wallpaper)\s+(of|for)?\s*/i, '')
    .replace(/\b(3d|2d|anime|cartoon|8k|4k|2k|hd|84k)\b/gi, '')
    .replace(/\b(banao|bana do|banado|bana|dikhao|chahiye|tasveer|tasvir)\b/gi, '')
    .replace(/(तस्वीर|फोटो|पिक्चर|इमेज|चित्र|ड्राइंग|बनाओ|बना दो|बनाकर|दिखाओ|चाहिए)/g, '')
    .replace(/\s+/g, ' ').trim().replace(/^of\s+/i, '');
  if (!prompt) prompt = text;
  return { prompt, style, quality };
}

// --- Video creation: animated canvas recorded to a downloadable WebM ---
const videoToggle = document.querySelector('#video-toggle');
const videoPanel = document.querySelector('#video-panel');
const videoPrompt = document.querySelector('#video-prompt');
const videoStyle = document.querySelector('#video-style');
const videoMake = document.querySelector('#video-make');
const videoCanvas = document.querySelector('#video-canvas');
const videoStatus = document.querySelector('#video-status');
const videoDownload = document.querySelector('#video-download');

videoToggle?.addEventListener('click', () => {
  videoPanel.hidden = !videoPanel.hidden;
  if (!videoPanel.hidden) videoPrompt.focus();
});

const VIDEO_THEMES = {
  sunset: ['#2b1055', '#f06449', '#f6a04d', '#ffe7dc'],
  ocean: ['#062a4d', '#0e7c9c', '#35c4b5', '#e0fbff'],
  night: ['#050816', '#243b7a', '#7a5fd0', '#ffffff'],
  meadow: ['#123d24', '#2f9e5f', '#a8e063', '#fffbe6'],
};

function seedFrom(text) {
  let seed = 2166136261;
  for (const ch of text) seed = Math.imul(seed ^ ch.codePointAt(0), 16777619);
  return () => {
    seed = Math.imul(seed ^ (seed >>> 15), 2246822519);
    return ((seed >>> 0) % 10000) / 10000;
  };
}

function wrapText(ctx, text, maxWidth) {
  const words = text.split(/\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = word; }
    else line = test;
  }
  if (line) lines.push(line);
  return lines.slice(0, 4);
}


const VIDEO_TEMPLATES = {
  kids:      { label:'🧸 Kids rhyme', style:'meadow', mood:'kids', voice:'en-IN', beats:['Sing along!','Clap clap clap','Dance together','Again again!','Great job!'], prefix:'🎵' },
  funny:     { label:'😂 Funny cartoon', style:'sunset', mood:'happy', voice:'en-IN', beats:['Wait for it…','Oh no!','Ha ha ha!','So funny!','The end 😂'], prefix:'😂' },
  story:     { label:'📖 Story', style:'night', mood:'calm', voice:'en-IN', beats:['Once upon a time','The journey starts','A surprise comes','Working together','Happy ending'], prefix:'📖' },
  facts:     { label:'🤯 Facts', style:'ocean', mood:'hero', voice:'en-IN', beats:['Did you know?','Fact number one','Amazing right?','One more fact','Follow for more!'], prefix:'🤯' },
  motivational:{ label:'💪 Motivational', style:'sunset', mood:'hero', voice:'en-IN', beats:['You can do it','Never give up','Work hard daily','Believe in yourself','Your time is coming'], prefix:'💪' },
  product:   { label:'🛍️ Product ad', style:'ocean', mood:'happy', voice:'en-IN', beats:['Look at this!','Best quality','Best price','Order now','Limited offer!'], prefix:'🛍️' },
  news:      { label:'📰 News', style:'ocean', mood:'calm', voice:'en-IN', beats:['Breaking news','Main headline','Full details','What happens next','Stay updated'], prefix:'📰' },
  song:      { label:'🎤 Song', style:'night', mood:'kids', voice:'hi-IN', beats:['Verse one','Chorus','Verse two','Chorus again','Finale'], prefix:'🎤' },
};
window.__yashutraVideoTemplates = VIDEO_TEMPLATES;

function videoPlan(prompt, durationSec, template) {
  const chapterSec = 15;
  const count = Math.max(1, Math.ceil(durationSec / chapterSec));
  const beats = (VIDEO_TEMPLATES[template]?.beats) || ['Beginning','The journey starts','A surprise comes','Working together','The big moment','Happy ending','New adventure','Celebration','The lesson','Finale'];
  return Array.from({ length: count }, (_, i) => ({
    title: `Chapter ${i + 1}: ${beats[i % beats.length]}`,
    text: i === 0 ? prompt : `${prompt} — ${beats[i % beats.length].toLowerCase()}`,
    start: i * chapterSec,
  }));
}
window.__yashutraVideoPlan = videoPlan;

async function renderAnimatedVideo(canvas, prompt, style, durationSec, onProgress, voiceLang = 'en-IN', template = 'story') {
  const themes = Object.values(VIDEO_THEMES);
  const baseTheme = VIDEO_THEMES[style] || VIDEO_THEMES.sunset;
  const rand = seedFrom(prompt + style);
  const particles = Array.from({ length: 90 }, () => ({
    x: rand(), y: rand(), r: 1 + rand() * 3, speed: 0.02 + rand() * 0.08, drift: rand() * 6.28,
  }));
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const chapters = videoPlan(prompt, durationSec, template);
  let recorder = null; const chunks = []; let audioCtx = null; let recorderMime = 'video/webm';
  if (window.MediaRecorder && canvas.captureStream) {
    try {
      const stream = canvas.captureStream(30);
      try {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (audioCtx.state === 'suspended') await audioCtx.resume().catch(() => {});
        const dest = audioCtx.createMediaStreamDestination();
        const notes = melodyNotes(prompt, VIDEO_TEMPLATES[template]?.mood || 'happy');
        const totalNotes = Math.ceil(durationSec / 0.28);
        scheduleMelody(audioCtx, dest, Array.from({length: totalNotes}, (_,i)=>notes[i % notes.length]), audioCtx.currentTime + 0.05);
        dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
      } catch {}
      // Safari/iOS do not support WebM recording; pick a supported type
      // instead of throwing and leaving the UI stuck.
      recorderMime = ['video/webm;codecs=vp9,opus', 'video/webm', 'video/mp4']
        .find((m) => MediaRecorder.isTypeSupported?.(m)) || '';
      recorder = new MediaRecorder(stream, recorderMime ? { mimeType: recorderMime } : undefined);
      recorderMime = recorder.mimeType || recorderMime || 'video/webm';
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      recorder.start(1000);
    } catch { recorder = null; }
  }
  let spokenChapter = -1;
  const speakChapter = (chapter) => {
    if (!voiceLang || voiceLang === 'off' || !('speechSynthesis' in window)) return;
    try {
      speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(`${chapter.title}. ${chapter.text}`);
      utter.lang = voiceLang; utter.rate = 0.95;
      const voice = speechSynthesis.getVoices().find((v) => v.lang && v.lang.toLowerCase().startsWith(voiceLang.slice(0,2)));
      if (voice) utter.voice = voice;
      speechSynthesis.speak(utter);
    } catch {}
  };
  const start = performance.now();
  await new Promise((resolve) => {
    function frame(now) {
      const elapsed = (now - start) / 1000;
      const t = Math.min(elapsed / durationSec, 1);
      const chapterIndex = Math.min(chapters.length - 1, Math.floor(elapsed / 15));
      const chapter = chapters[chapterIndex];
      if (chapterIndex !== spokenChapter) { spokenChapter = chapterIndex; speakChapter(chapter); }
      const theme = themes[(themes.indexOf(baseTheme) + Math.floor(elapsed / 15)) % themes.length] || baseTheme;
      const grad = ctx.createLinearGradient(0, H, 0, 0);
      grad.addColorStop(0, theme[0]); grad.addColorStop(0.55, theme[1]); grad.addColorStop(1, theme[2]);
      ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
      const orbY = H * 0.85 - ((elapsed % 15) / 15) * H * 0.45;
      const orb = ctx.createRadialGradient(W / 2, orbY, 5, W / 2, orbY, 130);
      orb.addColorStop(0, theme[3]); orb.addColorStop(1, 'transparent');
      ctx.fillStyle = orb; ctx.beginPath(); ctx.arc(W / 2, orbY, 130, 0, 6.29); ctx.fill();
      ctx.fillStyle = theme[3]; ctx.beginPath(); ctx.arc(W / 2, orbY, 42, 0, 6.29); ctx.fill();
      for (let layer = 0; layer < 3; layer++) {
        ctx.fillStyle = `rgba(0,0,0,${0.14 + layer * 0.13})`;
        ctx.beginPath(); ctx.moveTo(0, H);
        for (let x = 0; x <= W; x += 16) ctx.lineTo(x, H * (0.72 + layer * 0.09) + Math.sin(x / 90 + layer * 2 + elapsed) * 14);
        ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = theme[3];
      for (const p of particles) {
        const y = ((p.y - elapsed * p.speed * 0.2) % 1 + 1) % 1;
        const x = p.x + Math.sin(elapsed + p.drift) * 0.012;
        ctx.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(elapsed * 2 + p.drift));
        ctx.beginPath(); ctx.arc(x * W, y * H, p.r, 0, 6.29); ctx.fill();
      }
      ctx.globalAlpha = 1; ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 12;
      ctx.font = '700 20px Inter, system-ui, sans-serif';
      ctx.fillText(`${VIDEO_TEMPLATES[template]?.prefix || ''} ${chapter.title}`, W / 2, 42);
      ctx.font = '700 32px Inter, system-ui, sans-serif';
      wrapText(ctx, chapter.text, W - 110).forEach((line, i) => ctx.fillText(line, W / 2, H * 0.30 + i * 40));
      ctx.font = '600 16px Inter, system-ui, sans-serif';
      ctx.fillText('✦ Made with Yashutra', W / 2, H - 26);
      ctx.shadowBlur = 0;
      if (onProgress) onProgress(Math.min(elapsed, durationSec), durationSec, chapter.title);
      if (t < 1) requestAnimationFrame(frame); else resolve();
    }
    requestAnimationFrame(frame);
  });
  if ('speechSynthesis' in window) { try { speechSynthesis.cancel(); } catch {} }
  if (audioCtx) { try { await audioCtx.close(); } catch {} }
  if (!recorder) return null;
  await new Promise((resolve) => {
    recorder.onstop = resolve;
    try { if (recorder.state !== 'inactive') recorder.stop(); else resolve(); }
    catch { resolve(); }
    setTimeout(resolve, 3000);
  });
  return chunks.length ? new Blob(chunks, { type: recorderMime.split(';')[0] }) : null;
}

async function makeVideo() {
  const prompt = videoPrompt.value.trim() || 'A beautiful Yashutra video';
  const durationSec = Number(document.querySelector('#video-length')?.value || 30);
  const templateKey = document.querySelector('#video-template')?.value || 'story';
  const tpl = VIDEO_TEMPLATES[templateKey] || VIDEO_TEMPLATES.story;
  const size = document.querySelector('#video-size')?.value || '16:9';
  if (size === '9:16') { videoCanvas.width = 540; videoCanvas.height = 960; }
  else { videoCanvas.width = 640; videoCanvas.height = 360; }
  // Respect the user's own Style and Voice choices; template only sets
  // beats/music mood (previously it silently overwrote voice + style).
  const chosenStyle = videoStyle?.value || tpl.style;
  videoMake.disabled = true;
  videoDownload.hidden = true;
  videoStatus.textContent = durationSec >= 120
    ? `🎬 Making ${durationSec / 60} minute video with chapters… rendering takes ${durationSec / 60} minutes. Keep this tab open.`
    : '🎬 Creating your video with music… please wait.';
  try {
    const blob = await renderAnimatedVideo(videoCanvas, prompt, chosenStyle, durationSec,
      (done, total, chapter) => { videoStatus.textContent = `🎬 ${chapter} — ${Math.floor(done)}s / ${total}s… keep tab open.`; }, document.querySelector('#video-voice')?.value || 'en-IN', templateKey);
    if (blob) {
      if (videoDownload.href.startsWith('blob:')) URL.revokeObjectURL(videoDownload.href);
      videoDownload.href = URL.createObjectURL(blob);
      videoDownload.download = blob.type.includes('mp4') ? 'yashutra-video.mp4' : 'yashutra-video.webm';
      videoDownload.hidden = false;
      videoStatus.textContent = '✅ Your video is ready — download it below.';
    } else {
      videoStatus.textContent = 'Video download is not supported in this browser, but you can watch the animation above. Try Chrome for download.';
    }
  } catch {
    videoStatus.textContent = '❌ Video could not be made. Please tap Make video to try again.';
  } finally {
    videoMake.disabled = false;
  }
}

videoMake?.addEventListener('click', makeVideo);

// Register the service worker from this external script: the site's
// Content-Security-Policy (script-src 'self') blocks inline scripts,
// so an inline registration in index.html would never run.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

// --- Login / signup (browser-only account, no backend) ---
// Account + session live only in localStorage. Password is stored
// only as a salted SHA-256 hash; plaintext is never stored or sent.
const ACCOUNTS_KEY = 'yashutra-accounts-v1';
const SESSION_KEY = 'yashutra-session-v1';
const authScreen = document.querySelector('#auth-screen');
const authForm = document.querySelector('#auth-form');
const authError = document.querySelector('#auth-error');
const authSubmit = document.querySelector('#auth-submit');
const nameField = document.querySelector('#name-field');
const phoneField = document.querySelector('#phone-field');
const tabLogin = document.querySelector('#tab-login');
const tabSignup = document.querySelector('#tab-signup');
const userChip = document.querySelector('#user-chip');
const authOpen = document.querySelector('#auth-open');
const logoutBtn = document.querySelector('#logout');
let authMode = 'login';

function loadAccounts() {
  try { return JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || '{}') || {}; } catch { return {}; }
}
function currentSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch { return null; }
}
async function hashPassword(salt, password) {
  const data = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
// Normalize a phone number to international format (+<country><number>).
// India (+91): exactly 10 digits starting 6-9 (trunk 0 / 91 prefix allowed).
// Other countries: 6-12 digit national number; full +number also accepted.
// Returns the normalized string, or null when invalid.
// [phone-normalize:start]
function normalizePhone(countryCode, raw) {
  const cleaned = String(raw || '').replace(/[\s\-().]/g, '');
  if (!cleaned) return null;
  let digits;
  if (cleaned.startsWith('+') || cleaned.startsWith('00')) {
    digits = cleaned.replace(/^\+/, '').replace(/^00/, '');
    if (!/^[1-9]\d{6,14}$/.test(digits)) return null;
    if (digits.startsWith('91')) {
      return /^91[6-9]\d{9}$/.test(digits) ? `+${digits}` : null;
    }
    return `+${digits}`;
  }
  if (!/^\d+$/.test(cleaned)) return null;
  const cc = String(countryCode || '+91').replace(/\D/g, '');
  digits = cleaned;
  if (cc === '91') {
    if (/^91[6-9]\d{9}$/.test(digits)) return `+${digits}`;
    if (/^0[6-9]\d{9}$/.test(digits)) digits = digits.slice(1);
    return /^[6-9]\d{9}$/.test(digits) ? `+91${digits}` : null;
  }
  if (digits.startsWith(cc) && digits.length > 10) return `+${digits}`;
  if (digits.startsWith('0')) digits = digits.slice(1);
  if (!/^[1-9]\d{5,11}$/.test(digits)) return null;
  if (cc.length + digits.length > 15) return null;
  return `+${cc}${digits}`;
}
// [phone-normalize:end]
function phoneError(countryCode) {
  return countryCode === '+91'
    ? 'Please enter a valid 10-digit Indian phone number.'
    : 'Please enter a valid phone number.';
}
function setAuthMode(mode) {
  authMode = mode;
  tabLogin.classList.toggle('active', mode === 'login');
  tabSignup.classList.toggle('active', mode === 'signup');
  nameField.hidden = mode !== 'signup';
  if (phoneField) phoneField.hidden = mode !== 'signup';
  authSubmit.textContent = mode === 'signup' ? 'Send OTP to my email' : 'Log in';
  document.querySelector('#auth-password').autocomplete =
    mode === 'signup' ? 'new-password' : 'current-password';
  authError.hidden = true;
}
function showAuthError(msg) { authError.textContent = msg; authError.hidden = false; }
function refreshAuthUI() {
  const session = currentSession();
  if (session?.name) {
    userChip.textContent = `👋 ${session.name}`;
    userChip.hidden = false;
    logoutBtn.hidden = false;
    authOpen.hidden = true;
    const sb=document.querySelector('#sb-login'); if(sb) sb.textContent=`👋 ${session.name}`;
  } else {
    userChip.hidden = true;
    logoutBtn.hidden = true;
    authOpen.hidden = false;
    const sb=document.querySelector('#sb-login'); if(sb) sb.textContent='Log in';
  }
}
function closeAuth() { authScreen.hidden = true; inputEl.focus(); }

// Signup OTP: pending details stay in memory only until verified.
let pendingSignup = null;
const signupOtpPanel = document.querySelector('#signup-otp-panel');
const signupOtpForm = document.querySelector('#signup-otp-form');
const signupOtpError = document.querySelector('#signup-otp-error');
const signupOtpBoxes = [...document.querySelectorAll('.signup-otp-box')];
function showSignupOtpError(msg) {
  if (signupOtpError) { signupOtpError.textContent = msg; signupOtpError.hidden = !msg; }
}
function showSignupOtp(email) {
  document.querySelector('#signup-otp-sent').textContent =
    `We sent a 6-digit code to ${email}. Enter it to create your account. It works for 10 minutes.`;
  authForm.hidden = true;
  document.querySelector('.auth-tabs').hidden = true;
  document.querySelector('.auth-divider').hidden = true;
  document.querySelector('#otp-open').hidden = true;
  signupOtpPanel.hidden = false;
  showSignupOtpError('');
  signupOtpBoxes.forEach((box) => { box.value = ''; });
  signupOtpBoxes[0]?.focus();
}
function hideSignupOtp() {
  signupOtpPanel.hidden = true;
  authForm.hidden = false;
  document.querySelector('.auth-tabs').hidden = false;
  document.querySelector('.auth-divider').hidden = false;
  document.querySelector('#otp-open').hidden = false;
  showSignupOtpError('');
}
signupOtpBoxes.forEach((box, index) => {
  box.addEventListener('input', () => {
    box.value = box.value.replace(/\D/g, '').slice(-1);
    if (box.value && index < signupOtpBoxes.length - 1) signupOtpBoxes[index + 1].focus();
  });
  box.addEventListener('keydown', (event) => {
    if (event.key === 'Backspace' && !box.value && index > 0) signupOtpBoxes[index - 1].focus();
  });
  box.addEventListener('paste', (event) => {
    event.preventDefault();
    const digits = (event.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, 6);
    digits.split('').forEach((digit, i) => { if (signupOtpBoxes[i]) signupOtpBoxes[i].value = digit; });
    signupOtpBoxes[Math.min(digits.length, 5)]?.focus();
  });
});
document.querySelector('#signup-otp-back')?.addEventListener('click', () => {
  pendingSignup = null;
  hideSignupOtp();
  setAuthMode('signup');
  document.querySelector('#auth-email')?.focus();
});
document.querySelector('#signup-otp-resend')?.addEventListener('click', async (event) => {
  if (!pendingSignup) return showSignupOtpError('Please fill your details again.');
  event.target.disabled = true;
  showSignupOtpError('');
  try {
    await otpRequest('/api/otp/send', { email: pendingSignup.email });
    document.querySelector('#signup-otp-sent').textContent =
      `New code sent to ${pendingSignup.email}. It works for 10 minutes.`;
    signupOtpBoxes.forEach((box) => { box.value = ''; });
    signupOtpBoxes[0]?.focus();
  } catch (error) {
    showSignupOtpError(error.message);
  }
  event.target.disabled = false;
});
signupOtpForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!pendingSignup) {
    hideSignupOtp();
    return showAuthError('Please fill your details again.');
  }
  const code = signupOtpBoxes.map((box) => box.value).join('');
  if (!/^\d{6}$/.test(code)) return showSignupOtpError('Enter the full 6-digit code.');
  const button = document.querySelector('#signup-otp-verify');
  button.disabled = true;
  showSignupOtpError('');
  try {
    await otpRequest('/api/otp/verify', { email: pendingSignup.email, code });
    const { name, email, phone, password } = pendingSignup;
    const accounts = loadAccounts();
    if (accounts[email]) throw new Error('This email already has an account. Please log in.');
    const salt = [...crypto.getRandomValues(new Uint8Array(16))]
      .map((b) => b.toString(16).padStart(2, '0')).join('');
    accounts[email] = { name, phone, salt, hash: await hashPassword(salt, password), emailVerified: true, createdAt: new Date().toISOString() };
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
    localStorage.setItem(SESSION_KEY, JSON.stringify({ email, name, phone }));
    pendingSignup = null;
    document.querySelector('#auth-password').value = '';
    hideSignupOtp();
    refreshAuthUI();
    closeAuth();
  } catch (error) {
    showSignupOtpError(error.message || 'Could not verify. Please try again.');
  }
  button.disabled = false;
});

tabLogin?.addEventListener('click', () => setAuthMode('login'));
tabSignup?.addEventListener('click', () => setAuthMode('signup'));
authOpen?.addEventListener('click', () => { showAuthLanding(); authScreen.hidden = false; });
logoutBtn?.addEventListener('click', () => {
  try { localStorage.removeItem(SESSION_KEY); } catch {}
  refreshAuthUI();
  showAuthLanding();
  authScreen.hidden = false;
});

authForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const email = document.querySelector('#auth-email').value.trim().toLowerCase();
  const password = document.querySelector('#auth-password').value;
  const name = document.querySelector('#auth-name').value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showAuthError('Please enter a valid email.');
  if (password.length < 6) return showAuthError('Password must be at least 6 characters.');
  const accounts = loadAccounts();
  try {
    if (authMode === 'signup') {
      if (!name) return showAuthError('Please enter your name.');
      const phoneCc = document.querySelector('#auth-phone-cc')?.value || '+91';
      const phone = normalizePhone(phoneCc, document.querySelector('#auth-phone')?.value);
      if (!phone) return showAuthError(phoneError(phoneCc));
      if (accounts[email]) return showAuthError('This email already has an account. Please log in.');
      // Email OTP first: no account is created until the code is verified.
      authSubmit.disabled = true;
      authSubmit.textContent = 'Sending code…';
      try {
        await otpRequest('/api/otp/send', { email });
      } catch (error) {
        authSubmit.disabled = false;
        authSubmit.textContent = 'Send OTP to my email';
        return showAuthError(error.message || 'Could not send the code. Please try again.');
      }
      pendingSignup = { name, email, phone, password };
      authSubmit.disabled = false;
      authSubmit.textContent = 'Send OTP to my email';
      showSignupOtp(email);
      return;
    } else {
      const account = accounts[email];
      if (!account) return showAuthError('No account for this email in this browser. Please sign up first.');
      if (!account.salt || !account.hash) {
        return showAuthError('This account uses email OTP. Please use “Login with email OTP” below.');
      }
      if ((await hashPassword(account.salt, password)) !== account.hash) {
        return showAuthError('Wrong password. Please try again.');
      }
      localStorage.setItem(SESSION_KEY, JSON.stringify({ email, name: account.name, phone: account.phone || '' }));
    }
  } catch {
    return showAuthError('Something went wrong. Please try again.');
  }
  document.querySelector('#auth-password').value = '';
  refreshAuthUI();
  closeAuth();
});

refreshAuthUI();
try { localStorage.removeItem('yashutra-guest-v1'); } catch {}
if (!currentSession()) authScreen.hidden = false;


// --- Model picker + bring-your-own-key (keys only in this browser) ---
const modelPicker = document.querySelector('#model-picker');
const keysPanel = document.querySelector('#keys-panel');
const modelKeyNote = document.querySelector('#model-key-note');
const FREE_PROVIDERS = new Set(['gemini', 'freeai']);
const PAID_PROVIDERS = new Set(['openai', 'anthropic']);
function refreshModelKeyUI() {
  if (!modelPicker) return;
  const provider = modelPicker.value.split(':')[0];
  if (FREE_PROVIDERS.has(provider)) {
    keysPanel.hidden = true;
    if (modelKeyNote) modelKeyNote.textContent = '✅ Free model selected — no API key needed.';
  } else if (PAID_PROVIDERS.has(provider)) {
    const hasKey = Boolean(localStorage.getItem(`yashutra-key-${provider}`));
    keysPanel.hidden = hasKey;
    if (modelKeyNote) modelKeyNote.textContent = hasKey
      ? '💳 Paid model selected — your saved API key will be used.'
      : '💳 Paid model selected — your own API key is needed. Or choose a ✅ FREE model above.';
  }
}
try {
  const savedModel = localStorage.getItem('yashutra-model');
  if (savedModel && [...modelPicker.options].some((o) => o.value === savedModel)) {
    const savedProvider = savedModel.split(':')[0];
    // Never reopen on a paid model that would immediately ask for a key:
    // fall back to the free Gemini default instead.
    if (!PAID_PROVIDERS.has(savedProvider) || localStorage.getItem(`yashutra-key-${savedProvider}`)) {
      modelPicker.value = savedModel;
    } else {
      modelPicker.value = 'gemini:gemini-3.5-flash-lite';
      localStorage.setItem('yashutra-model', modelPicker.value);
    }
  }
} catch {}
refreshModelKeyUI();
modelPicker?.addEventListener('change', () => {
  try { localStorage.setItem('yashutra-model', modelPicker.value); } catch {}
  refreshModelKeyUI();
});
document.querySelector('#keys-open')?.addEventListener('click', () => { keysPanel.hidden = !keysPanel.hidden; });
document.querySelector('#keys-save')?.addEventListener('click', () => {
  for (const provider of ['openai', 'anthropic']) {
    const value = document.querySelector(`#${provider}-key`).value.trim();
    if (value) localStorage.setItem(`yashutra-key-${provider}`, value);
    document.querySelector(`#${provider}-key`).value = '';
  }
  document.querySelector('#keys-status').textContent = 'Saved in this browser ✅';
  refreshModelKeyUI();
});
document.querySelector('#keys-clear')?.addEventListener('click', () => {
  localStorage.removeItem('yashutra-key-openai');
  localStorage.removeItem('yashutra-key-anthropic');
  document.querySelector('#keys-status').textContent = 'Keys removed.';
});

// --- Login with email OTP (code sent by the server via Resend) ---
const otpOpen = document.querySelector('#otp-open');
const otpPanel = document.querySelector('#otp-panel');
const otpEmailForm = document.querySelector('#otp-email-form');
const otpCodeForm = document.querySelector('#otp-code-form');
const otpError = document.querySelector('#otp-error');
const otpBoxes = [...document.querySelectorAll('.otp-box')];
const otpPhoneForm = document.querySelector('#otp-phone-form');
let otpEmail = '';
let otpPendingName = '';
// Reuse the signup country-code list for the OTP phone step.
try {
  const source = document.querySelector('#auth-phone-cc');
  const target = document.querySelector('#otp-phone-cc');
  if (source && target && !target.options.length) target.innerHTML = source.innerHTML;
} catch {}
function finishOtpLogin(phone) {
  const accounts = loadAccounts();
  if (accounts[otpEmail] && phone) {
    accounts[otpEmail].phone = phone;
    try { localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts)); } catch {}
  }
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify({
      email: otpEmail, name: otpPendingName, phone: phone || accounts[otpEmail]?.phone || '', method: 'otp',
    }));
  } catch {}
  refreshAuthUI();
  closeAuth();
}

function showOtpError(msg) { otpError.textContent = msg; otpError.hidden = !msg; }
function nameFromEmail(email) {
  const local = email.split('@')[0].replace(/[._-]+/g, ' ').trim();
  return local ? local.replace(/\b\w/g, (c) => c.toUpperCase()) : 'Friend';
}
async function otpRequest(path, body) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
  return data;
}
async function sendOtpCode(email) {
  await otpRequest('/api/otp/send', { email });
  otpEmail = email;
  document.querySelector('#otp-sent').textContent =
    `We sent a 6-digit code to ${email}. It works for 10 minutes.`;
  otpEmailForm.hidden = true;
  otpCodeForm.hidden = false;
  otpBoxes.forEach((box) => { box.value = ''; });
  otpBoxes[0]?.focus();
}

otpOpen?.addEventListener('click', () => {
  otpPanel.hidden = false;
  otpOpen.hidden = true;
  authForm.hidden = true;
  document.querySelector('.auth-tabs').hidden = true;
  document.querySelector('.auth-divider').hidden = true;
  showOtpError('');
  document.querySelector('#otp-email').focus();
});
document.querySelector('#otp-back')?.addEventListener('click', () => {
  otpPanel.hidden = true;
  otpOpen.hidden = false;
  authForm.hidden = false;
  document.querySelector('.auth-tabs').hidden = false;
  document.querySelector('.auth-divider').hidden = false;
  otpEmailForm.hidden = false;
  otpCodeForm.hidden = true;
  if (otpPhoneForm) otpPhoneForm.hidden = true;
  showOtpError('');
});
otpEmailForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const email = document.querySelector('#otp-email').value.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showOtpError('Please enter a valid email.');
  const button = document.querySelector('#otp-send');
  button.disabled = true;
  showOtpError('');
  try { await sendOtpCode(email); } catch (error) { showOtpError(error.message); }
  button.disabled = false;
});
document.querySelector('#otp-resend')?.addEventListener('click', async (event) => {
  event.target.disabled = true;
  showOtpError('');
  try { await sendOtpCode(otpEmail); } catch (error) { showOtpError(error.message); }
  event.target.disabled = false;
});
otpBoxes.forEach((box, index) => {
  box.addEventListener('input', () => {
    box.value = box.value.replace(/\D/g, '').slice(-1);
    if (box.value && index < otpBoxes.length - 1) otpBoxes[index + 1].focus();
  });
  box.addEventListener('keydown', (event) => {
    if (event.key === 'Backspace' && !box.value && index > 0) otpBoxes[index - 1].focus();
  });
  box.addEventListener('paste', (event) => {
    event.preventDefault();
    const digits = (event.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, 6);
    digits.split('').forEach((digit, i) => { if (otpBoxes[i]) otpBoxes[i].value = digit; });
    otpBoxes[Math.min(digits.length, 5)]?.focus();
  });
});
otpCodeForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const code = otpBoxes.map((box) => box.value).join('');
  if (!/^\d{6}$/.test(code)) return showOtpError('Enter the full 6-digit code.');
  const button = document.querySelector('#otp-verify');
  button.disabled = true;
  showOtpError('');
  try {
    await otpRequest('/api/otp/verify', { email: otpEmail, code });
    const accounts = loadAccounts();
    const name = accounts[otpEmail]?.name || nameFromEmail(otpEmail);
    otpPendingName = name;
    if (!accounts[otpEmail]) {
      accounts[otpEmail] = { name, otp: true, createdAt: new Date().toISOString() };
      localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
    }
    if (!accounts[otpEmail]?.phone && otpPhoneForm) {
      // Optional phone step: ask once, never block login.
      otpCodeForm.hidden = true;
      otpPhoneForm.hidden = false;
      document.querySelector('#otp-phone')?.focus();
    } else {
      finishOtpLogin(accounts[otpEmail]?.phone || '');
    }
  } catch (error) {
    showOtpError(error.message);
  }
  button.disabled = false;
});

otpPhoneForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  const phoneCc = document.querySelector('#otp-phone-cc')?.value || '+91';
  const phone = normalizePhone(phoneCc, document.querySelector('#otp-phone')?.value);
  if (!phone) return showOtpError(phoneError(phoneCc));
  showOtpError('');
  finishOtpLogin(phone);
});
document.querySelector('#otp-phone-skip')?.addEventListener('click', () => {
  showOtpError('');
  finishOtpLogin('');
});


// --- Dark login landing: Google / Apple / phone / email Continue ---
const authLanding = document.querySelector('#auth-landing');
const authDetail = document.querySelector('#auth-detail');
const landingError = document.querySelector('#landing-error');
function showLandingError(msg) {
  if (landingError) { landingError.textContent = msg; landingError.hidden = !msg; }
}
function showAuthLanding() {
  if (authLanding) authLanding.hidden = false;
  if (authDetail) authDetail.hidden = true;
  showLandingError('');
}
function showAuthDetail() {
  if (authLanding) authLanding.hidden = true;
  if (authDetail) authDetail.hidden = false;
}
document.querySelector('#auth-back')?.addEventListener('click', showAuthLanding);
document.querySelector('#landing-email-form')?.addEventListener('submit', (event) => {
  event.preventDefault();
  const email = document.querySelector('#landing-email').value.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return showLandingError('Please enter a valid email address.');
  }
  showLandingError('');
  document.querySelector('#auth-email').value = email;
  const otpEmailInput = document.querySelector('#otp-email');
  if (otpEmailInput) otpEmailInput.value = email;
  const exists = Boolean(loadAccounts()[email]);
  setAuthMode(exists ? 'login' : 'signup');
  showAuthDetail();
  document.querySelector(exists ? '#auth-password' : '#auth-name')?.focus();
});
document.querySelector('#apple-login')?.addEventListener('click', () => {
  showLandingError('Apple login is coming soon — it needs a paid Apple Developer account. Please use Google or email for now.');
});
document.querySelector('#phone-login')?.addEventListener('click', () => {
  showLandingError('Phone login is coming soon — SMS codes need a paid service. Please use Google or email OTP for now.');
});

let googleConfigPromise = null;
function loadGoogleConfig() {
  if (!googleConfigPromise) {
    googleConfigPromise = fetch('/api/config').then((r) => r.json()).catch(() => ({}));
  }
  return googleConfigPromise;
}
async function finishGoogleLogin(credential) {
  const data = await otpRequest('/api/auth/google', { credential });
  const email = data.email;
  const name = data.name || nameFromEmail(email);
  const accounts = loadAccounts();
  if (!accounts[email]) {
    accounts[email] = { name, google: true, emailVerified: true, createdAt: new Date().toISOString() };
    try { localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts)); } catch {}
  }
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify({
      email, name: accounts[email].name || name, phone: accounts[email].phone || '', method: 'google',
    }));
  } catch {}
  refreshAuthUI();
  closeAuth();
}
function loadGoogleScript() {
  return new Promise((resolve, reject) => {
    if (window.google?.accounts?.id) return resolve();
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = resolve;
    script.onerror = () => reject(new Error('Could not load Google sign-in. Please use email login.'));
    document.head.appendChild(script);
  });
}
document.querySelector('#google-login')?.addEventListener('click', async (event) => {
  const button = event.currentTarget;
  showLandingError('');
  button.disabled = true;
  try {
    const config = await loadGoogleConfig();
    if (!config.googleConfigured || !config.googleClientId) {
      showLandingError('Google login setup pending — the site owner still needs to add a Google Client ID. Please use email login for now.');
      return;
    }
    await loadGoogleScript();
    window.google.accounts.id.initialize({
      client_id: config.googleClientId,
      callback: async (response) => {
        try { await finishGoogleLogin(response.credential); }
        catch (error) { showLandingError(error.message || 'Google sign-in failed. Please try email login.'); }
      },
    });
    window.google.accounts.id.prompt((notification) => {
      if (notification.isNotDisplayed?.() || notification.isSkippedMoment?.()) {
        const slot = document.querySelector('#google-btn-slot');
        if (slot) {
          slot.hidden = false;
          slot.innerHTML = '';
          window.google.accounts.id.renderButton(slot, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with', width: 320 });
        }
      }
    });
  } catch (error) {
    showLandingError(error.message || 'Google sign-in failed. Please try email login.');
  } finally {
    button.disabled = false;
  }
});
showAuthLanding();

// --- Create studio tabs + Music / Code / 3D / Writing / Voice (all free) ---
const STUDIO_PANELS = ['image-panel','video-panel','music-panel','code-panel','scene-panel','writing-panel','voice-panel'];
function openStudio(id) {
  const tabs = document.querySelector('#studio-tabs');
  if (tabs) tabs.hidden = false;
  for (const pid of STUDIO_PANELS) {
    const el = document.getElementById(pid);
    if (el) el.hidden = pid !== id;
  }
  document.querySelectorAll('[data-studio]').forEach((b) => b.classList.toggle('active', b.dataset.studio === id));
  if (id === 'scene-panel') startScene();
  if (id === 'image-panel') renderGallery();
}
document.querySelector('#studio-toggle')?.addEventListener('click', () => openStudio('image-panel'));
document.querySelectorAll('[data-studio]').forEach((b) => b.addEventListener('click', () => openStudio(b.dataset.studio)));

// Music: seeded melody, play + WAV download (OfflineAudioContext)
const MUSIC_SCALES = { happy:[261.63,293.66,329.63,392,440,523.25], calm:[220,261.63,329.63,392,440], hero:[196,261.63,329.63,392,523.25,659.25], kids:[329.63,392,440,523.25,587.33,659.25] };
function melodyNotes(prompt, mood) {
  const rand = seedFrom((prompt || 'yashutra') + mood);
  const scale = MUSIC_SCALES[mood] || MUSIC_SCALES.happy;
  return Array.from({ length: 32 }, () => scale[Math.floor(rand() * scale.length)]);
}
function scheduleMelody(ctx, destination, notes, when = 0) {
  notes.forEach((freq, i) => {
    const osc = ctx.createOscillator(); const gain = ctx.createGain();
    osc.type = 'triangle'; osc.frequency.value = freq;
    const t = when + i * 0.28;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.22, t + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
    osc.connect(gain).connect(destination);
    osc.start(t); osc.stop(t + 0.28);
  });
}
document.querySelector('#music-play')?.addEventListener('click', async () => {
  const status = document.querySelector('#music-status');
  const notes = melodyNotes(document.querySelector('#music-prompt').value, document.querySelector('#music-mood').value);
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  scheduleMelody(ctx, ctx.destination, notes, ctx.currentTime + 0.05);
  status.textContent = '🎵 Playing your music…';
  setTimeout(() => { status.textContent = '✅ Done. Download WAV to keep it.'; ctx.close(); }, notes.length * 280 + 400);
});
function bufferToWav(buffer) {
  const ch = buffer.getChannelData(0); const rate = buffer.sampleRate;
  const out = new DataView(new ArrayBuffer(44 + ch.length * 2));
  const wstr = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  wstr(0,'RIFF'); out.setUint32(4, 36 + ch.length * 2, true); wstr(8,'WAVEfmt ');
  out.setUint32(16,16,true); out.setUint16(20,1,true); out.setUint16(22,1,true);
  out.setUint32(24,rate,true); out.setUint32(28,rate*2,true); out.setUint16(32,2,true); out.setUint16(34,16,true);
  wstr(36,'data'); out.setUint32(40, ch.length * 2, true);
  for (let i = 0; i < ch.length; i++) out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, ch[i])) * 32767, true);
  return new Blob([out.buffer], { type: 'audio/wav' });
}
document.querySelector('#music-download-btn')?.addEventListener('click', async () => {
  const status = document.querySelector('#music-status');
  status.textContent = '🎵 Making WAV…';
  const notes = melodyNotes(document.querySelector('#music-prompt').value, document.querySelector('#music-mood').value);
  const ctx = new OfflineAudioContext(1, 44100 * 10, 44100);
  scheduleMelody(ctx, ctx.destination, notes, 0.05);
  const blob = bufferToWav(await ctx.startRendering());
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'yashutra-music.wav'; a.click();
  status.textContent = '✅ Music downloaded.';
});

// Code maker: ask chat model for single-file HTML, preview + download
document.querySelector('#code-make')?.addEventListener('click', async () => {
  const prompt = document.querySelector('#code-prompt').value.trim();
  const status = document.querySelector('#code-status');
  if (!prompt) { status.textContent = 'Describe the app/game first.'; return; }
  status.textContent = '💻 Writing code… please wait.';
  try {
    const pickerValue = document.querySelector('#model-picker')?.value || 'gemini:gemini-3.5-flash-lite';
    const sep = pickerValue.indexOf(':');
    const provider = pickerValue.slice(0, sep); const model = pickerValue.slice(sep + 1);
    const needsOwnKey = provider === 'openai' || provider === 'anthropic';
    const apiKey = needsOwnKey ? (localStorage.getItem(`yashutra-key-${provider}`) || '') : '';
    const response = await fetch('/api/chat', { method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ provider, model, ...(apiKey ? {apiKey} : {}), messages:[{role:'user', content:`Write a complete single-file HTML page (inline CSS+JS, no external files) for: ${prompt}. Reply with ONLY one \`\`\`html code block.`}] }) });
    if (!response.ok) throw new Error('Code could not be made. Try a free Gemini model.');
    const reader = response.body.getReader(); const dec = new TextDecoder();
    let buf=''; let answer='';
    for (;;) { const {value,done}=await reader.read(); if(done)break; buf+=dec.decode(value,{stream:true});
      const events=buf.split('\n\n'); buf=events.pop()||'';
      for (const ev of events) { const line=ev.split('\n').find(x=>x.startsWith('data:')); if(!line)continue;
        const data=JSON.parse(line.slice(5).trim()); if(data.error)throw new Error(data.error); if(data.delta)answer+=data.delta; } }
    const match = answer.match(/```(?:html)?\n([\s\S]*?)```/);
    const html = (match ? match[1] : answer).trim();
    if (!/<html|<!doctype/i.test(html)) throw new Error('Model did not return runnable HTML. Try again.');
    const frame = document.querySelector('#code-preview');
    frame.srcdoc = html; frame.hidden = false;
    const out = document.querySelector('#code-output');
    out.textContent = html; out.hidden = false;
    const dl = document.querySelector('#code-download');
    dl.href = URL.createObjectURL(new Blob([html], {type:'text/html'})); dl.hidden = false;
    status.textContent = '✅ Your app is ready — preview above, download below.';
  } catch (e) { status.textContent = '❌ ' + e.message; }
});

// 3D scene: rotating wireframe shapes on canvas, drag to rotate
let sceneAngle = 0.6; let sceneTilt = 0.5; let sceneRunning = false;
function sceneVertices(shape) {
  if (shape === 'pyramid') return { v:[[-1,-1,-1],[1,-1,-1],[1,-1,1],[-1,-1,1],[0,1.2,0]], e:[[0,1],[1,2],[2,3],[3,0],[0,4],[1,4],[2,4],[3,4]] };
  if (shape === 'sphere' || shape === 'ring') {
    const v=[]; const e=[];
    for (let i=0;i<24;i++){ const a=i/24*Math.PI*2; v.push([Math.cos(a), shape==='ring'?0:Math.sin(a)*0.2, Math.sin(a)]); e.push([i,(i+1)%24]); }
    for (let i=0;i<24;i++){ const a=i/24*Math.PI*2; v.push([Math.cos(a)*0.2, Math.sin(a), Math.cos(a)*0.2]); e.push([24+i,24+(i+1)%24]); }
    return {v,e};
  }
  return { v:[[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]],
           e:[[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]] };
}
function drawScene() {
  const canvas = document.querySelector('#scene-canvas'); if (!canvas) return;
  const ctx = canvas.getContext('2d'); const W=canvas.width,H=canvas.height;
  ctx.fillStyle='#0b1026'; ctx.fillRect(0,0,W,H);
  const {v,e} = sceneVertices(document.querySelector('#scene-shape').value);
  const color = document.querySelector('#scene-color').value;
  const pts = v.map(([x,y,z])=>{
    const x1=x*Math.cos(sceneAngle)-z*Math.sin(sceneAngle), z1=x*Math.sin(sceneAngle)+z*Math.cos(sceneAngle);
    const y1=y*Math.cos(sceneTilt)-z1*Math.sin(sceneTilt), z2=y*Math.sin(sceneTilt)+z1*Math.cos(sceneTilt);
    const s=150/(2.6+z2*0.35); return [W/2+x1*s, H/2+y1*s];
  });
  ctx.strokeStyle=color; ctx.lineWidth=3; ctx.lineJoin='round';
  for (const [a,b] of e){ ctx.beginPath(); ctx.moveTo(...pts[a]); ctx.lineTo(...pts[b]); ctx.stroke(); }
  ctx.fillStyle='#fff';
  for (const [x,y] of pts){ ctx.beginPath(); ctx.arc(x,y,4,0,6.29); ctx.fill(); }
}
function startScene() {
  if (sceneRunning) return; sceneRunning = true;
  const tick = () => {
    if (document.querySelector('#scene-panel').hidden) { sceneRunning=false; return; }
    sceneAngle += 0.012; drawScene(); requestAnimationFrame(tick);
  };
  tick();
}
(() => {
  const canvas = document.querySelector('#scene-canvas'); let drag=null;
  canvas?.addEventListener('pointerdown',(e)=>{drag=[e.clientX,e.clientY];});
  canvas?.addEventListener('pointermove',(e)=>{ if(!drag)return; sceneAngle+=(e.clientX-drag[0])*0.01; sceneTilt+=(e.clientY-drag[1])*0.01; drag=[e.clientX,e.clientY]; });
  canvas?.addEventListener('pointerup',()=>{drag=null;});
  document.querySelector('#scene-download-btn')?.addEventListener('click',()=>{
    drawScene();
    const a=document.createElement('a'); a.href=canvas.toDataURL('image/png'); a.download='yashutra-3d.png'; a.click();
  });
})();

// Writing + Voice
document.querySelector('#writing-make')?.addEventListener('click', () => {
  const topic = document.querySelector('#writing-topic').value.trim() || 'a happy day';
  const type = document.querySelector('#writing-type').value;
  sendMessage(`Write a ${type} about ${topic}. Simple, beautiful language.`);
});
document.querySelector('#voice-speak')?.addEventListener('click', () => {
  const text = document.querySelector('#voice-text').value.trim();
  const status = document.querySelector('#voice-status');
  if (!text) { status.textContent='Type something first.'; return; }
  if (!('speechSynthesis' in window)) { status.textContent='Voice not supported in this browser.'; return; }
  speechSynthesis.cancel();
  speechSynthesis.speak(new SpeechSynthesisUtterance(text));
  status.textContent='🔊 Speaking…';
});
// Shared mic dictation for chat, video prompt, and voice tab.
// No language selector: auto-detect Hindi/English and automatically try the
// other language once if the first attempt hears nothing.
let activeRecognition = null;
let activeDictation = null;
function detectDictationLang(targetEl) {
  const text = targetEl?.value || '';
  if (/[\u0900-\u097F]/.test(text)) return 'hi-IN';
  if (/[A-Za-z]{2,}/.test(text)) return 'en-IN';
  try {
    const saved = localStorage.getItem('yashutra-mic-lang');
    if (saved === 'hi-IN' || saved === 'en-IN') return saved;
  } catch {}
  const browserLangs = navigator.languages?.length ? navigator.languages : [navigator.language || ''];
  for (const lang of browserLangs) {
    if (/^hi(?:-|$)/i.test(lang)) return 'hi-IN';
    if (/^en(?:-|$)/i.test(lang)) return 'en-IN';
  }
  return 'hi-IN';
}
function startDictation(targetEl, { statusEl = null, buttonEl = null } = {}) {
  const say = (msg) => { if (statusEl) statusEl.textContent = msg; };
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Rec) {
    const msg = 'Mic voice typing is not supported in this browser. Please use Chrome, or type your message.';
    say(msg);
    if (!statusEl) alert(msg);
    targetEl?.focus();
    return;
  }
  if (activeRecognition) {
    if (activeDictation) activeDictation.stopRequested = true;
    try { activeRecognition.stop(); } catch {}
    return;
  }

  const firstLang = detectDictationLang(targetEl);
  const attempts = [firstLang, firstLang === 'hi-IN' ? 'en-IN' : 'hi-IN'];
  const base = targetEl.value ? targetEl.value.trim() + ' ' : '';
  const session = { stopRequested: false };
  activeDictation = session;
  if (buttonEl) {
    buttonEl.classList.add('listening');
    buttonEl.setAttribute('aria-pressed', 'true');
  }

  const finish = () => {
    activeRecognition = null;
    if (activeDictation === session) activeDictation = null;
    if (buttonEl) {
      buttonEl.classList.remove('listening');
      buttonEl.removeAttribute('aria-pressed');
    }
    targetEl?.focus();
  };

  const attempt = (index) => {
    const lang = attempts[index];
    const rec = new Rec();
    activeRecognition = rec;
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = false;
    let gotResult = false;
    let errorCode = '';
    say('Listening… speak now / बोलिए');
    rec.onresult = (e) => {
      let text = '';
      for (const result of e.results) text += result[0].transcript;
      if (!text.trim()) return;
      gotResult = true;
      targetEl.value = base + text;
      if (targetEl === inputEl) autoResize();
      try { localStorage.setItem('yashutra-mic-lang', /[\u0900-\u097F]/.test(text) ? 'hi-IN' : lang); } catch {}
      say(targetEl.value);
    };
    rec.onerror = (e) => { errorCode = e.error || 'unknown'; };
    rec.onend = () => {
      const retryable = !gotResult && !session.stopRequested && index === 0 &&
        (!errorCode || ['no-speech', 'language-not-supported', 'network'].includes(errorCode));
      if (retryable) {
        say('Listening… speak now / बोलिए');
        attempt(1);
        return;
      }
      if (!gotResult && !session.stopRequested) {
        const msg = errorCode === 'not-allowed' || errorCode === 'service-not-allowed'
          ? 'Mic permission blocked. Allow microphone in browser settings, or type your message.'
          : 'Could not hear. Please tap mic and try again, or type your message.';
        say(msg);
        if (!statusEl && (errorCode === 'not-allowed' || errorCode === 'service-not-allowed')) alert(msg);
      }
      finish();
    };
    try {
      rec.start();
    } catch {
      if (index === 0 && !session.stopRequested) attempt(1);
      else { say('Mic could not start. Please try again.'); finish(); }
    }
  };
  attempt(0);
}
document.querySelector('#chat-mic')?.addEventListener('click', (e) => {
  startDictation(inputEl, { buttonEl: e.currentTarget });
});
document.querySelector('#video-mic')?.addEventListener('click', (e) => {
  startDictation(videoPrompt, { statusEl: videoStatus, buttonEl: e.currentTarget });
});
document.querySelector('#voice-mic')?.addEventListener('click', (e) => {
  startDictation(document.querySelector('#voice-text'), {
    statusEl: document.querySelector('#voice-status'),
    buttonEl: e.currentTarget,
  });
});

// --- ChatGPT-style sidebar: New chat / Images / Plugins / Plans / Help /
// Deep research / Settings (all working) ---
(() => {
  const $ = (id) => document.querySelector(id);
  const sidebar = $('#sidebar'), overlay = $('#sidebar-overlay');
  const isMobile = () => window.matchMedia('(max-width: 899px)').matches;
  function openSidebar() {
    if (isMobile()) { document.body.classList.add('sidebar-open'); overlay.hidden = false; }
    else document.body.classList.remove('sidebar-collapsed');
  }
  function closeSidebar() {
    document.body.classList.remove('sidebar-open'); overlay.hidden = true;
    if (!isMobile()) document.body.classList.add('sidebar-collapsed');
  }
  function closeMobileSidebar() { if (isMobile()) closeSidebar(); }
  $('#sidebar-open')?.addEventListener('click', openSidebar);
  $('#sidebar-close')?.addEventListener('click', closeSidebar);
  overlay?.addEventListener('click', closeSidebar);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeMobileSidebar(); closeModal(); } });

  function startNewChat(projectId = activeProjectId) {
    newConversation(projectId);
    renderConversation();
    closeMobileSidebar(); inputEl.focus();
  }
  $('#sb-new')?.addEventListener('click', () => startNewChat(activeProjectId));

  // Projects + Recent chats (saved automatically in localStorage)
  function renderProjectsAndRecent() {
    const projectList = $('#project-list'), recentList = $('#recent-list');
    if (!projectList || !recentList) return;
    projectList.replaceChildren();
    if (!projects.length) {
      const empty = document.createElement('div');
      empty.className = 'sidebar-empty'; empty.textContent = 'No projects yet';
      projectList.append(empty);
    }
    for (const project of projects) {
      const count = chats.filter((c) => c.projectId === project.id).length;
      const row = document.createElement('div');
      row.className = `sidebar-row${project.id === activeProjectId ? ' active' : ''}`;
      const main = document.createElement('button');
      main.type = 'button'; main.className = 'sidebar-row-main';
      main.title = `Open project ${project.name}`;
      const label = document.createElement('span');
      label.className = 'sidebar-row-title'; label.textContent = `📁 ${project.name}`;
      const meta = document.createElement('span');
      meta.className = 'sidebar-row-meta'; meta.textContent = `${count} chat${count === 1 ? '' : 's'}`;
      main.append(label, meta);
      main.addEventListener('click', () => {
        activeProjectId = activeProjectId === project.id ? null : project.id;
        persistChats(); renderProjectsAndRecent();
      });
      const add = document.createElement('button');
      add.type = 'button'; add.className = 'sidebar-row-btn'; add.textContent = '+';
      add.title = `New chat in ${project.name}`; add.setAttribute('aria-label', add.title);
      add.addEventListener('click', () => startNewChat(project.id));
      const del = document.createElement('button');
      del.type = 'button'; del.className = 'sidebar-row-btn'; del.textContent = '×';
      del.title = `Delete project ${project.name}`; del.setAttribute('aria-label', del.title);
      del.addEventListener('click', () => {
        if (!confirm(`Delete project “${project.name}”? Its chats will stay in Recent chats.`)) return;
        deleteProject(project.id);
      });
      row.append(main, add, del);
      projectList.append(row);
    }

    const activeProject = projects.find((p) => p.id === activeProjectId);
    const recentTitle = $('#recent-title'), recentAll = $('#recent-all');
    if (recentTitle) recentTitle.textContent = activeProject ? `${activeProject.name} chats` : 'Recent chats';
    if (recentAll) recentAll.hidden = !activeProject;
    const visible = chats
      .filter((c) => !activeProjectId || c.projectId === activeProjectId)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .slice(0, 30);
    recentList.replaceChildren();
    if (!visible.length) {
      const empty = document.createElement('div');
      empty.className = 'sidebar-empty';
      empty.textContent = activeProject ? 'No chats in this project yet' : 'No recent chats yet';
      recentList.append(empty);
    }
    for (const chat of visible) {
      const row = document.createElement('div');
      row.className = `sidebar-row${chat.id === activeChatId ? ' active' : ''}`;
      const main = document.createElement('button');
      main.type = 'button'; main.className = 'sidebar-row-main'; main.title = chat.title;
      const label = document.createElement('span');
      label.className = 'sidebar-row-title'; label.textContent = chat.title;
      const meta = document.createElement('span');
      meta.className = 'sidebar-row-meta';
      meta.textContent = chat.updatedAt ? new Date(chat.updatedAt).toLocaleDateString() : '';
      main.append(label, meta);
      main.addEventListener('click', () => {
        if (openConversation(chat.id)) {
          renderConversation();
          closeMobileSidebar(); inputEl.focus();
        }
      });
      const del = document.createElement('button');
      del.type = 'button'; del.className = 'sidebar-row-btn'; del.textContent = '×';
      del.title = `Delete chat ${chat.title}`; del.setAttribute('aria-label', del.title);
      del.addEventListener('click', () => {
        if (!confirm(`Delete chat “${chat.title}”?`)) return;
        if (deleteConversation(chat.id)) renderConversation();
      });
      row.append(main, del);
      recentList.append(row);
    }
  }
  onChatsChanged = renderProjectsAndRecent;
  renderProjectsAndRecent();
  $('#project-new')?.addEventListener('click', () => {
    const name = prompt('Project name');
    if (!name?.trim()) return;
    const project = createProject(name);
    if (project) startNewChat(project.id);
  });
  $('#recent-all')?.addEventListener('click', () => {
    activeProjectId = null; persistChats(); renderProjectsAndRecent();
  });
  $('#sb-images')?.addEventListener('click', () => { openStudio('image-panel'); closeMobileSidebar(); $('#image-panel')?.scrollIntoView({behavior:'smooth'}); $('#image-prompt')?.focus(); });
  $('#sb-login')?.addEventListener('click', () => {
    if (currentSession()?.name) { closeMobileSidebar(); inputEl.focus(); return; }
    showAuthLanding(); authScreen.hidden = false;
  });

  // Modal pages
  const modal = $('#app-modal'), modalTitle = $('#app-modal-title');
  const PAGES = { plugins:['Plugins','modal-plugins'], plans:['See plans and pricing','modal-plans'], help:['Help','modal-help'], settings:['Settings','modal-settings'] };
  function openModal(key) {
    const [title, id] = PAGES[key]; modalTitle.textContent = title;
    for (const [, pid] of Object.values(PAGES)) document.getElementById(pid).hidden = pid !== id;
    if (key === 'settings') syncSettings();
    if (key === 'plugins') renderPlugins();
    modal.hidden = false; closeMobileSidebar();
  }
  function closeModal() { if (modal) modal.hidden = true; }
  window.closeModal = closeModal;
  $('#app-modal-close')?.addEventListener('click', closeModal);
  modal?.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
  document.querySelectorAll('[data-close-modal]').forEach(b=>b.addEventListener('click',closeModal));
  $('#sb-plugins')?.addEventListener('click', () => openModal('plugins'));
  $('#sb-plans')?.addEventListener('click', () => openModal('plans'));
  $('#sb-help')?.addEventListener('click', () => openModal('help'));
  $('#sb-settings')?.addEventListener('click', () => openModal('settings'));
  $('#plans-keys')?.addEventListener('click', () => { closeModal(); const k=$('#keys-panel'); if(k){k.hidden=false;k.scrollIntoView({behavior:'smooth'});} });

  // Plugins: real tools, toggle saved, Open jumps to tool
  const PLUGINS = [
    ['image','🖼️ Images','Create photo, 2D, 3D, anime pictures','image-panel'],
    ['video','🎬 Video','Trending templates, voiceover, up to 3 min','video-panel'],
    ['music','🎵 Music','Melody maker + WAV download','music-panel'],
    ['code','💻 Code','Write runnable web apps/games','code-panel'],
    ['scene','🧊 3D','Rotating 3D shapes','scene-panel'],
    ['writing','✍️ Writing','Poem, story, essay, letter','writing-panel'],
    ['voice','🎤 Voice','Read aloud + microphone','voice-panel'],
    ['models','🤖 Models','Free Gemini/FreeAI + paid GPT/Claude','model-bar'],
  ];
  function pluginState() { try { return JSON.parse(localStorage.getItem('yashutra-plugins')||'{}'); } catch { return {}; } }
  function applyPlugins() {
    const st = pluginState();
    for (const [key,,,panel] of PLUGINS) {
      const on = st[key] !== false;
      document.querySelectorAll(`[data-studio="${panel}"]`).forEach(b=>b.style.display=on?'':'none');
      if (key==='image') { const b=$('#image-toggle'); if(b)b.style.display=on?'':'none'; }
      if (key==='video') { const b=$('#video-toggle'); if(b)b.style.display=on?'':'none'; }
      if (key==='models') { const b=document.querySelector('.model-bar'); if(b)b.style.display=on?'':'none'; }
      if (!on) { const el=document.getElementById(panel); if(el) el.hidden=true; }
    }
  }
  function renderPlugins() {
    const list = $('#plugin-list'); if (!list) return;
    const st = pluginState(); list.replaceChildren();
    for (const [key,name,desc,panel] of PLUGINS) {
      const on = st[key] !== false;
      const row = document.createElement('div'); row.className='plugin-row';
      row.innerHTML = `<div><strong></strong><span></span></div>`;
      row.querySelector('strong').textContent=name; row.querySelector('span').textContent=desc;
      const toggle=document.createElement('button'); toggle.type='button'; toggle.textContent=on?'On':'Off'; toggle.className=on?'on':'';
      toggle.setAttribute('aria-pressed', String(on));
      toggle.addEventListener('click',()=>{ const s=pluginState(); s[key]=!on; try{localStorage.setItem('yashutra-plugins',JSON.stringify(s));}catch{} applyPlugins(); renderPlugins(); });
      const open=document.createElement('button'); open.type='button'; open.textContent='Open';
      open.addEventListener('click',()=>{ closeModal();
        if (panel==='model-bar') { document.querySelector('.model-bar')?.scrollIntoView({behavior:'smooth'}); $('#model-picker')?.focus(); }
        else { openStudio(panel); document.getElementById(panel)?.scrollIntoView({behavior:'smooth'}); }
      });
      row.append(toggle,open); list.append(row);
    }
  }
  applyPlugins();

  // Deep research mode
  const researchBtn=$('#sb-research'), researchState=$('#sb-research-state'), chip=$('#research-chip');
  function syncResearch() {
    let on=false; try{on=localStorage.getItem('yashutra-deep-research')==='1';}catch{}
    researchBtn?.classList.toggle('active',on);
    researchBtn?.setAttribute('aria-pressed',String(on));
    if(researchState) researchState.textContent=on?'On':'Off';
    if(chip) chip.hidden=!on;
    inputEl.placeholder=on?'Ask a deep research question…':'Message your assistant…';
  }
  function setResearch(on){ try{localStorage.setItem('yashutra-deep-research',on?'1':'0');}catch{} syncResearch(); }
  researchBtn?.addEventListener('click',()=>{ let on=false; try{on=localStorage.getItem('yashutra-deep-research')==='1';}catch{} setResearch(!on); closeMobileSidebar(); inputEl.focus(); });
  $('#research-off')?.addEventListener('click',()=>setResearch(false));
  syncResearch();

  // Settings
  function syncSettings() {
    const t=$('#settings-theme'); if(t)t.value=document.documentElement.dataset.theme==='dark'?'dark':'light';
    const sm=$('#settings-model'), mp=$('#model-picker');
    if(sm&&mp){ if(!sm.options.length) sm.innerHTML=mp.innerHTML; sm.value=mp.value; }
    const sv=$('#settings-voice'), vv=$('#video-voice');
    if(sv){ try{sv.value=localStorage.getItem('yashutra-voice-lang')||vv?.value||'en-IN';}catch{sv.value=vv?.value||'en-IN';} }
  }
  $('#settings-theme')?.addEventListener('change',(e)=>applyTheme(e.target.value));
  $('#settings-model')?.addEventListener('change',(e)=>{ const mp=$('#model-picker'); if(mp){mp.value=e.target.value; mp.dispatchEvent(new Event('change'));} });
  $('#settings-voice')?.addEventListener('change',(e)=>{
    try{localStorage.setItem('yashutra-voice-lang',e.target.value);}catch{}
    const vv=$('#video-voice'); if(vv && [...vv.options].some(o=>o.value===e.target.value)) vv.value=e.target.value;
    const st=$('#settings-status'); if(st)st.textContent='Voice saved ✅';
  });
  $('#settings-clear-chat')?.addEventListener('click',()=>{ if(activeChatId) deleteConversation(activeChatId); else { history=[]; persistChats(); } renderConversation(); const st=$('#settings-status'); if(st)st.textContent='Current chat cleared ✅'; });
  $('#settings-clear-data')?.addEventListener('click',()=>{
    if(!confirm('Clear chats, projects, picture gallery and saved paid-model keys from this browser?'))return;
    clearAllConversations();
    for(const k of ['yashutra-images-v1','yashutra-key-openai','yashutra-key-anthropic']) try{localStorage.removeItem(k);}catch{}
    renderGallery(); renderConversation();
    const st=$('#settings-status'); if(st)st.textContent='Browser data cleared ✅';
  });
  refreshAuthUI();
})();
