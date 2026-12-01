'use strict';

const report = document.getElementById('report');
const loadStatus = document.getElementById('load-status');
const themeRows = document.getElementById('theme-rows');
const comboRows = document.getElementById('combo-rows');
const quoteRows = document.getElementById('quote-rows');
const filterQuoteTheme = document.getElementById('filter-quote-theme');
const quoteSourceButtons = Array.from(document.querySelectorAll('[data-quote-source]'));
const themeSortButtons = Array.from(document.querySelectorAll('[data-theme-sort]'));
const quoteSortButtons = Array.from(document.querySelectorAll('[data-quote-sort]'));
const comboSortButtons = Array.from(document.querySelectorAll('[data-combo-sort]'));
const integer = new Intl.NumberFormat('ru-RU');
const percent = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const collator = new Intl.Collator('ru-RU', { numeric: true, sensitivity: 'base' });

const SAMPLE_NEW = 'amocrm_new';
const SAMPLE_HIST = 'amocrm_historical';
const SAMPLE_TG = 'telegram';

const SOURCE_LABEL = {
  amocrm: 'Текст из amoCRM',
  telegram: 'Telegram-чат',
};

let viewData = null;
let quoteItems = [];
let quoteSortColumn = 'subject';
let quoteSortAscending = true;
let quoteSourceFilter = '';
let themeSortColumn = 'totalCount';
let themeSortAscending = false;
let comboSortColumn = 'tg';
let comboSortAscending = false;
let expandedThemeId = null;
let expandedComboKey = null;

function formatShare(value) {
  return value == null ? '—' : `${percent.format(value)} %`;
}

function sampleStat(theme, sampleId) {
  return theme.samples?.[sampleId] ?? { count: 0, share: 0 };
}

function sourceLabel(source) {
  return SOURCE_LABEL[source] || source || '—';
}

function exampleSourceLine(example) {
  const label = sourceLabel(example.source);
  if (example.field) return `${label} · ${example.field}`;
  if (example.source === 'telegram' && example.fragmentId != null) {
    return `${label} · №${example.fragmentId}`;
  }
  return label;
}

function updateSortIcons(buttons, activeColumn, ascending, attr) {
  DashboardRuntime.setTableSort(
    buttons,
    buttons.find(button => button.dataset[attr] === activeColumn),
    ascending,
  );
}

function renderExampleList(examples, { emptyText = 'Примеров в выгрузке нет.' } = {}) {
  if (!examples?.length) {
    const empty = document.createElement('p');
    empty.className = 'example-empty';
    empty.textContent = emptyText;
    return empty;
  }
  const list = document.createElement('ul');
  list.className = 'example-list';
  for (const example of examples) {
    const item = document.createElement('li');

    const sourceEl = document.createElement('div');
    sourceEl.className = 'example-source';
    sourceEl.textContent = exampleSourceLine(example);

    const subject = document.createElement('div');
    subject.className = 'example-salon';
    if (example.link) {
      const link = document.createElement('a');
      link.href = example.link;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = example.subject || '—';
      subject.append(link);
    } else {
      subject.textContent = example.subject || '—';
    }

    const themes = document.createElement('div');
    themes.className = 'example-themes';
    themes.textContent = `Темы: ${(example.themeLabels ?? []).join(' · ') || '—'}`;

    const meta = document.createElement('div');
    meta.className = 'example-meta';
    const metaParts = [];
    if (example.crmLabel) metaParts.push(`Метка менеджера: ${example.crmLabel}`);
    if (example.outcomeLabel) metaParts.push(`Исход: ${example.outcomeLabel}`);
    meta.textContent = metaParts.join(' · ');

    const comment = document.createElement('div');
    comment.className = 'example-comment';
    comment.textContent = example.excerpt || '—';

    item.append(sourceEl, subject, themes);
    if (metaParts.length) item.append(meta);
    item.append(comment);

    if (example.context && example.context !== example.excerpt) {
      const details = document.createElement('details');
      details.className = 'example-comment';
      const summary = document.createElement('summary');
      summary.textContent = 'Полный фрагмент';
      const text = document.createElement('p');
      text.textContent = example.context;
      details.append(summary, text);
      item.append(details);
    }

    list.append(item);
  }
  return list;
}

function themeTotal(theme) {
  return theme.total ?? {
    count: sampleStat(theme, SAMPLE_NEW).count
      + sampleStat(theme, SAMPLE_HIST).count
      + sampleStat(theme, SAMPLE_TG).count,
    share: null,
  };
}

function sortedThemes(themes) {
  const value = {
    label: theme => theme.label,
    totalCount: theme => themeTotal(theme).count,
    totalShare: theme => themeTotal(theme).share,
    newCount: theme => sampleStat(theme, SAMPLE_NEW).count,
    newShare: theme => sampleStat(theme, SAMPLE_NEW).share,
    histCount: theme => sampleStat(theme, SAMPLE_HIST).count,
    histShare: theme => sampleStat(theme, SAMPLE_HIST).share,
    tgCount: theme => sampleStat(theme, SAMPLE_TG).count,
    tgShare: theme => sampleStat(theme, SAMPLE_TG).share,
  }[themeSortColumn];
  const direction = themeSortAscending ? 1 : -1;
  return themes.map(theme => ({ theme, key: value(theme) })).sort((left, right) => {
    if (left.key === right.key) {
      return collator.compare(left.theme.label, right.theme.label);
    }
    if (typeof left.key === 'number' && typeof right.key === 'number') {
      return (left.key - right.key) * direction;
    }
    return collator.compare(String(left.key ?? ''), String(right.key ?? '')) * direction;
  }).map(({ theme }) => theme);
}

function renderThemes(view, focusedThemeId) {
  const fragment = document.createDocumentFragment();
  let focusTarget;
  for (const theme of sortedThemes(view.themes)) {
    const item = document.createElement('tr');
    item.className = 'table-action-row';
    const open = expandedThemeId === theme.id;
    item.dataset.expanded = String(open);

    const name = document.createElement('th');
    name.scope = 'row';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'reason-toggle';
    toggle.setAttribute('aria-expanded', String(open));
    if (theme.id === focusedThemeId) focusTarget = toggle;
    const caret = document.createElement('span');
    caret.className = 'reason-caret';
    caret.setAttribute('aria-hidden', 'true');
    caret.textContent = open ? '▼' : '▶';
    const label = document.createElement('span');
    label.textContent = theme.label;
    toggle.append(caret, label);
    name.append(toggle);

    const total = themeTotal(theme);
    const cells = [
      total.count,
      total.share,
      sampleStat(theme, SAMPLE_NEW).count,
      sampleStat(theme, SAMPLE_NEW).share,
      sampleStat(theme, SAMPLE_HIST).count,
      sampleStat(theme, SAMPLE_HIST).share,
      sampleStat(theme, SAMPLE_TG).count,
      sampleStat(theme, SAMPLE_TG).share,
    ].map((value, index) => {
      const td = document.createElement('td');
      td.textContent = index % 2 === 0 ? integer.format(value) : formatShare(value);
      return td;
    });

    item.append(name, ...cells);

    item.addEventListener('click', () => {
      expandedThemeId = open ? null : theme.id;
      renderThemes(view, document.activeElement === toggle ? theme.id : undefined);
    });
    fragment.append(item);

    if (open) {
      const detail = document.createElement('tr');
      detail.className = 'example-row';
      const cell = document.createElement('td');
      cell.colSpan = 9;
      if (theme.definition) {
        const definition = document.createElement('p');
        definition.textContent = theme.definition;
        cell.append(definition);
      }
      cell.append(renderExampleList(theme.examples));
      detail.append(cell);
      fragment.append(detail);
    }
  }

  const totals = document.createElement('tr');
  totals.className = 'table-total';
  const totalsName = document.createElement('th');
  totalsName.scope = 'row';
  totalsName.textContent = 'Знаменатель';
  const sampleMap = Object.fromEntries(view.samples.map(s => [s.id, s]));
  const totalDenominator = view.totalDenominator
    ?? [SAMPLE_NEW, SAMPLE_HIST, SAMPLE_TG]
      .reduce((sum, sampleId) => sum + (sampleMap[sampleId]?.denominator ?? 0), 0);
  const totalCountCell = document.createElement('td');
  totalCountCell.textContent = integer.format(totalDenominator);
  const totalShareCell = document.createElement('td');
  totalShareCell.textContent = formatShare(100);
  totals.append(totalCountCell, totalShareCell);
  for (const sampleId of [SAMPLE_NEW, SAMPLE_HIST, SAMPLE_TG]) {
    const sample = sampleMap[sampleId];
    const count = document.createElement('td');
    count.textContent = integer.format(sample?.denominator ?? 0);
    const share = document.createElement('td');
    share.textContent = formatShare(100);
    totals.append(count, share);
  }
  totals.prepend(totalsName);
  fragment.append(totals);

  themeRows.replaceChildren(fragment);
  updateSortIcons(themeSortButtons, themeSortColumn, themeSortAscending, 'themeSort');
  focusTarget?.focus({ preventScroll: true });
}

function comboKey(combo) {
  return `${combo.themeA}+${combo.themeB}`;
}

function sortedCombinations(combinations) {
  const direction = comboSortAscending ? 1 : -1;
  return [...(combinations || [])].map((combo, index) => ({ combo, index })).sort((left, right) => {
    const a = left.combo;
    const b = right.combo;
    let cmp = 0;
    if (comboSortColumn === 'label') {
      cmp = collator.compare(`${a.labelA} + ${a.labelB}`, `${b.labelA} + ${b.labelB}`);
    } else if (comboSortColumn === 'new') {
      cmp = Number(a.counts?.[SAMPLE_NEW] ?? 0) - Number(b.counts?.[SAMPLE_NEW] ?? 0);
    } else if (comboSortColumn === 'hist') {
      cmp = Number(a.counts?.[SAMPLE_HIST] ?? 0) - Number(b.counts?.[SAMPLE_HIST] ?? 0);
    } else if (comboSortColumn === 'tg') {
      cmp = Number(a.counts?.[SAMPLE_TG] ?? 0) - Number(b.counts?.[SAMPLE_TG] ?? 0);
    }
    if (cmp === 0) cmp = left.index - right.index;
    return cmp * direction;
  }).map(row => row.combo);
}

function renderCombos(view, focusedComboKey) {
  const fragment = document.createDocumentFragment();
  let focusTarget;
  updateSortIcons(comboSortButtons, comboSortColumn, comboSortAscending, 'comboSort');
  for (const combo of sortedCombinations(view.combinations)) {
    const key = comboKey(combo);
    const open = expandedComboKey === key;
    const row = document.createElement('tr');
    row.className = 'table-action-row';
    row.dataset.expanded = String(open);

    const name = document.createElement('th');
    name.scope = 'row';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'reason-toggle';
    toggle.setAttribute('aria-expanded', String(open));
    if (key === focusedComboKey) focusTarget = toggle;
    const caret = document.createElement('span');
    caret.className = 'reason-caret';
    caret.setAttribute('aria-hidden', 'true');
    caret.textContent = open ? '▼' : '▶';
    const label = document.createElement('span');
    label.textContent = `${combo.labelA} + ${combo.labelB}`;
    toggle.append(caret, label);
    name.append(toggle);

    for (const sampleId of [SAMPLE_NEW, SAMPLE_HIST, SAMPLE_TG]) {
      const td = document.createElement('td');
      td.textContent = integer.format(combo.counts?.[sampleId] ?? 0);
      row.append(td);
    }
    row.prepend(name);

    row.addEventListener('click', () => {
      expandedComboKey = open ? null : key;
      renderCombos(view, document.activeElement === toggle ? key : undefined);
    });
    fragment.append(row);

    if (open) {
      const detail = document.createElement('tr');
      detail.className = 'example-row';
      const cell = document.createElement('td');
      cell.colSpan = 4;
      for (const sample of view.samples) {
        const bag = combo.examplesBySample?.[sample.id];
        const heading = document.createElement('p');
        heading.style.fontWeight = '600';
        heading.style.margin = '0.5rem 0 0.25rem';
        heading.textContent = `${sample.label}: ${integer.format(bag?.count ?? 0)}`;
        cell.append(heading);
        if ((bag?.count ?? 0) > 0 && !(bag?.examples?.length)) {
          const empty = document.createElement('p');
          empty.className = 'example-empty';
          empty.textContent = 'Проверенного примера нет.';
          cell.append(empty);
        } else {
          cell.append(renderExampleList(bag?.examples ?? [], {
            emptyText: (bag?.count ?? 0) > 0
              ? 'Проверенного примера нет.'
              : 'В этой выборке сочетания нет.',
          }));
        }
      }
      detail.append(cell);
      fragment.append(detail);
    }
  }
  if (!view.combinations.length) {
    const empty = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 4;
    cell.className = 'table-empty';
    cell.textContent = 'Сочетаний тем нет.';
    empty.append(cell);
    fragment.append(empty);
  }
  comboRows.replaceChildren(fragment);
  focusTarget?.focus({ preventScroll: true });
}

function filteredQuotes(items) {
  const themeId = filterQuoteTheme.value;
  return items.filter(item => {
    if (themeId && !(item.themeIds ?? []).includes(themeId)) return false;
    if (quoteSourceFilter && item.source !== quoteSourceFilter) return false;
    return true;
  });
}

function sortedQuotes(items) {
  const value = {
    subject: item => item.subject,
    theme: item => (item.themeLabels ?? []).join(', '),
    source: item => exampleSourceLine(item),
    text: item => item.excerpt ?? '',
  }[quoteSortColumn];
  const direction = quoteSortAscending ? 1 : -1;
  return items.map(item => ({ item, key: value(item) })).sort((left, right) => {
    if (left.key === right.key) {
      return collator.compare(String(left.item.caseId), String(right.item.caseId));
    }
    if (left.key === null || left.key === '') return 1;
    if (right.key === null || right.key === '') return -1;
    return collator.compare(left.key, right.key) * direction;
  }).map(({ item }) => item);
}

function renderQuotes() {
  const filtered = filteredQuotes(quoteItems);
  const hasFilters = Boolean(quoteSourceFilter || filterQuoteTheme.value);
  document.getElementById('reset-quote-filters').disabled = !hasFilters;
  const nodes = sortedQuotes(filtered).map(item => {
    const row = document.createElement('tr');

    const subject = document.createElement('th');
    subject.scope = 'row';
    if (item.link) {
      const link = document.createElement('a');
      link.href = item.link;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.className = 'salon-name';
      link.textContent = item.subject;
      link.title = item.subject;
      subject.append(link);
    } else {
      const title = document.createElement('span');
      title.className = 'salon-name';
      title.textContent = item.subject;
      title.title = item.subject;
      subject.append(title);
    }

    const theme = document.createElement('td');
    theme.className = 'theme-cell';
    const themeText = document.createElement('div');
    themeText.textContent = (item.themeLabels ?? []).join(' · ') || '—';
    theme.append(themeText);
    if (item.crmLabel) {
      const crm = document.createElement('div');
      crm.className = 'example-meta';
      crm.style.color = 'var(--muted)';
      crm.style.fontSize = '0.75rem';
      crm.textContent = `Метка менеджера: ${item.crmLabel}`;
      theme.append(crm);
    }

    const source = document.createElement('td');
    source.className = 'source-cell';
    source.textContent = exampleSourceLine(item);
    if (item.outcomeLabel) {
      const outcome = document.createElement('div');
      outcome.style.color = 'var(--muted)';
      outcome.style.fontSize = '0.75rem';
      outcome.textContent = `Исход: ${item.outcomeLabel}`;
      source.append(outcome);
    }

    const quote = document.createElement('td');
    quote.className = 'quote-cell';
    quote.textContent = item.excerpt || '—';
    if (item.context && item.context !== item.excerpt) {
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = 'Контекст';
      const text = document.createElement('p');
      text.textContent = item.context;
      details.append(summary, text);
      quote.append(details);
    }

    row.append(subject, theme, source, quote);
    return row;
  });

  if (!nodes.length) {
    const empty = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 4;
    cell.className = 'table-empty';
    cell.textContent = hasFilters ? 'По выбранным фильтрам примеры не найдены.' : 'В выгрузке примеров пока нет.';
    empty.append(cell);
    quoteRows.replaceChildren(empty);
    return;
  }

  quoteRows.replaceChildren(...nodes);
}

function fillThemeFilter(themes) {
  const previous = filterQuoteTheme.value;
  const options = [Object.assign(document.createElement('option'), { value: '', textContent: 'Все' })];
  for (const theme of [...themes].sort((a, b) => collator.compare(a.label, b.label))) {
    const option = document.createElement('option');
    option.value = theme.id;
    option.textContent = theme.label;
    options.push(option);
  }
  filterQuoteTheme.replaceChildren(...options);
  if ([...filterQuoteTheme.options].some(option => option.value === previous)) {
    filterQuoteTheme.value = previous;
  }
}

function handleThemeSort(event) {
  const column = event.currentTarget.dataset.themeSort;
  if (column === themeSortColumn) {
    themeSortAscending = !themeSortAscending;
  } else {
    themeSortColumn = column;
    themeSortAscending = column === 'label';
  }
  if (viewData) renderThemes(viewData);
}

function handleComboSort(event) {
  const column = event.currentTarget.dataset.comboSort;
  comboSortAscending = column === comboSortColumn ? !comboSortAscending : column === 'label';
  comboSortColumn = column;
  if (viewData) renderCombos(viewData);
}

function handleQuoteSort(event) {
  const column = event.currentTarget.dataset.quoteSort;
  quoteSortAscending = column === quoteSortColumn ? !quoteSortAscending : true;
  quoteSortColumn = column;
  updateSortIcons(quoteSortButtons, quoteSortColumn, quoteSortAscending, 'quoteSort');
  renderQuotes();
}

function validatePayload(data) {
  if (!Array.isArray(data?.samples) || data.samples.length < 3) {
    throw new Error('Нет блока samples (нужны три выборки).');
  }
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
    if (!theme?.id || !theme?.label || !theme?.samples) {
      throw new Error(`Тема без id, label или samples: ${theme?.id || '?'}`);
    }
    if (theme.total == null || typeof theme.total.count !== 'number') {
      throw new Error(`Тема без total: ${theme.id}`);
    }
  }
}

function display(data) {
  viewData = data;
  document.getElementById('themes-note').textContent = data.note
    || '«Всего» — сумма сделок amoCRM и салонов Telegram без склейки между выборками.';
  document.getElementById('themes-footnote').textContent =
    'Сделка или салон может входить в несколько тем. Внутри каждой темы и выборки повторы учтены один раз.';
  renderThemes(data);
  renderCombos(data);
  quoteItems = data.cases;
  fillThemeFilter(data.themes);
  updateSortIcons(quoteSortButtons, quoteSortColumn, quoteSortAscending, 'quoteSort');
  renderQuotes();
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

function handleQuoteSource(event) {
  const source = event.currentTarget.dataset.quoteSource;
  quoteSourceFilter = quoteSourceFilter === source ? '' : source;
  updateQuoteSourceButtons();
  renderQuotes();
}

function updateQuoteSourceButtons() {
  for (const button of quoteSourceButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.quoteSource === quoteSourceFilter));
  }
}

for (const button of themeSortButtons) button.addEventListener('click', handleThemeSort);
for (const button of comboSortButtons) button.addEventListener('click', handleComboSort);
for (const button of quoteSortButtons) button.addEventListener('click', handleQuoteSort);
for (const button of quoteSourceButtons) button.addEventListener('click', handleQuoteSource);
filterQuoteTheme.addEventListener('change', renderQuotes);
document.getElementById('reset-quote-filters').addEventListener('click', () => {
  filterQuoteTheme.value = '';
  quoteSourceFilter = '';
  updateQuoteSourceButtons();
  renderQuotes();
  filterQuoteTheme.focus();
});
updateQuoteSourceButtons();
loadCorpus();
