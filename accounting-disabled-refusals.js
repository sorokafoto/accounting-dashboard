'use strict';

const report = document.getElementById('report');
const loadStatus = document.getElementById('load-status');
const themeRows = document.getElementById('theme-rows');
const comboRows = document.getElementById('combo-rows');
const themesScroll = document.getElementById('themes-scroll');
const comboScroll = document.getElementById('combo-scroll');
const themesEmpty = document.getElementById('themes-empty');
const themesMulti = document.getElementById('themes-multi');
const comboEmpty = document.getElementById('combo-empty');
const themeSortButtons = Array.from(document.querySelectorAll('[data-theme-sort]'));
const comboSortButtons = Array.from(document.querySelectorAll('[data-combo-sort]'));
const integer = new Intl.NumberFormat('ru-RU');
const percent = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const collator = new Intl.Collator('ru-RU', { numeric: true, sensitivity: 'base' });

const SAMPLE_TG = 'telegram';
const SAMPLE_REVIEWS = 'reviews_2026_12';
const UNKNOWN_THEME = 'unknown';
const PAIR_MIN = 5;
const QUOTE_LIMIT = 5;

let viewData = null;
let expandedThemeId = null;
let themeSortColumn = 'count';
let themeSortAscending = false;
let comboSortColumn = 'count';
let comboSortAscending = false;

function formatShare(value) {
  return value == null ? '—' : `${percent.format(value)}\u00a0%`;
}

function visibleThemes() {
  return (viewData?.themes ?? []).filter(theme => (
    theme.id !== UNKNOWN_THEME && theme.count > 0
  ));
}

function visibleCombinations() {
  return (viewData?.combinations ?? []).filter(combo => (combo.count ?? 0) >= PAIR_MIN);
}

function updateSortIcons(buttons, activeColumn, ascending, attr) {
  DashboardRuntime.setTableSort(
    buttons,
    buttons.find(button => button.dataset[attr] === activeColumn),
    ascending,
  );
}

function sortedThemes(themes) {
  const value = {
    label: theme => theme.label,
    count: theme => theme.count,
    share: theme => theme.share,
  }[themeSortColumn];
  const direction = themeSortAscending ? 1 : -1;
  return themes.map(theme => ({ theme, key: value(theme) })).sort((left, right) => {
    if (left.key === right.key) return collator.compare(left.theme.label, right.theme.label);
    if (typeof left.key === 'number' && typeof right.key === 'number') {
      return (left.key - right.key) * direction;
    }
    return collator.compare(String(left.key ?? ''), String(right.key ?? '')) * direction;
  }).map(({ theme }) => theme);
}

function sortedCombinations(combinations) {
  const direction = comboSortAscending ? 1 : -1;
  return [...combinations].map((combo, index) => ({ combo, index })).sort((left, right) => {
    let cmp = 0;
    if (comboSortColumn === 'label') {
      cmp = collator.compare(
        `${left.combo.labelA} + ${left.combo.labelB}`,
        `${right.combo.labelA} + ${right.combo.labelB}`,
      );
    } else {
      cmp = (left.combo.count ?? 0) - (right.combo.count ?? 0);
    }
    if (cmp === 0) cmp = left.index - right.index;
    return cmp * direction;
  }).map(row => row.combo);
}

function quoteText(item) {
  const excerpt = item.excerpt || '';
  const context = item.context || '';
  return context.length > excerpt.length ? context : excerpt;
}

function normQuote(text) {
  return String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function isSameQuote(left, right) {
  if (!left || !right) return false;
  if (left === right) return true;
  const size = Math.min(80, left.length, right.length);
  return size >= 40 && left.slice(0, size) === right.slice(0, size);
}

function quotesForTheme(theme) {
  const pool = [];
  for (const item of viewData?.cases ?? []) {
    if (item.sampleId === SAMPLE_REVIEWS && (item.themeIds ?? []).includes(theme.id)) pool.push(item);
  }
  for (const item of viewData?.cases ?? []) {
    if (item.sampleId === SAMPLE_TG && (item.themeIds ?? []).includes(theme.id)) pool.push(item);
  }
  for (const item of theme.examples ?? []) {
    if (item.source === 'amocrm') pool.push(item);
  }

  const picked = [];
  const seen = [];
  for (const item of pool) {
    const text = quoteText(item);
    const key = normQuote(text);
    if (!key || seen.some(prev => isSameQuote(prev, key))) continue;
    seen.push(key);
    picked.push({ subject: item.subject, link: item.link || null, text });
    if (picked.length === QUOTE_LIMIT) break;
  }
  return picked;
}

function renderQuoteList(quotes) {
  if (!quotes.length) {
    const empty = document.createElement('p');
    empty.className = 'example-empty';
    empty.textContent = 'Цитат по этой теме нет.';
    return empty;
  }
  const list = document.createElement('ul');
  list.className = 'example-list';
  for (const quote of quotes) {
    const item = document.createElement('li');
    const subject = document.createElement('div');
    subject.className = 'example-salon';
    if (quote.link) {
      const link = document.createElement('a');
      link.href = quote.link;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = quote.subject || '—';
      subject.append(link);
    } else {
      subject.textContent = quote.subject || '—';
    }
    const text = document.createElement('div');
    text.className = 'example-comment';
    text.textContent = quote.text;
    item.append(subject, text);
    list.append(item);
  }
  return list;
}

function setBlockVisibility(scroll, empty, isEmpty) {
  scroll.hidden = isEmpty;
  empty.hidden = !isEmpty;
}

function renderThemes(focusedThemeId) {
  const themes = sortedThemes(visibleThemes());
  const empty = themes.length === 0;
  setBlockVisibility(themesScroll, themesEmpty, empty);
  themesMulti.hidden = empty;
  updateSortIcons(themeSortButtons, themeSortColumn, themeSortAscending, 'themeSort');
  if (empty) {
    themeRows.replaceChildren();
    return;
  }

  const fragment = document.createDocumentFragment();
  let focusTarget;
  for (const theme of themes) {
    const open = expandedThemeId === theme.id;
    const row = document.createElement('tr');
    row.className = 'table-action-row';
    row.dataset.themeId = theme.id;
    row.dataset.expanded = String(open);

    const name = document.createElement('th');
    name.scope = 'row';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'reason-toggle';
    toggle.setAttribute('aria-expanded', String(open));
    const caret = document.createElement('span');
    caret.className = 'reason-caret';
    caret.setAttribute('aria-hidden', 'true');
    caret.textContent = open ? '▼' : '▶';
    const label = document.createElement('span');
    label.textContent = theme.label;
    toggle.append(caret, label);
    if (theme.id === focusedThemeId) focusTarget = toggle;
    name.append(toggle);

    const count = document.createElement('td');
    count.textContent = integer.format(theme.count);
    const share = document.createElement('td');
    share.textContent = formatShare(theme.share);

    row.append(name, count, share);
    row.addEventListener('click', () => {
      expandedThemeId = open ? null : theme.id;
      renderThemes(theme.id);
    });
    fragment.append(row);

    if (open) {
      const detail = document.createElement('tr');
      detail.className = 'example-row';
      const cell = document.createElement('td');
      cell.colSpan = 3;
      cell.append(renderQuoteList(quotesForTheme(theme)));
      detail.append(cell);
      fragment.append(detail);
    }
  }
  themeRows.replaceChildren(fragment);
  focusTarget?.focus({ preventScroll: true });
}

function renderCombos() {
  const combinations = sortedCombinations(visibleCombinations());
  const empty = combinations.length === 0;
  setBlockVisibility(comboScroll, comboEmpty, empty);
  updateSortIcons(comboSortButtons, comboSortColumn, comboSortAscending, 'comboSort');
  if (empty) {
    comboEmpty.textContent = 'Сочетаний от 5 нет.';
    comboRows.replaceChildren();
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const combo of combinations) {
    const row = document.createElement('tr');
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = `${combo.labelA} + ${combo.labelB}`;
    const count = document.createElement('td');
    count.textContent = integer.format(combo.count ?? 0);
    row.append(name, count);
    fragment.append(row);
  }
  comboRows.replaceChildren(fragment);
}

function renderAll(focusedThemeId) {
  renderThemes(focusedThemeId);
  renderCombos();
}

function validatePayload(data) {
  if (!Array.isArray(data?.themes) || !data.themes.length) {
    throw new Error('Нет блока themes.');
  }
  if (!Array.isArray(data?.combinations)) {
    throw new Error('Нет блока combinations.');
  }
  if (!Array.isArray(data?.cases)) {
    throw new Error('Нет блока cases.');
  }
  for (const theme of data.themes) {
    if (!theme?.id || !theme?.label || typeof theme.count !== 'number') {
      throw new Error(`Тема без id, label или count: ${theme?.id || '?'}`);
    }
  }
}

function display(data) {
  viewData = data;
  renderAll();
  report.hidden = false;
}

async function loadCorpus() {
  loadStatus.removeAttribute('data-error');
  loadStatus.textContent = 'Загружаю причины…';
  try {
    const data = await DashboardRuntime.loadRefusals();
    validatePayload(data);
    display(data);
    loadStatus.textContent = '';
  } catch (error) {
    loadStatus.setAttribute('data-error', '');
    const detail = error?.message && !['invalid', 'Failed to fetch'].includes(error.message)
      ? ` ${error.message}`
      : '';
    loadStatus.textContent = DashboardRuntime.isStatic()
      ? `Не удалось расшифровать причины отказа.${detail}`
      : `Не удалось загрузить причины отказа.${detail}`;
  }
}

function handleThemeSort(event) {
  event.stopPropagation();
  const column = event.currentTarget.dataset.themeSort;
  if (column === themeSortColumn) {
    themeSortAscending = !themeSortAscending;
  } else {
    themeSortColumn = column;
    themeSortAscending = column === 'label';
  }
  if (viewData) renderThemes();
}

function handleComboSort(event) {
  const column = event.currentTarget.dataset.comboSort;
  comboSortAscending = column === comboSortColumn ? !comboSortAscending : column === 'label';
  comboSortColumn = column;
  if (viewData) renderCombos();
}

for (const button of themeSortButtons) button.addEventListener('click', handleThemeSort);
for (const button of comboSortButtons) button.addEventListener('click', handleComboSort);
loadCorpus();
