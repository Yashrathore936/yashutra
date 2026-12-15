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
let assistantName = 'Yashutra';
let history = loadHistory();
let sending = false;

function loadHistory() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(parsed)
      ? parsed.filter(
          (m) => m && ['user', 'assistant'].includes(m.role) && typeof m.content === 'string',
        )
      : [];
  } catch {
    return [];
  }
}

function saveHistory() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(history.slice(-30)));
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
  welcomeEl?.remove();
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

function renderHistory() {
  if (!history.length) return;
  for (const message of history) addMessage(message.role, message.content);
}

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

  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: history.slice(-30) }),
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
  history = [];
  saveHistory();
  messagesEl.replaceChildren();
  location.reload();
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
