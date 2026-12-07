'use strict';

(function () {
  try {
    if (localStorage.getItem('accounting:theme') === 'dark') {
      document.documentElement.dataset.theme = 'dark';
    }
  } catch {
    // Theme remains light when storage is unavailable.
  }
})();

(function (global) {
  const STORAGE_KEY = 'accounting-dashboard-crypto-v2';
  const ITERATIONS = 310000;

  function isStatic() {
    return document.documentElement.dataset.dashboardMode === 'static';
  }

  function assetUrl(relativePath) {
    return new URL(relativePath, document.baseURI).href;
  }

  function bytesToBase64(bytes) {
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
  }

  function base64ToBytes(value) {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  async function loadCryptoMeta() {
    const response = await fetch(assetUrl('./data/crypto.json'), { cache: 'no-store' });
    if (!response.ok) throw new Error('crypto meta unavailable');
    return response.json();
  }

  async function deriveKey(password, saltBytes, iterations, usages) {
    const material = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(password),
      'PBKDF2',
      false,
      ['deriveKey'],
    );
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
      material,
      { name: 'AES-GCM', length: 256 },
      false,
      usages,
    );
  }

  async function decryptBytes(key, payload) {
    const iv = base64ToBytes(payload.iv);
    const cipher = base64ToBytes(payload.ciphertext);
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher));
  }

  async function decryptPayload(key, payload) {
    return new TextDecoder().decode(await decryptBytes(key, payload));
  }

  function readSession() {
    try {
      return JSON.parse(sessionStorage.getItem(STORAGE_KEY) || 'null');
    } catch {
      return null;
    }
  }

  function writeSession(session) {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  }

  function clearSession() {
    sessionStorage.removeItem(STORAGE_KEY);
  }

  let unlockPromise;
  let cachedKey;
  let cachedMeta;

  function metaFingerprint(meta) {
    return meta.createdAt || meta.fingerprint || '';
  }

  async function importDataKey(rawBase64) {
    return crypto.subtle.importKey(
      'raw',
      base64ToBytes(rawBase64),
      { name: 'AES-GCM' },
      false,
      ['decrypt'],
    );
  }

  async function verifyDataKey(key, meta) {
    const response = await fetch(assetUrl(meta.verifier), { cache: 'no-store' });
    if (!response.ok) throw new Error('verifier unavailable');
    const payload = await response.json();
    const data = JSON.parse(await decryptPayload(key, payload));
    if (data?.ok !== true) throw new Error('invalid verifier');
    return data;
  }

  async function unwrapDataKey(password, slot, iterations) {
    const kek = await deriveKey(password, base64ToBytes(slot.salt), iterations, ['decrypt']);
    const raw = await decryptBytes(kek, slot.wrapped);
    if (raw.byteLength !== 32) throw new Error('invalid wrapped key');
    return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, true, ['decrypt']);
  }

  async function unlockWithPassword(password) {
    const meta = cachedMeta || await loadCryptoMeta();
    cachedMeta = meta;
    const iterations = meta.iterations || ITERATIONS;
    const slots = Array.isArray(meta.slots) ? meta.slots : [];
    if (!slots.length) throw new Error('no password slots');

    let dataKey;
    let slotId;
    for (const slot of slots) {
      try {
        dataKey = await unwrapDataKey(password, slot, iterations);
        slotId = slot.id;
        break;
      } catch {
        // try next slot
      }
    }
    if (!dataKey) throw new Error('invalid password');

    await verifyDataKey(dataKey, meta);
    writeSession({
      v: 2,
      fingerprint: metaFingerprint(meta),
      slotId,
      key: bytesToBase64(new Uint8Array(await crypto.subtle.exportKey('raw', dataKey))),
    });
    cachedKey = dataKey;
    return dataKey;
  }

  function ensureOverlayStyles() {
    if (document.getElementById('dashboard-auth-styles')) return;
    const style = document.createElement('style');
    style.id = 'dashboard-auth-styles';
    style.textContent = `
      #dashboard-auth-gate {
        position: fixed; inset: 0; z-index: 9999;
        display: grid; place-items: center;
        background: var(--page); color: var(--ink);
        font: 1rem / 1.5 "Avenir Next", "Segoe UI", sans-serif;
        padding: 1.5rem;
      }
      #dashboard-auth-gate[hidden] { display: none !important; }
      #dashboard-auth-gate form {
        width: min(24rem, 100%);
        padding: 1.5rem;
        border: 1px solid var(--rule);
        border-radius: 0.5rem;
        background: var(--surface);
      }
      #dashboard-auth-gate h1 {
        margin: 0 0 0.5rem;
        color: var(--accent);
        font: 600 1.5rem / 1.2 Georgia, serif;
      }
      #dashboard-auth-gate p { margin: 0 0 1rem; color: var(--muted); font-size: 0.875rem; }
      #dashboard-auth-gate label { display: block; margin-bottom: 0.35rem; font-size: 0.875rem; }
      #dashboard-auth-gate input {
        width: 100%; box-sizing: border-box;
        margin-bottom: 0.75rem; padding: 0.65rem 0.75rem;
        border: 1px solid var(--rule); border-radius: 0.35rem;
        font: inherit;
      }
      #dashboard-auth-gate button {
        width: 100%; padding: 0.7rem 1rem;
        border: 1px solid var(--accent); border-radius: 0.35rem;
        background: var(--accent); color: var(--surface);
        font: 600 0.875rem / 1.4 "Avenir Next", "Segoe UI", sans-serif;
        cursor: pointer;
      }
      #dashboard-auth-gate button:disabled { cursor: progress; opacity: 0.8; }
      #dashboard-auth-error { min-height: 1.25rem; margin: 0.5rem 0 0; color: var(--decrease); font-size: 0.8125rem; }
    `;
    document.head.append(style);
  }

  function showGate() {
    ensureOverlayStyles();
    let gate = document.getElementById('dashboard-auth-gate');
    if (gate) {
      gate.hidden = false;
      return gate;
    }
    gate = document.createElement('div');
    gate.id = 'dashboard-auth-gate';
    gate.innerHTML = `
      <form novalidate>
        <h1>Аккаунтинг</h1>
        <p>Введите один из выданных паролей. После входа он хранится только в этой вкладке.</p>
        <label for="dashboard-auth-password">Пароль</label>
        <input id="dashboard-auth-password" name="password" type="password" autocomplete="current-password" required>
        <button type="submit">Открыть</button>
        <p id="dashboard-auth-error" role="status"></p>
      </form>
    `;
    document.body.append(gate);
    return gate;
  }

  function hideGate() {
    const gate = document.getElementById('dashboard-auth-gate');
    if (gate) gate.hidden = true;
  }

  async function ensureUnlocked() {
    if (!isStatic()) return null;
    if (cachedKey) return cachedKey;
    if (unlockPromise) return unlockPromise;

    unlockPromise = (async () => {
      cachedMeta = await loadCryptoMeta();
      const session = readSession();
      if (session?.v === 2 && session.key && session.fingerprint === metaFingerprint(cachedMeta)) {
        try {
          const key = await importDataKey(session.key);
          await verifyDataKey(key, cachedMeta);
          cachedKey = key;
          hideGate();
          return key;
        } catch {
          clearSession();
        }
      } else if (session) {
        clearSession();
      }

      const gate = showGate();
      const form = gate.querySelector('form');
      const input = gate.querySelector('#dashboard-auth-password');
      const error = gate.querySelector('#dashboard-auth-error');
      const button = gate.querySelector('button');

      return new Promise((resolve) => {
        form.addEventListener('submit', async (event) => {
          event.preventDefault();
          error.textContent = '';
          button.disabled = true;
          try {
            const key = await unlockWithPassword(input.value);
            hideGate();
            resolve(key);
          } catch {
            clearSession();
            cachedKey = undefined;
            error.textContent = 'Неверный пароль или повреждённый снимок.';
            button.disabled = false;
            input.select();
          }
        });
        input.focus();
      });
    })().finally(() => {
      unlockPromise = undefined;
    });

    return unlockPromise;
  }

  async function decryptJson(relativePath) {
    const key = await ensureUnlocked();
    const response = await fetch(assetUrl(relativePath), { cache: 'no-store' });
    if (!response.ok) throw new Error('encrypted payload unavailable');
    const payload = await response.json();
    return JSON.parse(await decryptPayload(key, payload));
  }

  global.DashboardAuth = {
    isStatic,
    ensureUnlocked,
    decryptJson,
    clearSession,
    iterations: ITERATIONS,
    bytesToBase64,
    base64ToBytes,
  };
})(window);
