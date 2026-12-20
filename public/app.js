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
      body: JSON.stringify({ messages: history.slice(-30), provider, model, ...(apiKey ? { apiKey } : {}) }),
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

async function makeVideo() {
  const prompt = videoPrompt.value.trim() || 'A beautiful Yashutra video';
  const theme = VIDEO_THEMES[videoStyle.value] || VIDEO_THEMES.sunset;
  const rand = seedFrom(prompt + videoStyle.value);
  const particles = Array.from({ length: 90 }, () => ({
    x: rand(), y: rand(), r: 1 + rand() * 3, speed: 0.02 + rand() * 0.08, drift: rand() * 6.28,
  }));
  const ctx = videoCanvas.getContext('2d');
  const W = videoCanvas.width, H = videoCanvas.height;
  const duration = 6000;
  videoMake.disabled = true;
  videoDownload.hidden = true;
  videoStatus.textContent = 'Creating your video…';

  let recorder = null;
  const chunks = [];
  if (window.MediaRecorder && videoCanvas.captureStream) {
    recorder = new MediaRecorder(videoCanvas.captureStream(30), { mimeType: 'video/webm' });
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.start();
  }

  const start = performance.now();
  await new Promise((resolve) => {
    function frame(now) {
      const t = Math.min((now - start) / duration, 1);
      const grad = ctx.createLinearGradient(0, H, 0, 0);
      grad.addColorStop(0, theme[0]); grad.addColorStop(0.55, theme[1]); grad.addColorStop(1, theme[2]);
      ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
      // Rising sun/moon orb
      const orbY = H * 0.85 - t * H * 0.45;
      const orb = ctx.createRadialGradient(W / 2, orbY, 5, W / 2, orbY, 130);
      orb.addColorStop(0, theme[3]); orb.addColorStop(1, 'transparent');
      ctx.fillStyle = orb; ctx.beginPath(); ctx.arc(W / 2, orbY, 130, 0, 6.29); ctx.fill();
      ctx.fillStyle = theme[3]; ctx.beginPath(); ctx.arc(W / 2, orbY, 42, 0, 6.29); ctx.fill();
      // Rolling hills
      for (let layer = 0; layer < 3; layer++) {
        ctx.fillStyle = `rgba(0,0,0,${0.14 + layer * 0.13})`;
        ctx.beginPath(); ctx.moveTo(0, H);
        for (let x = 0; x <= W; x += 16) {
          ctx.lineTo(x, H * (0.72 + layer * 0.09) + Math.sin(x / 90 + layer * 2 + t * 2) * 14);
        }
        ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
      }
      // Particles
      ctx.fillStyle = theme[3];
      for (const p of particles) {
        const y = ((p.y - t * p.speed) % 1 + 1) % 1;
        const x = p.x + Math.sin(t * 6 + p.drift) * 0.012;
        ctx.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(t * 9 + p.drift));
        ctx.beginPath(); ctx.arc(x * W, y * H, p.r, 0, 6.29); ctx.fill();
      }
      ctx.globalAlpha = 1;
      // Title text fades/slides in
      const alpha = Math.min(t * 3, 1);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 12;
      ctx.font = '700 34px Inter, system-ui, sans-serif';
      const lines = wrapText(ctx, prompt, W - 110);
      lines.forEach((line, i) => ctx.fillText(line, W / 2, H * 0.30 + i * 42 + (1 - alpha) * 18));
      ctx.font = '600 16px Inter, system-ui, sans-serif';
      ctx.fillText('✦ Made with Yashutra', W / 2, H - 26);
      ctx.shadowBlur = 0; ctx.globalAlpha = 1;
      if (t < 1) requestAnimationFrame(frame); else resolve();
    }
    requestAnimationFrame(frame);
  });

  if (recorder) {
    await new Promise((resolve) => { recorder.onstop = resolve; recorder.stop(); });
    const blob = new Blob(chunks, { type: 'video/webm' });
    videoDownload.href = URL.createObjectURL(blob);
    videoDownload.hidden = false;
    videoStatus.textContent = 'Your video is ready — download it below.';
  } else {
    videoStatus.textContent = 'Video download is not supported in this browser, but you can watch the animation above.';
  }
  videoMake.disabled = false;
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
  } else {
    userChip.hidden = true;
    logoutBtn.hidden = true;
    authOpen.hidden = false;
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
