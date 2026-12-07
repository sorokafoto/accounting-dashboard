'use strict';

(function (global) {
  const DETAIL_KEYS = {
    'payment-error': 'paymentError',
    'sync-failed': 'syncFailed',
    trial: 'trial',
    active: 'active',
    disabled: 'disabled',
    'balance-credits': 'balanceCredits',
  };

  function isStatic() {
    return global.DashboardAuth?.isStatic?.() === true
      || document.documentElement.dataset.dashboardMode === 'static';
  }

  function withoutSalons(section) {
    if (!section) return section;
    const { salons, recurringSalons, cycleCounts, ...rest } = section;
    if (Array.isArray(rest.journalDays)) {
      rest.journalDays = rest.journalDays.map(day => {
        const { enteredTransitions, exitedTransitions, ...row } = day;
        return row;
      });
    }
    return rest;
  }

  function shapeSnapshot(full, detail) {
    if (!full) return null;
    if (detail === 'balance-credits') {
      return { snapshot: full.snapshot, balanceCredits: full.balanceCredits };
    }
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
  const money = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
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

  /** Канон суммы долга: `12 345 ₽`, неизвестное — `—`. */
  function formatDebt(value) {
    if (value == null || value === '' || !Number.isFinite(Number(value))) return '—';
    return `${money.format(Number(value))} ₽`;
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

  const moscowDay = new Intl.DateTimeFormat('sv-SE', {
    year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Europe/Moscow',
  });
  const datePresets = [
    ['today', 'Сегодня'], ['yesterday', 'Вчера'],
    ['this-week', 'Текущая неделя'], ['last-week', 'Прошлая неделя'],
    ['this-month', 'Текущий месяц'], ['last-month', 'Прошлый месяц'],
    ['this-year', 'Текущий год'], ['all', 'Всё время'],
  ];
  const dateRangeStorageKey = 'accounting:date-range';
  const themeStorageKey = 'accounting:theme';

  function readStoredTheme() {
    try {
      return global.localStorage.getItem(themeStorageKey) === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  }

  function currentTheme() {
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  }

  function syncThemeToggle(button, theme) {
    if (!button) return;
    const dark = theme === 'dark';
    button.setAttribute('aria-pressed', String(dark));
    button.setAttribute('aria-label', dark ? 'Включить светлую тему' : 'Включить тёмную тему');
  }

  function applyTheme(theme, { persist = true, notify = true } = {}) {
    const next = theme === 'dark' ? 'dark' : 'light';
    if (next === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
    else document.documentElement.removeAttribute('data-theme');

    if (persist) {
      try {
        if (next === 'dark') global.localStorage.setItem(themeStorageKey, 'dark');
        else global.localStorage.removeItem(themeStorageKey);
      } catch {
        // Theme still applies for the current page when storage is unavailable.
      }
    }

    for (const button of document.querySelectorAll('.theme-toggle')) {
      syncThemeToggle(button, next);
    }

    if (notify) {
      global.dispatchEvent(new CustomEvent('dashboard:themechange', { detail: { theme: next } }));
    }
  }

  function mountThemeToggle() {
    const nav = document.querySelector('.dash-nav');
    if (!nav || nav.querySelector('.theme-toggle')) return;

    const links = document.createElement('div');
    links.className = 'dash-nav-links';
    while (nav.firstChild) links.appendChild(nav.firstChild);

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'theme-toggle';
    button.innerHTML = `
      <svg class="theme-icon-moon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path fill="currentColor" d="M12.1 2.2a1 1 0 0 1 1.1 1.3A8.2 8.2 0 1 0 19.5 15a1 1 0 0 1 1.3 1.1A10.2 10.2 0 1 1 12.1 2.2z"/>
      </svg>
      <svg class="theme-icon-sun" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path fill="currentColor" d="M12 7.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9zm0-5a1 1 0 0 1 1 1v1.2a1 1 0 1 1-2 0V3.5a1 1 0 0 1 1-1zm0 16.8a1 1 0 0 1 1 1V22.5a1 1 0 1 1-2 0v-1.2a1 1 0 0 1 1-1zm9.5-7.8a1 1 0 0 1-1 1h-1.2a1 1 0 1 1 0-2H20.5a1 1 0 0 1 1 1zM5.7 12.5a1 1 0 0 1-1 1H3.5a1 1 0 1 1 0-2h1.2a1 1 0 0 1 1 1zm12.4-6.4a1 1 0 0 1 0 1.4l-.85.85a1 1 0 1 1-1.4-1.4l.85-.85a1 1 0 0 1 1.4 0zM8.15 16.85a1 1 0 0 1 0 1.4l-.85.85a1 1 0 1 1-1.4-1.4l.85-.85a1 1 0 0 1 1.4 0zm9.7 1.4a1 1 0 0 1-1.4 0l-.85-.85a1 1 0 1 1 1.4-1.4l.85.85a1 1 0 0 1 0 1.4zM8.15 7.15a1 1 0 0 1-1.4 0l-.85-.85a1 1 0 1 1 1.4-1.4l.85.85a1 1 0 0 1 0 1.4z"/>
      </svg>`;
    button.addEventListener('click', () => {
      applyTheme(currentTheme() === 'dark' ? 'light' : 'dark');
    });

    nav.append(links, button);
    syncThemeToggle(button, currentTheme());
  }

  function moscowDateKey(date = new Date()) {
    return moscowDay.format(date);
  }

  function shiftDate(day, offset) {
    const date = new Date(`${day}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  }

  function mondayOf(day) {
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
    return shiftDate(day, -((weekday + 6) % 7));
  }

  function validDateKey(day) {
    if (typeof day !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(day)) return false;
    const date = new Date(`${day}T00:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
  }

  function resolveDateRange(selection, today = moscowDateKey()) {
    switch (selection?.preset) {
      case 'today': return { from: today, to: today };
      case 'yesterday': {
        const yesterday = shiftDate(today, -1);
        return { from: yesterday, to: yesterday };
      }
      case 'this-week': return { from: mondayOf(today), to: today };
      case 'last-week': {
        const monday = mondayOf(today);
        return { from: shiftDate(monday, -7), to: shiftDate(monday, -1) };
      }
      case 'this-month': return { from: `${today.slice(0, 7)}-01`, to: today };
      case 'last-month': {
        const last = shiftDate(`${today.slice(0, 7)}-01`, -1);
        return { from: `${last.slice(0, 7)}-01`, to: last };
      }
      case 'this-year': return { from: `${today.slice(0, 4)}-01-01`, to: today };
      case 'all': return { from: null, to: null };
      case 'custom': {
        const { from, to } = selection;
        return validDateKey(from) && validDateKey(to) && from <= to ? { from, to } : null;
      }
      default: return null;
    }
  }

  function formatDateRange(from, to) {
    const format = day => day.split('-').reverse().join('.');
    return from === to ? format(from) : `${format(from)} – ${format(to)}`;
  }

  function mountDateRange(root, onChange) {
    if (isStatic()) return null;

    const label = root.dataset.label;
    root.innerHTML = `
      <button class="date-range-trigger" type="button" aria-expanded="false">
        <span class="date-range-label"></span>
        <strong class="date-range-value"></strong>
      </button>
      <form class="date-range-panel" hidden novalidate>
        <div class="date-range-fields">
          <label class="filter-field"><span>С (МСК)</span><input name="from" type="date" required></label>
          <label class="filter-field"><span>По (МСК)</span><input name="to" type="date" required></label>
        </div>
        <p class="date-range-error" role="alert" hidden></p>
        <div class="date-range-presets" role="group" aria-label="Быстрый выбор периода"></div>
        <div class="date-range-actions">
          <button class="row-action" type="button">Сбросить период</button>
          <button class="refresh-control" type="submit">Применить</button>
        </div>
      </form>`;

    const trigger = root.querySelector('.date-range-trigger');
    const value = root.querySelector('.date-range-value');
    const panel = root.querySelector('.date-range-panel');
    const error = root.querySelector('.date-range-error');
    const from = panel.elements.namedItem('from');
    const to = panel.elements.namedItem('to');
    panel.id = `${root.id}-panel`;
    error.id = `${root.id}-error`;
    trigger.setAttribute('aria-controls', panel.id);
    root.querySelector('.date-range-label').textContent = label;

    let selection = null;
    try {
      const stored = JSON.parse(global.sessionStorage.getItem(dateRangeStorageKey));
      if (resolveDateRange(stored)) selection = stored;
    } catch {
      // The control remains usable when storage is unavailable.
    }

    const choices = datePresets.map(([preset, name]) => {
      const button = document.createElement('button');
      button.className = 'date-range-preset';
      button.type = 'button';
      button.textContent = name;
      button.addEventListener('click', () => apply({ preset }));
      return { preset, name, button };
    });
    root.querySelector('.date-range-presets').append(...choices.map(choice => choice.button));

    function setError(message, fields = []) {
      error.hidden = !message;
      error.textContent = message;
      for (const field of [from, to]) {
        if (fields.includes(field)) {
          field.setAttribute('aria-invalid', 'true');
          field.setAttribute('aria-describedby', error.id);
        } else {
          field.removeAttribute('aria-invalid');
          field.removeAttribute('aria-describedby');
        }
      }
    }

    function sync() {
      const range = resolveDateRange(selection);
      const dates = range?.from ? formatDateRange(range.from, range.to) : '';
      const name = choices.find(choice => choice.preset === selection?.preset)?.name;
      value.textContent = [name, dates].filter(Boolean).join(' · ') || 'По умолчанию';
      from.value = range?.from ?? '';
      to.value = range?.to ?? '';
      for (const choice of choices) {
        choice.button.setAttribute('aria-pressed', String(choice.preset === selection?.preset));
      }
      setError('');
    }

    function close(returnFocus = false) {
      panel.hidden = true;
      trigger.setAttribute('aria-expanded', 'false');
      if (returnFocus) trigger.focus();
    }

    function apply(next) {
      selection = next;
      try {
        if (next) global.sessionStorage.setItem(dateRangeStorageKey, JSON.stringify(next));
        else global.sessionStorage.removeItem(dateRangeStorageKey);
      } catch {
        // Only persistence depends on storage.
      }
      sync();
      close(true);
      onChange(resolveDateRange(selection));
    }

    trigger.addEventListener('click', () => {
      if (!panel.hidden) {
        close();
        return;
      }
      sync();
      panel.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
    });
    root.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || panel.hidden) return;
      event.preventDefault();
      close(true);
    });
    root.addEventListener('focusout', event => {
      if (event.relatedTarget && !root.contains(event.relatedTarget)) close();
    });
    document.addEventListener('pointerdown', event => {
      if (!root.contains(event.target)) close();
    });
    panel.addEventListener('input', () => setError(''));
    panel.addEventListener('submit', event => {
      event.preventDefault();
      const custom = { preset: 'custom', from: from.value, to: to.value };
      const invalid = [from, to].filter(field => !validDateKey(field.value));
      if (invalid.length) {
        setError('Укажите обе даты.', invalid);
        invalid[0].focus();
      } else if (!resolveDateRange(custom)) {
        setError('Начало периода должно быть раньше окончания или совпадать с ним.', [from, to]);
        from.focus();
      } else {
        apply(custom);
      }
    });
    root.querySelector('.date-range-actions .row-action').addEventListener('click', () => apply(null));

    sync();
    root.hidden = false;
    return { range: () => resolveDateRange(selection) };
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

  function renderTablePage(count, requestedPage, perPage, prefix) {
    const pageCount = Math.ceil(count / perPage);
    const page = Math.max(1, Math.min(requestedPage, pageCount));
    const start = (page - 1) * perPage;
    const end = Math.min(start + perPage, count);

    const pagination = document.getElementById(`${prefix}-pagination`);
    pagination.hidden = count === 0;
    pagination.querySelector('.flow-controls').hidden = pageCount <= 1;
    document.getElementById(`${prefix}-prev`).disabled = page <= 1;
    document.getElementById(`${prefix}-next`).disabled = page >= pageCount;
    document.getElementById(`${prefix}-page-info`).textContent = count
      ? `${integer.format(start + 1)}–${integer.format(end)} из ${integer.format(count)} · Страница ${integer.format(page)} из ${integer.format(pageCount)}`
      : '';
    return { page, start, end };
  }

  function renderSalonPage(count, requestedPage, perPage, { filtered = false, emptyMessage } = {}) {
    document.getElementById('salon-count').textContent = `Найдено салонов: ${integer.format(count)}`;
    document.getElementById('salons-scroll').hidden = count === 0;
    const empty = document.getElementById('salons-empty');
    empty.hidden = count > 0;
    if (!count) {
      empty.textContent = emptyMessage ?? (filtered
        ? 'По выбранным фильтрам салоны не найдены.' : 'Салонов в этом статусе нет.');
    }
    document.getElementById('download-salons').disabled = count === 0;

    return renderTablePage(count, requestedPage, perPage, 'salon');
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

  /** Канон ячейки адреса в `.salon-table`: до 3 строк, полный текст в title. */
  function createSalonAddressCell(address) {
    const cell = document.createElement('td');
    const text = document.createElement('span');
    text.className = 'salon-address';
    text.textContent = address ?? '—';
    if (address) text.title = address;
    cell.append(text);
    return cell;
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
    moscowDateKey,
    shiftDate,
    mondayOf,
    resolveDateRange,
    formatDateRange,
    mountDateRange,
    applyTheme,
    mountThemeToggle,
    formatCount,
    formatShare,
    formatDebt,
    showSnapshotError,
    selectedFilterLabels,
    renderTablePage,
    renderSalonPage,
    createSalonAddressCell,
    csvCell,
    downloadCsv,
  };

  function bootUi() {
    applyTheme(readStoredTheme(), { persist: false, notify: false });
    mountThemeToggle();
    prepareStaticUi();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootUi, { once: true });
  } else {
    bootUi();
  }
})(window);
