'use strict';
// Yashutra admin (browser-local). Admin password stored only as a
// salted SHA-256 hash in localStorage; never plaintext, never sent.
const ADMIN_KEY = 'yashutra-admin-v1';
const ADMIN_SESSION = 'yashutra-admin-session-v1';
const ACCOUNTS_KEY = 'yashutra-accounts-v1';

const authEl = document.querySelector('#admin-auth');
const dashEl = document.querySelector('#admin-dashboard');
const formEl = document.querySelector('#admin-form');
const errorEl = document.querySelector('#admin-error');
const logoutEl = document.querySelector('#admin-logout');

function loadAdmin() {
  try { return JSON.parse(localStorage.getItem(ADMIN_KEY) || 'null'); } catch { return null; }
}
async function hashPassword(salt, password) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${password}`));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function showError(msg) { errorEl.textContent = msg; errorEl.hidden = false; }

function setupMode() {
  const first = !loadAdmin();
  document.querySelector('#admin-auth-title').textContent = first ? 'Set admin password' : 'Admin login';
  document.querySelector('#admin-auth-sub').textContent = first
    ? 'First visit: create the owner password for this browser.'
    : 'Enter your admin password.';
  document.querySelector('#admin-confirm-field').hidden = !first;
  document.querySelector('#admin-submit').textContent = first ? 'Set password & enter' : 'Log in';
  document.querySelector('#admin-password').autocomplete = first ? 'new-password' : 'current-password';
}

function loadUsers() {
  let accounts = {};
  try { accounts = JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || '{}') || {}; } catch {}
  return Object.entries(accounts).map(([email, a]) => ({
    name: a?.name || '—', email, phone: a?.phone || '—', createdAt: a?.createdAt || null,
  }));
}

function renderUsers() {
  const users = loadUsers();
  document.querySelector('#stat-users').textContent = String(users.length);
  const body = document.querySelector('#users-body');
  body.replaceChildren();
  for (const u of users) {
    const tr = document.createElement('tr');
    for (const value of [u.name, u.email, u.phone, u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '—']) {
      const td = document.createElement('td');
      td.textContent = value;
      tr.append(td);
    }
    body.append(tr);
  }
  document.querySelector('#users-empty').hidden = users.length > 0;
}

async function checkHealth() {
  const detail = document.querySelector('#health-detail');
  try {
    const [health, config] = await Promise.all([
      fetch('/healthz').then((r) => r.json()),
      fetch('/api/config').then((r) => r.json()),
    ]);
    document.querySelector('#stat-health').textContent = health.ok ? '✅ Live' : '⚠️ Issue';
    document.querySelector('#stat-model').textContent = config.model || '—';
    detail.textContent = `Site OK · Assistant: ${config.assistantName || 'Yashutra'} · Model: ${config.model || '—'} · AI key configured: ${config.providerConfigured ? 'yes' : 'no — add AI_API_KEY in Vercel panel'}`;
  } catch {
    document.querySelector('#stat-health').textContent = '❌ Down';
    detail.textContent = 'Could not reach the site check. Try again.';
  }
}

function enterDashboard() {
  authEl.hidden = true;
  dashEl.hidden = false;
  logoutEl.hidden = false;
  renderUsers();
  checkHealth();
}

formEl.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorEl.hidden = true;
  const password = document.querySelector('#admin-password').value;
  if (password.length < 6) return showError('Password must be at least 6 characters.');
  const admin = loadAdmin();
  try {
    if (!admin) {
      if (password !== document.querySelector('#admin-confirm').value) {
        return showError('Passwords do not match. Try again.');
      }
      const salt = [...crypto.getRandomValues(new Uint8Array(16))]
        .map((b) => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem(ADMIN_KEY, JSON.stringify({
        salt, hash: await hashPassword(salt, password), createdAt: new Date().toISOString(),
      }));
    } else if ((await hashPassword(admin.salt, password)) !== admin.hash) {
      return showError('Wrong admin password.');
    }
  } catch { return showError('Something went wrong. Please try again.'); }
  document.querySelector('#admin-password').value = '';
  document.querySelector('#admin-confirm').value = '';
  try { sessionStorage.setItem(ADMIN_SESSION, '1'); } catch {}
  enterDashboard();
});

logoutEl.addEventListener('click', () => {
  try { sessionStorage.removeItem(ADMIN_SESSION); } catch {}
  dashEl.hidden = true;
  logoutEl.hidden = true;
  authEl.hidden = false;
  setupMode();
});

document.querySelector('#health-refresh').addEventListener('click', checkHealth);
document.querySelector('#clear-data').addEventListener('click', () => {
  if (!confirm('Clear users, login session and chats saved in this browser? This cannot be undone.')) return;
  for (const key of [ACCOUNTS_KEY, 'yashutra-session-v1', 'yashutra-history-v1']) {
    try { localStorage.removeItem(key); } catch {}
  }
  renderUsers();
  alert('Local data cleared. Your admin password was kept.');
});

setupMode();
try { if (sessionStorage.getItem(ADMIN_SESSION) === '1' && loadAdmin()) enterDashboard(); } catch {}
