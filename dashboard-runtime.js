'use strict';

(function (global) {
  const DETAIL_KEYS = {
    'payment-error': 'paymentError',
    'sync-failed': 'syncFailed',
    trial: 'trial',
    active: 'active',
    disabled: 'disabled',
  };

  function isStatic() {
    return global.DashboardAuth?.isStatic?.() === true
      || document.documentElement.dataset.dashboardMode === 'static';
  }

  function withoutSalons(section) {
    if (!section) return section;
    const { salons, ...rest } = section;
    return rest;
  }

  function shapeSnapshot(full, detail) {
    if (!full) return null;
    if (detail === 'payment-error') {
      return {
        ...full,
        syncFailed: withoutSalons(full.syncFailed),
        trial: withoutSalons(full.trial),
        active: withoutSalons(full.active),
        disabled: withoutSalons(full.disabled),
      };
    }
    if (detail === 'sync-failed') {
      return {
        ...full,
        paymentError: withoutSalons(full.paymentError),
        trial: withoutSalons(full.trial),
        active: withoutSalons(full.active),
        disabled: withoutSalons(full.disabled),
      };
    }
    if (detail === 'trial') {
      return {
        ...full,
        paymentError: withoutSalons(full.paymentError),
        syncFailed: withoutSalons(full.syncFailed),
        active: withoutSalons(full.active),
        disabled: withoutSalons(full.disabled),
      };
    }
    if (detail === 'active') {
      return {
        ...full,
        paymentError: withoutSalons(full.paymentError),
        syncFailed: withoutSalons(full.syncFailed),
        trial: withoutSalons(full.trial),
        disabled: withoutSalons(full.disabled),
      };
    }
    if (detail === 'disabled') {
      return {
        ...full,
        paymentError: withoutSalons(full.paymentError),
        syncFailed: withoutSalons(full.syncFailed),
        trial: withoutSalons(full.trial),
        active: withoutSalons(full.active),
      };
    }
    return {
      ...full,
      paymentError: withoutSalons(full.paymentError),
      syncFailed: withoutSalons(full.syncFailed),
      trial: withoutSalons(full.trial),
      active: withoutSalons(full.active),
      disabled: withoutSalons(full.disabled),
    };
  }

  function detailFromApiPath(pathname) {
    if (pathname === '/api/snapshot' || pathname === '/api/refresh') return null;
    const match = pathname.match(/^\/api\/([^/]+)\/(snapshot|refresh)$/);
    return match ? match[1] : null;
  }

  async function fetchLocalJson(url, { method = 'GET' } = {}) {
    const response = await fetch(url, method === 'GET' ? undefined : { method });
    if (!response.ok) throw new Error('Источник недоступен');
    return response.json();
  }

  let fullCache;

  async function loadStaticFull() {
    if (fullCache) return fullCache;
    fullCache = await global.DashboardAuth.decryptJson('./data/full.enc');
    return fullCache;
  }

  function hasDetail(data, detail) {
    if (!data) return false;
    if (detail == null) return true;
    const key = DETAIL_KEYS[detail];
    return Boolean(key ? data[key] : data);
  }

  async function loadSnapshot(detail, { preferCache = true } = {}) {
    if (isStatic()) {
      await global.DashboardAuth.ensureUnlocked();
      return { data: shapeSnapshot(await loadStaticFull(), detail), updated: false };
    }

    if (detail == null) {
      if (preferCache) {
        try {
          const cached = await fetch('/api/snapshot');
          if (cached.ok) {
            const data = await cached.json();
            if (data) return { data, updated: false };
          }
        } catch {
          // fall through
        }
      }
      return { data: await fetchLocalJson('/api/refresh', { method: 'POST' }), updated: true };
    }

    const base = `/api/${detail}`;
    if (preferCache) {
      try {
        const cached = await fetch(`${base}/snapshot`);
        if (cached.ok) {
          const data = await cached.json();
          if (hasDetail(data, detail)) return { data, updated: false };
        }
      } catch {
        // fall through
      }
    }
    return { data: await fetchLocalJson(`${base}/refresh`, { method: 'POST' }), updated: true };
  }

  async function loadRefusals() {
    if (!isStatic()) {
      return fetchLocalJson('/accounting-disabled-refusals.json');
    }
    await global.DashboardAuth.ensureUnlocked();
    return global.DashboardAuth.decryptJson('./data/disabled-refusals.enc');
  }

  function prepareStaticUi() {
    if (!isStatic()) return;
    for (const button of document.querySelectorAll('#refresh')) {
      button.hidden = true;
      button.disabled = true;
    }
    const openLive = document.getElementById('open-live');
    if (openLive) openLive.hidden = true;
  }

  function formatSnapshotStamp(iso) {
    if (!iso) return '';
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('ru-RU', {
        day: 'numeric', month: 'long', year: 'numeric',
        hour: '2-digit', minute: '2-digit',
        hourCycle: 'h23', timeZone: 'Europe/Moscow',
      }).formatToParts(new Date(iso))
        .filter(part => part.type !== 'literal')
        .map(part => [part.type, part.value]),
    );
    return `Срез от ${parts.day} ${parts.month} ${parts.year} года, ${parts.hour}:${parts.minute} МСК`;
  }

  function showStaticStamp(data) {
    if (!isStatic()) return;
    const status = document.getElementById('refresh-status');
    if (status && data?.snapshot) {
      status.textContent = formatSnapshotStamp(data.snapshot);
      status.removeAttribute('data-error');
    }
  }

  global.DashboardRuntime = {
    isStatic,
    loadSnapshot,
    loadRefusals,
    prepareStaticUi,
    showStaticStamp,
    detailFromApiPath,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', prepareStaticUi, { once: true });
  } else {
    prepareStaticUi();
  }
})(window);
