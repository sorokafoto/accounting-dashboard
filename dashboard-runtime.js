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

  const integer = new Intl.NumberFormat('ru-RU');
  const percent = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
  const moscowStamp = new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric', month: 'long', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Moscow',
  });

  function formatCount(value) {
    return value == null || value === '' || !Number.isFinite(Number(value)) ? '—' : integer.format(value);
  }

  function formatShare(numerator, denominator) {
    return numerator != null && denominator > 0 ? `${percent.format(100 * numerator / denominator)} %` : '—';
  }

  function formatMoscowStamp(date) {
    const parts = Object.fromEntries(
      moscowStamp.formatToParts(date)
        .filter(part => part.type !== 'literal')
        .map(part => [part.type, part.value]),
    );
    return `${parts.day} ${parts.month} ${parts.year} года, ${parts.hour}:${parts.minute} МСК`;
  }

  function formatDataAsOf(date) {
    return `Данные на ${formatMoscowStamp(date)}`;
  }

  function showStaticStamp(data) {
    if (!isStatic()) return;
    const status = document.getElementById('refresh-status');
    if (status && data?.snapshot) {
      status.textContent = `Срез от ${formatMoscowStamp(new Date(data.snapshot))}`;
      status.removeAttribute('data-error');
    }
  }

  function showSnapshotError(status, hasSnapshot) {
    status.setAttribute('data-error', '');
    status.textContent = hasSnapshot
      ? 'Не удалось обновить данные. Показан последний доступный срез.'
      : isStatic() ? 'Не удалось открыть сохранённый срез.' : 'Не удалось загрузить данные.';
  }

  function selectedFilterLabels(selects) {
    return selects.filter(select => select.value).map(select =>
      `${select.labels[0].textContent.trim()}: ${select.selectedOptions[0].textContent.trim()}`);
  }

  function renderSalonPage(count, requestedPage, perPage, { filtered = false, emptyMessage } = {}) {
    const pageCount = Math.ceil(count / perPage);
    const page = Math.max(1, Math.min(requestedPage, pageCount));
    const start = (page - 1) * perPage;
    const end = Math.min(start + perPage, count);
    document.getElementById('salon-count').textContent = `Найдено салонов: ${integer.format(count)}`;
    document.getElementById('salons-scroll').hidden = count === 0;
    const empty = document.getElementById('salons-empty');
    empty.hidden = count > 0;
    if (!count) {
      empty.textContent = emptyMessage ?? (filtered
        ? 'По выбранным фильтрам салоны не найдены.' : 'Салонов в этом статусе нет.');
    }
    document.getElementById('download-salons').disabled = count === 0;

    const pagination = document.getElementById('salon-pagination');
    pagination.hidden = count === 0;
    const navigation = pagination.querySelector('.flow-controls');
    navigation.hidden = pageCount <= 1;
    document.getElementById('salon-prev').disabled = page <= 1;
    document.getElementById('salon-next').disabled = page >= pageCount;
    document.getElementById('salon-page-info').textContent = count
      ? `${integer.format(start + 1)}–${integer.format(end)} из ${integer.format(count)} · Страница ${integer.format(page)} из ${integer.format(pageCount)}`
      : '';
    return { page, start, end };
  }

  function csvCell(value, forceText = false) {
    const text = String(value ?? '');
    const protectedText = text && (forceText || /^\s*[=+\-@]|^[\t\r\n]/.test(text)) ? `'${text}` : text;
    return `"${protectedText.replaceAll('"', '""')}"`;
  }

  function downloadCsv(lines, filename) {
    const file = new Blob(['\uFEFF', lines.join('\r\n'), '\r\n'], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function setTableSort(buttons, activeButton, ascending) {
    for (const button of buttons) {
      const heading = button.closest('th');
      const icon = button.querySelector('.sort-icon');
      if (button === activeButton) {
        heading.setAttribute('aria-sort', ascending ? 'ascending' : 'descending');
        icon.textContent = ascending ? '↑' : '↓';
      } else {
        heading.removeAttribute('aria-sort');
        icon.textContent = '↕';
      }
    }
  }

  global.DashboardRuntime = {
    isStatic,
    loadSnapshot,
    loadRefusals,
    prepareStaticUi,
    showStaticStamp,
    detailFromApiPath,
    setTableSort,
    formatDataAsOf,
    formatCount,
    formatShare,
    showSnapshotError,
    selectedFilterLabels,
    renderSalonPage,
    csvCell,
    downloadCsv,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', prepareStaticUi, { once: true });
  } else {
    prepareStaticUi();
  }
})(window);
