'use strict';

const body = document.querySelector('tbody');
const template = body.firstElementChild.cloneNode(true);
const sortButtons = Array.from(document.querySelectorAll('.sort-button'));
const refreshButton = document.getElementById('refresh');
const refreshStatus = document.getElementById('refresh-status');
const summaryCards = document.querySelectorAll('.summary-card');
const monthNames = new Intl.DateTimeFormat('ru-RU', { month: 'long', timeZone: 'UTC' });
const moscowStampParts = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric', month: 'long', year: 'numeric',
  hour: '2-digit', minute: '2-digit',
  hourCycle: 'h23', timeZone: 'Europe/Moscow',
});
const integer = new Intl.NumberFormat('ru-RU');
const signed = new Intl.NumberFormat('ru-RU', { signDisplay: 'exceptZero' });
const percent = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const metricColumns = new Map([
  [1, 'total'], [2, 'trial'], [3, 'active'], [5, 'paymentError'], [6, 'syncError'], [7, 'disabled'],
]);
let sortColumn = 0;
let ascending = true;

function countAt(row, column) {
  return Number(row.cells[column].querySelector('.metric > span').textContent.replace(/\s/g, ''));
}

function sortValue(row) {
  if (sortColumn === 0) return row.dataset.month;
  if (sortColumn === 4) {
    const trial = countAt(row, 2);
    return trial ? countAt(row, 3) / trial : null;
  }
  return countAt(row, sortColumn);
}

function sortRows() {
  const rows = Array.from(body.rows, row => ({ row, value: sortValue(row) }));
  rows.sort((a, b) => {
    if (a.value === b.value) return a.row.dataset.month.localeCompare(b.row.dataset.month);
    if (a.value === null) return 1;
    if (b.value === null) return -1;
    return (a.value < b.value ? -1 : 1) * (ascending ? 1 : -1);
  });
  body.replaceChildren(...rows.map(({ row }) => row));
}

sortButtons.forEach((button, index) => {
  button.addEventListener('click', () => {
    ascending = index === sortColumn ? !ascending : index === 0;
    sortColumn = index;
    sortButtons.forEach((control, column) => {
      const heading = control.closest('th');
      const icon = control.querySelector('.sort-icon');
      if (column === sortColumn) {
        heading.setAttribute('aria-sort', ascending ? 'ascending' : 'descending');
        icon.textContent = ascending ? '↑' : '↓';
      } else {
        heading.removeAttribute('aria-sort');
        icon.textContent = '↕';
      }
    });
    sortRows();
  });
});

function renderRow(row, previous, firstShown) {
  const element = template.cloneNode(true);
  element.dataset.month = row.month;
  const pending = row.trial < row.connected;
  element.classList.toggle('pending', pending);
  const label = monthNames.format(new Date(`${row.month}-01T00:00:00Z`));
  const year = firstShown || row.month.endsWith('-01') ? ` ${row.month.slice(0, 4)}` : '';
  element.cells[0].textContent = label[0].toUpperCase() + label.slice(1) + year;

  for (const [column, key] of metricColumns) {
    const [value, delta] = element.cells[column].querySelector('.metric').children;
    const cohortMetric = key === 'trial' || key === 'active';
    const change = cohortMetric && (!row.trial || !previous.trial) ? null : row[key] - previous[key];
    value.textContent = integer.format(row[key]);
    delta.textContent = change === null ? '—' : signed.format(change).replace('-', '−');
    delta.classList.toggle('increase', change > 0);
    delta.classList.toggle('decrease', change < 0);
  }

  const conversion = element.cells[4];
  if (row.trial) {
    conversion.textContent = `${percent.format(100 * row.active / row.trial)}%`;
    if (pending) {
      const annotation = document.createElement('span');
      annotation.className = 'conversion-value';
      const marker = document.createElement('sup');
      marker.textContent = '*';
      annotation.append(conversion.textContent, marker);
      conversion.replaceChildren(annotation);
    }
  } else {
    conversion.textContent = '—';
    conversion.setAttribute('aria-label', 'Пока нет данных');
  }
  return element;
}

function displaySummary(summary) {
  for (const card of summaryCards) {
    const count = summary[card.dataset.status];
    card.querySelector('.summary-value').textContent = integer.format(count);
    const share = card.querySelector('.summary-share');
    if (share) {
      share.textContent = summary.total ? `${percent.format(100 * count / summary.total)} %` : '—';
    }
  }
}

function formatMoscowStamp(date) {
  const parts = Object.fromEntries(
    moscowStampParts.formatToParts(date).filter(part => part.type !== 'literal').map(part => [part.type, part.value]),
  );
  return `${parts.day} ${parts.month} ${parts.year} года, ${parts.hour}:${parts.minute} МСК`;
}

function formatDataAsOf(date) {
  return `Данные на ${formatMoscowStamp(date)}`;
}

function displaySnapshot({ snapshot, before, rows, summary }) {
  let total = before;
  const months = rows.map(row => {
    total += row.connected;
    return { ...row, total };
  });
  const nextRows = months.slice(1).map((row, index) => renderRow(row, months[index], index === 0));
  const date = new Date(snapshot);
  body.replaceChildren(...nextRows);
  sortRows();
  if (summary) displaySummary(summary);
  const cohortSnapshot = document.getElementById('cohort-snapshot');
  if (cohortSnapshot) {
    cohortSnapshot.dateTime = date.toISOString();
    cohortSnapshot.textContent = formatDataAsOf(date);
  }
}

async function refreshSnapshot(preferCache = false) {
  refreshButton.disabled = true;
  refreshStatus.removeAttribute('data-error');
  refreshStatus.textContent = preferCache ? 'Загружаю срез…' : 'Запрашиваю данные…';
  try {
    const { data, updated } = await DashboardRuntime.loadSnapshot(null, { preferCache });
    displaySnapshot(data);
    if (DashboardRuntime.isStatic()) DashboardRuntime.showStaticStamp(data);
    else refreshStatus.textContent = updated ? 'Срез обновлён' : '';
  } catch {
    refreshStatus.setAttribute('data-error', '');
    refreshStatus.textContent = DashboardRuntime.isStatic()
      ? 'Не удалось расшифровать срез.'
      : 'БД недоступна. Показан предыдущий срез.';
  } finally {
    refreshButton.disabled = false;
  }
}

DashboardRuntime.prepareStaticUi();
if (DashboardRuntime.isStatic()) {
  refreshSnapshot(true);
} else if (location.protocol === 'http:') {
  document.getElementById('open-live').hidden = true;
  refreshButton.hidden = false;
  let refreshStarted = false;
  refreshButton.addEventListener('click', () => {
    refreshStarted = true;
    refreshSnapshot(false);
  });
  DashboardRuntime.loadSnapshot(null, { preferCache: true })
    .then(({ data }) => { if (data && !refreshStarted) displaySnapshot(data); })
    .catch(() => {});
}
