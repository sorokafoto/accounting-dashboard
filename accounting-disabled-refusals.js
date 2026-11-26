'use strict';

const report = document.getElementById('report');
const loadStatus = document.getElementById('load-status');
const amocrmRows = document.getElementById('amocrm-rows');
const summaryRows = document.getElementById('summary-rows');
const quoteRows = document.getElementById('quote-rows');
const quoteSortButtons = Array.from(document.querySelectorAll('[data-quote-sort]'));
const integer = new Intl.NumberFormat('ru-RU');
const percent = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const collator = new Intl.Collator('ru-RU', { numeric: true, sensitivity: 'base' });
let quoteItems = [];
let quoteSortColumn = 'salon';
let quoteSortAscending = true;

function salonKey(item) {
  return item.salon === 'не указан' ? `#${item.id}:${item.salon}` : item.salon;
}

function salonWord(count) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return 'салон';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return 'салона';
  return 'салонов';
}

function dealWord(count) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return 'сделка';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return 'сделки';
  return 'сделок';
}

function reasonLabel(item) {
  return item.reasons.join(', ');
}

function buildChatSummary(chats) {
  const uniqueSalons = new Set(chats.items.map(salonKey));
  const byReason = new Map(chats.reasonOrder.map(reason => [reason, new Set()]));
  for (const item of chats.items) {
    const key = salonKey(item);
    for (const reason of item.reasons) {
      if (!byReason.has(reason)) byReason.set(reason, new Set());
      byReason.get(reason).add(key);
    }
  }
  const rows = chats.reasonOrder.map(reason => ({
    reason,
    salons: byReason.get(reason)?.size ?? 0,
  })).filter(row => row.salons > 0);
  return { rows, uniqueCount: uniqueSalons.size };
}

function renderAmocrm(amocrm) {
  const total = amocrm.total || 0;
  const nodes = (amocrm.reasons ?? []).map(row => {
    const item = document.createElement('tr');
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = row.label;
    const count = document.createElement('td');
    count.textContent = integer.format(row.count);
    const share = document.createElement('td');
    const value = row.percent != null
      ? row.percent
      : (total ? 100 * row.count / total : null);
    share.textContent = value == null ? '—' : `${percent.format(value)} %`;
    item.append(name, count, share);
    return item;
  });
  amocrmRows.replaceChildren(...nodes);
}

function renderChatSummary(summary) {
  const { rows, uniqueCount } = summary;
  const nodes = rows.map(row => {
    const item = document.createElement('tr');
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = row.reason;
    const count = document.createElement('td');
    count.textContent = integer.format(row.salons);
    const share = document.createElement('td');
    share.textContent = uniqueCount
      ? `${percent.format(100 * row.salons / uniqueCount)} %`
      : '—';
    item.append(name, count, share);
    return item;
  });
  summaryRows.replaceChildren(...nodes);
}

function sortedQuotes(items) {
  const value = {
    salon: item => item.salon,
    reason: reasonLabel,
  }[quoteSortColumn];
  const direction = quoteSortAscending ? 1 : -1;
  return items.map(item => ({ item, key: value(item) })).sort((left, right) => {
    if (left.key === right.key) {
      return collator.compare(String(left.item.id), String(right.item.id));
    }
    if (left.key === null || left.key === '') return 1;
    if (right.key === null || right.key === '') return -1;
    return collator.compare(left.key, right.key) * direction;
  }).map(({ item }) => item);
}

function renderQuotes() {
  const nodes = sortedQuotes(quoteItems).map(item => {
    const row = document.createElement('tr');
    const salon = document.createElement('th');
    salon.scope = 'row';
    const title = document.createElement('span');
    title.className = 'salon-name';
    title.textContent = item.salon;
    title.title = item.salon;
    salon.append(title);

    const reason = document.createElement('td');
    const list = document.createElement('ul');
    list.className = 'reason-list';
    for (const value of item.reasons) {
      const entry = document.createElement('li');
      entry.textContent = value;
      list.append(entry);
    }
    reason.append(list);

    const quote = document.createElement('td');
    quote.className = 'quote-cell';
    quote.textContent = item.quote || '—';

    row.append(salon, reason, quote);
    return row;
  });
  quoteRows.replaceChildren(...nodes);
}

function handleQuoteSort(event) {
  const column = event.currentTarget.dataset.quoteSort;
  quoteSortAscending = column === quoteSortColumn ? !quoteSortAscending : true;
  quoteSortColumn = column;
  for (const button of quoteSortButtons) {
    const heading = button.closest('th');
    const icon = button.querySelector('.sort-icon');
    if (button.dataset.quoteSort === quoteSortColumn) {
      heading.setAttribute('aria-sort', quoteSortAscending ? 'ascending' : 'descending');
      icon.textContent = quoteSortAscending ? '↑' : '↓';
    } else {
      heading.removeAttribute('aria-sort');
      icon.textContent = '↕';
    }
  }
  renderQuotes();
}

function display(data) {
  const chats = data.chats;
  const amocrm = data.amocrm;
  const summary = buildChatSummary(chats);
  document.getElementById('corpus-note').textContent =
    `amoCRM: ${integer.format(amocrm.total ?? 0)} ${dealWord(amocrm.total ?? 0)} · чаты: ${integer.format(summary.uniqueCount)} ${salonWord(summary.uniqueCount)}`;
  renderAmocrm(amocrm);
  renderChatSummary(summary);
  quoteItems = chats.items;
  const salonButton = quoteSortButtons.find(button => button.dataset.quoteSort === 'salon');
  if (salonButton) {
    salonButton.closest('th').setAttribute('aria-sort', 'ascending');
    salonButton.querySelector('.sort-icon').textContent = '↑';
  }
  renderQuotes();
  report.hidden = false;
}

async function loadCorpus() {
  loadStatus.removeAttribute('data-error');
  loadStatus.textContent = 'Загружаю корпус…';
  try {
    const data = await DashboardRuntime.loadRefusals();
    if (!data?.chats || !Array.isArray(data.chats.items) || !Array.isArray(data.chats.reasonOrder)
        || !data?.amocrm || !Array.isArray(data.amocrm.reasons)) {
      throw new Error('invalid');
    }
    display(data);
    loadStatus.textContent = '';
  } catch {
    loadStatus.setAttribute('data-error', '');
    loadStatus.textContent = DashboardRuntime.isStatic()
      ? 'Не удалось расшифровать корпус причин отказа.'
      : 'Не удалось загрузить корпус причин отказа.';
  }
}

for (const button of quoteSortButtons) button.addEventListener('click', handleQuoteSort);
loadCorpus();
