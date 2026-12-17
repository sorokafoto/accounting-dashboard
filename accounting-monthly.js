'use strict';

const body = document.querySelector('#monthly-table tbody');
const template = body?.firstElementChild?.cloneNode(true) ?? null;
const sortButtons = Array.from(document.querySelectorAll('#monthly-table .sort-button'));
const refreshButton = document.getElementById('refresh');
const refreshStatus = document.getElementById('refresh-status');
const summaryCards = document.querySelectorAll('.summary-card');
const attendanceStatus = document.getElementById('attendance-status');
const attendanceResults = document.getElementById('attendance-results');
const attendanceBreakdown = document.getElementById('attendance-breakdown');
const attendanceGrouping = document.getElementById('attendance-grouping');
const attendanceRows = document.getElementById('attendance-rows');
const attendanceSortButtons = Array.from(document.querySelectorAll('[data-attendance-sort]'));
let attendanceSnapshot;
let attendanceSortKey = 'label';
let attendanceAscending = true;
const debtRows = document.getElementById('debt-rows');
const debtTariffRows = document.getElementById('debt-tariff-rows');
const debtSortButtons = Array.from(document.querySelectorAll('[data-debt-sort]'));
const debtTariffLabels = new Map([
  [1, '~300 ₽'],
  [2, '~599 ₽'],
  ['1', '~300 ₽'],
  ['2', '~599 ₽'],
]);
const debtPeriodControls = document.getElementById('debt-period');
const debtFilterControls = document.getElementById('debt-status-filters');
const debtChart = document.getElementById('debt-chart');
const debtChartFrame = document.getElementById('debt-combo-frame');
const debtCanvas = document.getElementById('debt-combo-canvas');
const debtPointList = document.getElementById('debt-chart-points');
const debtTooltip = document.getElementById('debt-chart-tooltip');
const debtChartDetail = document.getElementById('debt-chart-detail');
const debtChartEmpty = document.getElementById('debt-chart-empty');
const monthNames = new Intl.DateTimeFormat('ru-RU', { month: 'long', timeZone: 'UTC' });
const weekDay = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const dateTick = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
const monthTick = new Intl.DateTimeFormat('ru-RU', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const integer = new Intl.NumberFormat('ru-RU');
const signed = new Intl.NumberFormat('ru-RU', { signDisplay: 'exceptZero' });
const percent = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const metricColumns = new Map([
  [1, 'total'], [2, 'trial'], [3, 'active'], [5, 'paymentError'], [6, 'syncError'], [7, 'disabled'],
]);
const debtStatusLinks = {
  active: '/active',
  trial: '/trial',
  payment_error: '/payment-error',
  sync_failed: '/sync-failed',
  disabled: '/disabled',
};
const debtStatusOrder = {
  active: 1,
  trial: 2,
  payment_error: 3,
  sync_failed: 4,
  disabled: 5,
};
const debtStatusKeys = ['active', 'trial', 'payment_error', 'sync_failed', 'disabled'];
const debtPeriodLabels = {
  day: { delta: 'К прошлому дню' },
  week: { delta: 'К прошлой неделе' },
  month: { delta: 'К прошлому месяцу' },
};
let sortColumn = 0;
let ascending = true;
let debtSortKey = 'status';
let debtAscending = true;
const debtTariffSortButtons = Array.from(document.querySelectorAll('[data-debt-tariff-sort]'));
let debtTariffSortKey = 'tariff';
let debtTariffAscending = true;
let debtSnapshot = null;
let debtPeriod = debtPeriodControls?.querySelector('[aria-pressed="true"]')?.dataset.period ?? 'month';
let debtSelectedStatuses = new Set(debtStatusKeys);
let debtPoints = [];
let debtSelectedPoint;
let debtHoveredPoint;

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

if (body && template) {
  sortButtons.forEach((button, index) => {
    button.addEventListener('click', () => {
      ascending = index === sortColumn ? !ascending : index === 0;
      sortColumn = index;
      DashboardRuntime.setTableSort(sortButtons, sortButtons[sortColumn], ascending);
      sortRows();
    });
  });
}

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
      share.textContent = DashboardRuntime.formatShare(count, summary.total);
    }
  }
}

function attendanceRow(label, metrics, isTotal = false) {
  const row = document.createElement('tr');
  if (isTotal) row.className = 'table-total';
  const heading = document.createElement('th');
  heading.scope = 'row';
  heading.textContent = label;
  row.append(heading);

  for (const key of ['salons', 'bookings', 'arrived', 'cancelled', 'unresolved']) {
    row.insertCell().textContent = integer.format(metrics[key]);
  }
  const rate = row.insertCell();
  rate.textContent = DashboardRuntime.formatShare(metrics.arrived, metrics.known);
  const denominator = document.createElement('span');
  denominator.className = 'attendance-denominator';
  denominator.textContent = `из ${integer.format(metrics.known)}`;
  rate.append(denominator);
  return row;
}

function renderAttendanceRows() {
  const dimension = attendanceGrouping.value;
  const rows = [...attendanceSnapshot.dimensions[dimension]];
  if (attendanceSortKey === 'label') {
    if (!attendanceAscending) rows.reverse();
  } else {
    rows.sort((a, b) => {
      const left = a[attendanceSortKey];
      const right = b[attendanceSortKey];
      if (left == null || right == null) return Number(left == null) - Number(right == null);
      return (left - right) * (attendanceAscending ? 1 : -1);
    });
  }
  document.getElementById('attendance-group-label').textContent =
    attendanceGrouping.selectedOptions[0].textContent;
  attendanceRows.replaceChildren(
    ...rows.map(row => attendanceRow(row.label, row)),
    attendanceRow('Всего', attendanceSnapshot.total, true),
  );
  DashboardRuntime.setTableSort(
    attendanceSortButtons,
    attendanceSortButtons.find(button => button.dataset.attendanceSort === attendanceSortKey),
    attendanceAscending,
  );
}

function displayAttendance(attendance) {
  attendanceSnapshot = attendance;
  const total = attendance?.total;
  attendanceResults.hidden = !total;
  attendanceStatus.hidden = Boolean(total) && !attendance.stale;
  if (!total) {
    attendanceStatus.textContent = attendance?.unavailable ? 'Не удалось обновить доходимость. Нет данных.' : 'Нет данных';
    return;
  }

  if (attendance.stale) {
    const stamp = DashboardRuntime.formatDataAsOf(new Date(attendance.asOf));
    attendanceStatus.textContent = `Не удалось обновить доходимость. ${stamp}.`;
  }
  attendanceBreakdown.hidden = total.bookings === 0;
  document.getElementById('attendance-empty').hidden = total.bookings > 0;
  if (total.bookings > 0) renderAttendanceRows();
}

attendanceGrouping.addEventListener('change', () => {
  attendanceSortKey = 'label';
  attendanceAscending = true;
  renderAttendanceRows();
});

for (const button of attendanceSortButtons) {
  button.addEventListener('click', () => {
    const key = button.dataset.attendanceSort;
    attendanceAscending = key === attendanceSortKey ? !attendanceAscending : key === 'label';
    attendanceSortKey = key;
    renderAttendanceRows();
  });
}

function debtTariffLabel(tariff) {
  if (tariff === null || tariff === undefined || tariff === '') return 'Не указан';
  return debtTariffLabels.get(tariff) ?? String(tariff);
}

function debtSortValue(row) {
  const amount = Number(row.debt) || 0;
  if (debtSortKey === 'status') return debtStatusOrder[row.status] ?? 99;
  if (debtSortKey === 'debt' || debtSortKey === 'share') return amount;
  if (debtSortKey === 'salonsWithDebt') return Number(row.salonsWithDebt) || 0;
  return amount;
}

function updateDebtSortHeaders() {
  DashboardRuntime.setTableSort(
    debtSortButtons,
    debtSortButtons.find(button => button.dataset.debtSort === debtSortKey),
    debtAscending,
  );
}

function debtTariffSortValue(row) {
  const amount = Number(row.debt) || 0;
  if (debtTariffSortKey === 'tariff') {
    const tariff = row.tariff;
    if (tariff === null || tariff === undefined || tariff === '') return 99;
    return Number(tariff) || 99;
  }
  if (debtTariffSortKey === 'debt' || debtTariffSortKey === 'share') return amount;
  if (debtTariffSortKey === 'salonsWithDebt') return Number(row.salonsWithDebt) || 0;
  return amount;
}

function updateDebtTariffSortHeaders() {
  DashboardRuntime.setTableSort(
    debtTariffSortButtons,
    debtTariffSortButtons.find(button => button.dataset.debtTariffSort === debtTariffSortKey),
    debtTariffAscending,
  );
}

function displayDebtTariff(debt = debtSnapshot) {
  if (!debtTariffRows) return;
  const rows = Array.isArray(debt?.tariffRows) ? debt.tariffRows : null;
  if (!rows) {
    debtTariffRows.replaceChildren();
    const empty = document.createElement('tr');
    empty.className = 'table-total';
    empty.innerHTML = '<th scope="row">Всего</th><td>—</td><td>—</td><td>—</td>';
    debtTariffRows.append(empty);
    updateDebtTariffSortHeaders();
    return;
  }

  const total = Number(debt.total) || rows.reduce((sum, row) => sum + (Number(row.debt) || 0), 0);
  const totalSalons = rows.reduce((sum, row) => sum + (Number(row.salonsWithDebt) || 0), 0);
  const fragment = document.createDocumentFragment();
  const totalRow = document.createElement('tr');
  totalRow.className = 'table-total';
  totalRow.innerHTML = [
    '<th scope="row">Всего</th>',
    `<td>${DashboardRuntime.formatDebt(total)}</td>`,
    `<td>${DashboardRuntime.formatShare(total, total)}</td>`,
    `<td>${integer.format(totalSalons)}</td>`,
  ].join('');
  const sorted = [...rows].sort((a, b) => {
    const left = debtTariffSortValue(a);
    const right = debtTariffSortValue(b);
    if (left === right) {
      return String(debtTariffLabel(a.tariff)).localeCompare(String(debtTariffLabel(b.tariff)), 'ru')
        * (debtTariffAscending ? 1 : -1);
    }
    return (left < right ? -1 : 1) * (debtTariffAscending ? 1 : -1);
  });
  for (const row of sorted) {
    const amount = Number(row.debt) || 0;
    const share = DashboardRuntime.formatShare(amount, total);
    const tr = document.createElement('tr');
    tr.innerHTML = [
      `<th scope="row">${debtTariffLabel(row.tariff)}</th>`,
      `<td>${DashboardRuntime.formatDebt(amount)}</td>`,
      `<td>${share}</td>`,
      `<td>${integer.format(Number(row.salonsWithDebt) || 0)}</td>`,
    ].join('');
    fragment.append(tr);
  }

  fragment.append(totalRow);
  debtTariffRows.replaceChildren(fragment);
  updateDebtTariffSortHeaders();
}

function displayDebt(debt = debtSnapshot) {
  if (!debtRows) return;
  debtSnapshot = debt && Array.isArray(debt.rows) ? debt : null;
  if (!debtSnapshot) {
    debtRows.replaceChildren();
    const empty = document.createElement('tr');
    empty.className = 'table-total';
    empty.innerHTML = '<th scope="row">Всего</th><td>—</td><td>—</td><td>—</td>';
    debtRows.append(empty);
    updateDebtSortHeaders();
    displayDebtTariff(null);
    return;
  }

  const total = Number(debtSnapshot.total) || 0;
  const totalSalons = debtSnapshot.rows.reduce(
    (sum, row) => sum + (Number(row.salonsWithDebt) || 0),
    0,
  );
  const sorted = [...debtSnapshot.rows].sort((a, b) => {
    const left = debtSortValue(a);
    const right = debtSortValue(b);
    if (left === right) {
      return String(a.status).localeCompare(String(b.status)) * (debtAscending ? 1 : -1);
    }
    return (left < right ? -1 : 1) * (debtAscending ? 1 : -1);
  });

  const fragment = document.createDocumentFragment();
  const totalRow = document.createElement('tr');
  totalRow.className = 'table-total';
  totalRow.innerHTML = [
    '<th scope="row">Всего</th>',
    `<td>${DashboardRuntime.formatDebt(total)}</td>`,
    `<td>${DashboardRuntime.formatShare(total, total)}</td>`,
    `<td>${integer.format(totalSalons)}</td>`,
  ].join('');
  for (const row of sorted) {
    const amount = Number(row.debt) || 0;
    const share = DashboardRuntime.formatShare(amount, total);
    const href = debtStatusLinks[row.status];
    const statusCell = href
      ? `<a class="debt-status-link" href="${href}">${row.status}</a>`
      : row.status;
    const tr = document.createElement('tr');
    tr.innerHTML = [
      `<th scope="row">${statusCell}</th>`,
      `<td>${DashboardRuntime.formatDebt(amount)}</td>`,
      `<td>${share}</td>`,
      `<td>${integer.format(Number(row.salonsWithDebt) || 0)}</td>`,
    ].join('');
    fragment.append(tr);
  }

  fragment.append(totalRow);
  debtRows.replaceChildren(fragment);
  updateDebtSortHeaders();
  displayDebtTariff(debtSnapshot);
}

debtSortButtons.forEach(button => {
  button.addEventListener('click', () => {
    const key = button.dataset.debtSort;
    debtAscending = key === debtSortKey ? !debtAscending : key === 'status';
    debtSortKey = key;
    displayDebt();
  });
});

debtTariffSortButtons.forEach(button => {
  button.addEventListener('click', () => {
    const key = button.dataset.debtTariffSort;
    debtTariffAscending = key === debtTariffSortKey ? !debtTariffAscending : key === 'tariff';
    debtTariffSortKey = key;
    displayDebtTariff();
  });
});

function formatChange(change) {
  return change === null ? '—' : signed.format(change).replace('-', '−');
}

function debtAmount(byStatus) {
  if (!byStatus) return null;
  return debtStatusKeys.reduce(
    (sum, status) => sum + (debtSelectedStatuses.has(status) ? Number(byStatus[status]) || 0 : 0),
    0,
  );
}

function debtSeries() {
  if (debtPeriod === 'day') return debtSnapshot?.days ?? [];
  if (debtPeriod === 'week') return debtSnapshot?.weeks ?? [];
  return debtSnapshot?.months ?? [];
}

function debtPeriodRange(point) {
  if (debtPeriod === 'day') {
    return weekDay.format(new Date(`${point.day}T00:00:00Z`))
      + (point.current ? ' (сегодня)' : '');
  }
  if (debtPeriod === 'week') {
    const start = new Date(`${point.week}T00:00:00Z`);
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 6);
    return `${weekDay.format(start)}–${weekDay.format(end)}${point.current ? ' (текущая неделя)' : ''}`;
  }
  return monthTick.format(new Date(`${point.month}T00:00:00Z`)).replace(/\s*г\.$/, '')
    + (point.current ? ' (текущий месяц)' : '');
}

function enrichDebtPoints(raw) {
  let previous = null;
  return raw.map(point => {
    const amount = debtAmount(point.byStatus);
    const delta = amount === null || previous === null ? null : amount - previous;
    if (amount !== null) previous = amount;
    return { ...point, amount, delta };
  });
}

function debtAxisCeiling(maximum) {
  if (maximum <= 0) return 1;
  const roughStep = Math.max(1, maximum / 4);
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const step = [1, 2, 2.5, 5, 10].map(size => size * magnitude).find(size => size >= roughStep);
  return step * 4;
}

function debtTraceLine(context, points) {
  context.beginPath();
  context.moveTo(points[0].x, points[0].y);
  for (let index = 1; index < points.length; index++) {
    const before = points[index - 1];
    const after = points[index];
    const center = (before.x + after.x) / 2;
    context.bezierCurveTo(center, before.y, center, after.y, after.x, after.y);
  }
}

function debtTraceSegments(context, points, baseline, color) {
  const segments = [[]];
  for (const point of points) {
    const segment = segments.at(-1);
    if (point.y !== null) segment.push(point);
    else if (segment.length) segments.push([]);
  }
  context.strokeStyle = color;
  context.fillStyle = color;
  context.lineWidth = 2.5;
  for (const segment of segments.filter(points => points.length > 1)) {
    const first = segment[0];
    const last = segment.at(-1);
    debtTraceLine(context, segment);
    context.lineTo(last.x, baseline);
    context.lineTo(first.x, baseline);
    context.closePath();
    context.globalAlpha = 0.14;
    context.fill();
    context.globalAlpha = 1;
    debtTraceLine(context, segment);
    context.stroke();
  }
  for (const segment of segments.filter(points => points.length === 1)) {
    context.beginPath();
    context.arc(segment[0].x, segment[0].y, 3, 0, 2 * Math.PI);
    context.fill();
  }
}

function drawDebtChart() {
  if (!debtCanvas || !debtChartFrame || !debtPointList) return;
  const width = debtCanvas.clientWidth;
  const height = debtCanvas.clientHeight;
  const observed = debtPoints.flatMap((point, index) => point.amount === null ? [] : [index]);
  if (!observed.length || !width || !height) {
    const context = debtCanvas.getContext('2d');
    if (context) {
      debtCanvas.width = Math.round(width * (window.devicePixelRatio || 1));
      debtCanvas.height = Math.round(height * (window.devicePixelRatio || 1));
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, debtCanvas.width, debtCanvas.height);
    }
    return;
  }

  const density = window.devicePixelRatio || 1;
  debtCanvas.width = Math.round(width * density);
  debtCanvas.height = Math.round(height * density);
  const context = debtCanvas.getContext('2d');
  context.scale(density, density);

  const styles = getComputedStyle(debtChartFrame);
  const color = token => styles.getPropertyValue(token).trim();
  const normalFont = `12px ${styles.fontFamily || 'sans-serif'}`;
  const labelFont = `600 ${normalFont}`;
  const left = debtPointList.offsetLeft;
  const right = left + debtPointList.clientWidth;
  const stepX = (right - left) / debtPoints.length;
  const top = 22;
  const bottom = height - 22;
  const leftMax = debtAxisCeiling(Math.max(...observed.map(index => debtPoints[index].amount)));
  const areaY = amount => bottom - amount / leftMax * (bottom - top);
  const points = debtPoints.map((point, index) => ({
    x: left + (index + 0.5) * stepX,
    y: point.amount === null ? null : areaY(point.amount),
  }));

  const activeKey = debtHoveredPoint ?? debtSelectedPoint;
  const activeIndex = debtPoints.findIndex(point => point[debtPeriod] === activeKey);
  if (activeIndex >= 0) {
    context.fillStyle = color('--pending');
    context.fillRect(left + activeIndex * stepX, top, stepX, bottom - top);
  }

  context.font = normalFont;
  context.textBaseline = 'middle';
  context.textAlign = 'right';
  for (let tick = 0; tick <= 4; tick++) {
    const value = leftMax * tick / 4;
    const y = areaY(value);
    context.beginPath();
    context.strokeStyle = color('--rule');
    context.moveTo(left, y);
    context.lineTo(right, y);
    context.stroke();
    context.fillStyle = color('--muted');
    context.fillText(integer.format(Math.round(value)), left - 8, y);
  }

  debtTraceSegments(context, points, bottom, color('--chart-line') || color('--accent'));
  const first = observed[0];
  const peak = observed.reduce(
    (best, index) => debtPoints[index].amount >= debtPoints[best].amount ? index : best,
    first,
  );
  context.textAlign = 'center';
  context.font = labelFont;
  context.fillStyle = color('--accent');
  const labels = new Map();
  for (const index of new Set([observed.at(-1), peak, first])) {
    const text = DashboardRuntime.formatDebt(debtPoints[index].amount);
    const halfWidth = context.measureText(text).width / 2;
    const x = Math.min(Math.max(points[index].x, left + halfWidth), right - halfWidth);
    const start = x - halfWidth;
    const end = x + halfWidth;
    const overlaps = [...labels.values()].some(label => start < label.end + 8 && end > label.start - 8);
    if (!overlaps) labels.set(index, { text, x, start, end });
  }
  for (const index of observed) {
    const point = points[index];
    const label = labels.get(index);
    context.beginPath();
    context.arc(point.x, point.y, label ? 3 : 2, 0, 2 * Math.PI);
    context.fill();
    if (label) context.fillText(label.text, label.x, point.y - 11);
  }

  context.font = normalFont;
  context.fillStyle = color('--muted');
  debtPoints.forEach((point, index) => {
    const date = new Date(`${point[debtPeriod]}T00:00:00Z`);
    const label = debtPeriod === 'month'
      ? monthTick.format(date).replace(/\s*г\.$/, '')
      : dateTick.format(date);
    context.fillText(label + (point.current ? '*' : ''), points[index].x, height - 8);
  });
}

function debtSourceLabel(point) {
  if (point.amount === null) return null;
  if (point.source === 'snapshot') return 'срез';
  if (point.source === 'estimate') return 'оценка';
  return null;
}

function describeDebtPoint(point) {
  if (point.amount === null) return `${debtPeriodRange(point)} · Нет данных`;
  const labels = debtPeriodLabels[debtPeriod];
  const source = debtSourceLabel(point);
  const sourceBit = source ? ` · ${source}` : '';
  return `${debtPeriodRange(point)} · ${DashboardRuntime.formatDebt(point.amount)} · ${labels.delta} ${formatChange(point.delta)}${sourceBit}`;
}

function showDebtTooltip(control, point) {
  debtHoveredPoint = point[debtPeriod];
  document.getElementById('debt-tooltip-period').textContent = debtPeriodRange(point);
  const source = debtSourceLabel(point);
  document.getElementById('debt-tooltip-amount').textContent = point.amount === null
    ? 'Долг —'
    : `Долг ${DashboardRuntime.formatDebt(point.amount)}${source ? ` (${source})` : ''}`;
  document.getElementById('debt-tooltip-delta').textContent =
    `${debtPeriodLabels[debtPeriod].delta} ${formatChange(point.delta)}`;
  document.getElementById('debt-tooltip-note').textContent = point.source === 'snapshot' && point.snapshot
    ? DashboardRuntime.formatDataAsOf(new Date(point.snapshot))
    : point.source === 'estimate'
      ? 'Оценка по оплатам и звонкам × текущий тариф.'
      : 'За этот период данных нет.';
  debtTooltip.hidden = false;
  const target = debtPointList.offsetLeft + control.offsetLeft + control.offsetWidth / 2;
  const min = debtChart.scrollLeft + 6;
  const max = debtChart.scrollLeft + debtChart.clientWidth - debtTooltip.offsetWidth - 6;
  debtTooltip.style.left = `${Math.max(min, Math.min(target - debtTooltip.offsetWidth / 2, max))}px`;
  drawDebtChart();
}

function hideDebtTooltip() {
  debtTooltip.hidden = true;
  debtHoveredPoint = undefined;
  drawDebtChart();
}

function updateDebtFilterButtons() {
  if (!debtFilterControls) return;
  const allOn = debtStatusKeys.every(status => debtSelectedStatuses.has(status));
  for (const button of debtFilterControls.querySelectorAll('.flow-toggle')) {
    if (button.dataset.debtFilter === 'all') {
      button.setAttribute('aria-pressed', allOn ? 'true' : 'false');
    } else if (button.dataset.status) {
      button.setAttribute('aria-pressed', debtSelectedStatuses.has(button.dataset.status) ? 'true' : 'false');
    }
  }
}

function renderDebtChart() {
  if (!debtPointList || !debtChart) return;
  debtPoints = enrichDebtPoints(debtSeries());
  const hasData = debtPoints.some(point => point.amount !== null);
  debtChart.hidden = !hasData;
  if (debtChartDetail) debtChartDetail.hidden = !hasData;
  if (debtChartEmpty) {
    debtChartEmpty.hidden = hasData;
    debtChartEmpty.textContent = debtSnapshot?.estimateUnavailable
      ? 'Оценку построить не удалось. Будут видны только живые срезы после обновления.'
      : 'Не удалось построить оценку и нет сохранённых срезов.';
  }
  if (!hasData) {
    debtPointList.replaceChildren();
    drawDebtChart();
    if (debtChartDetail) debtChartDetail.textContent = '';
    return;
  }

  const columnWidth = debtPeriod === 'day' ? 36 : 52;
  debtChartFrame.style.minWidth = `${Math.max(440, debtPoints.length * columnWidth + 104)}px`;
  const selected = debtPoints.find(point => point[debtPeriod] === debtSelectedPoint)
    ?? debtPoints.find(point => point.amount !== null && point.current)
    ?? debtPoints.filter(point => point.amount !== null).at(-1);

  const buttons = debtPoints.map(point => {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = 'week';
    control.dataset.period = point[debtPeriod];
    control.setAttribute('aria-label', describeDebtPoint(point));
    control.setAttribute('aria-pressed', point === selected ? 'true' : 'false');
    control.addEventListener('click', () => {
      debtSelectedPoint = point[debtPeriod];
      for (const item of debtPointList.children) {
        item.setAttribute('aria-pressed', item.dataset.period === debtSelectedPoint ? 'true' : 'false');
      }
      if (debtChartDetail) debtChartDetail.textContent = describeDebtPoint(point);
      drawDebtChart();
    });
    control.addEventListener('mouseenter', () => showDebtTooltip(control, point));
    control.addEventListener('mouseleave', hideDebtTooltip);
    control.addEventListener('focus', () => showDebtTooltip(control, point));
    control.addEventListener('blur', hideDebtTooltip);
    return control;
  });
  debtPointList.replaceChildren(...buttons);
  debtSelectedPoint = selected?.[debtPeriod];
  if (debtChartDetail) debtChartDetail.textContent = selected ? describeDebtPoint(selected) : '';
  requestAnimationFrame(drawDebtChart);
}

function displayDebtChart(debt = debtSnapshot) {
  if (debt && (Array.isArray(debt.days) || Array.isArray(debt.weeks) || Array.isArray(debt.months))) {
    debtSnapshot = { ...debtSnapshot, ...debt };
  }
  updateDebtFilterButtons();
  renderDebtChart();
}

if (debtPeriodControls) {
  debtPeriodControls.addEventListener('click', event => {
    const button = event.target.closest('[data-period]');
    if (!button) return;
    const period = button.dataset.period;
    if (period === debtPeriod) return;
    debtPeriod = period;
    debtSelectedPoint = undefined;
    for (const control of debtPeriodControls.querySelectorAll('.flow-toggle')) {
      control.setAttribute('aria-pressed', control.dataset.period === debtPeriod ? 'true' : 'false');
    }
    renderDebtChart();
  });
}

if (debtFilterControls) {
  debtFilterControls.addEventListener('click', event => {
    const button = event.target.closest('.flow-toggle');
    if (!button) return;
    if (button.dataset.debtFilter === 'all') {
      const allOn = debtStatusKeys.every(status => debtSelectedStatuses.has(status));
      debtSelectedStatuses = allOn ? new Set() : new Set(debtStatusKeys);
    } else if (button.dataset.status) {
      if (debtSelectedStatuses.has(button.dataset.status)) debtSelectedStatuses.delete(button.dataset.status);
      else debtSelectedStatuses.add(button.dataset.status);
    }
    updateDebtFilterButtons();
    renderDebtChart();
  });
}

window.addEventListener('resize', () => {
  if (debtPoints.length) drawDebtChart();
});
window.addEventListener('dashboard:themechange', () => {
  if (debtPoints.length) drawDebtChart();
});

const discountStatusKeys = ['trial', 'active', 'payment_error', 'sync_failed', 'disabled'];
const discountFocusValues = new Set([0, 5]);
const discountFilterControls = document.getElementById('discount-status-filters');
const discountHead = document.getElementById('discount-head');
const discountBody = document.getElementById('discount-rows');
let discountSnapshot = null;
let discountSelectedStatuses = new Set(discountStatusKeys);
let discountSortKey = 'status';
let discountAscending = true;

function discountLabel(value) {
  return value === null ? 'Не задана' : `${integer.format(value)}%`;
}

function discountKey(value) {
  return value === null ? 'null' : String(value);
}

function salonsWord(count) {
  const tail = count % 100;
  if (tail >= 11 && tail <= 14) return 'салонов';
  const last = count % 10;
  if (last === 1) return 'салон';
  return last >= 2 && last <= 4 ? 'салона' : 'салонов';
}

function discountModel() {
  const rows = discountSnapshot.rows;
  const values = [...new Set(rows.map(row => row.discount))]
    .sort((a, b) => (a === null) - (b === null) || a - b);
  const cell = new Map(rows.map(row => [`${row.status}|${discountKey(row.discount)}`, row.salons]));
  const count = (status, value) => cell.get(`${status}|${discountKey(value)}`) ?? 0;
  const selected = discountStatusKeys.filter(status => discountSelectedStatuses.has(status));
  const selectedCount = value => selected.reduce((sum, status) => sum + count(status, value), 0);
  return { values, count, selectedCount, selectedTotal: values.reduce((sum, value) => sum + selectedCount(value), 0) };
}

function renderDiscountKpis(model) {
  const kpis = document.getElementById('discount-kpis');
  const zero = model.selectedCount(0);
  const five = model.selectedCount(5);
  const items = [
    ['Скидка 0%', zero],
    ['Скидка 5%', five],
    ['Скидка 0% или 5%', zero + five],
  ];
  kpis.replaceChildren(...items.map(([title, value]) => {
    const wrapper = document.createElement('div');
    const dt = document.createElement('dt');
    dt.textContent = title;
    const dd = document.createElement('dd');
    const number = document.createElement('span');
    number.className = 'kpi-value';
    number.textContent = integer.format(value);
    const caption = document.createElement('span');
    caption.className = 'kpi-caption';
    caption.textContent = `${DashboardRuntime.formatShare(value, model.selectedTotal)} от выбранных`;
    dd.append(number, caption);
    wrapper.append(dt, dd);
    return wrapper;
  }));
}

function renderDiscountChart(model) {
  const chart = document.getElementById('discount-chart');
  const empty = document.getElementById('discount-chart-empty');
  const scroll = document.getElementById('discount-chart-scroll');
  const hasData = model.selectedTotal > 0;
  empty.hidden = hasData;
  scroll.hidden = !hasData;
  if (!hasData) {
    chart.replaceChildren();
    return;
  }
  const maximum = Math.max(...model.values.map(model.selectedCount));
  chart.replaceChildren(...model.values.map(value => {
    const salons = model.selectedCount(value);
    const description = `${discountLabel(value)}: ${integer.format(salons)} ${salonsWord(salons)}, `
      + `${DashboardRuntime.formatShare(salons, model.selectedTotal)} выбранных`;
    const column = document.createElement('div');
    column.className = 'discount-col';
    if (discountFocusValues.has(value)) column.classList.add('discount-col--focus');
    column.setAttribute('role', 'img');
    column.setAttribute('aria-label', description);
    column.title = description;
    const countLabel = document.createElement('span');
    countLabel.className = 'discount-col-count';
    countLabel.textContent = integer.format(salons);
    const bar = document.createElement('div');
    bar.className = 'discount-col-bar';
    bar.style.height = salons > 0 ? `calc(var(--discount-bar-height) * ${salons / maximum})` : '0';
    const label = document.createElement('span');
    label.className = 'discount-col-label';
    label.textContent = discountLabel(value);
    column.append(countLabel, bar, label);
    return column;
  }));
}

function discountSortValue(status, model) {
  if (discountSortKey === 'status') return discountStatusKeys.indexOf(status);
  if (discountSortKey === 'total') return model.values.reduce((sum, value) => sum + model.count(status, value), 0);
  const value = model.values.find(item => discountKey(item) === discountSortKey);
  return value === undefined ? 0 : model.count(status, value);
}

function renderDiscountTable(model) {
  const headRow = document.createElement('tr');
  const addHeader = (key, text, className) => {
    const th = document.createElement('th');
    th.scope = 'col';
    if (className) th.className = className;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'sort-button';
    button.dataset.discountSort = key;
    button.append(text);
    const icon = document.createElement('span');
    icon.className = 'sort-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = '↕';
    button.append(icon);
    th.append(button);
    headRow.append(th);
  };
  addHeader('status', 'Статус');
  for (const value of model.values) {
    addHeader(discountKey(value), discountLabel(value), discountFocusValues.has(value) ? 'discount-focus-col' : '');
  }
  addHeader('total', 'Всего');
  discountHead.replaceChildren(headRow);

  const statuses = [...discountStatusKeys].sort((a, b) => {
    const left = discountSortValue(a, model);
    const right = discountSortValue(b, model);
    if (left === right) return discountStatusKeys.indexOf(a) - discountStatusKeys.indexOf(b);
    return (left < right ? -1 : 1) * (discountAscending ? 1 : -1);
  });
  const fragment = document.createDocumentFragment();
  const columnTotals = new Map(model.values.map(value => [value, 0]));
  let grandTotal = 0;
  for (const status of statuses) {
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    th.scope = 'row';
    th.textContent = status;
    tr.append(th);
    let rowTotal = 0;
    for (const value of model.values) {
      const salons = model.count(status, value);
      rowTotal += salons;
      columnTotals.set(value, columnTotals.get(value) + salons);
      const td = document.createElement('td');
      if (discountFocusValues.has(value)) td.className = 'discount-focus-col';
      td.textContent = integer.format(salons);
      tr.append(td);
    }
    grandTotal += rowTotal;
    const totalCell = document.createElement('td');
    totalCell.textContent = integer.format(rowTotal);
    tr.append(totalCell);
    fragment.append(tr);
  }
  const totalRow = document.createElement('tr');
  totalRow.className = 'table-total';
  const totalHeading = document.createElement('th');
  totalHeading.scope = 'row';
  totalHeading.textContent = 'Всего';
  totalRow.append(totalHeading);
  for (const value of model.values) {
    const td = document.createElement('td');
    if (discountFocusValues.has(value)) td.className = 'discount-focus-col';
    td.textContent = integer.format(columnTotals.get(value));
    totalRow.append(td);
  }
  const grand = document.createElement('td');
  grand.textContent = integer.format(grandTotal);
  totalRow.append(grand);
  fragment.append(totalRow);
  discountBody.replaceChildren(fragment);

  const buttons = Array.from(discountHead.querySelectorAll('[data-discount-sort]'));
  DashboardRuntime.setTableSort(
    buttons,
    buttons.find(button => button.dataset.discountSort === discountSortKey),
    discountAscending,
  );
}

function updateDiscountFilterButtons() {
  const allOn = discountStatusKeys.every(status => discountSelectedStatuses.has(status));
  for (const button of discountFilterControls.querySelectorAll('.flow-toggle')) {
    if (button.dataset.discountFilter === 'all') {
      button.setAttribute('aria-pressed', allOn ? 'true' : 'false');
    } else if (button.dataset.status) {
      button.setAttribute('aria-pressed', discountSelectedStatuses.has(button.dataset.status) ? 'true' : 'false');
    }
  }
}

function renderDiscounts() {
  const model = discountModel();
  renderDiscountKpis(model);
  renderDiscountChart(model);
  renderDiscountTable(model);
}

function displayDiscounts(discounts) {
  if (!discountFilterControls) return;
  const status = document.getElementById('discount-status');
  const results = document.getElementById('discount-results');
  const warning = document.getElementById('discount-warning');
  if (!Array.isArray(discounts?.rows) || !discounts.rows.length) {
    discountSnapshot = null;
    results.hidden = true;
    status.hidden = false;
    status.textContent = discounts?.unavailable
      ? 'Не удалось собрать скидки. Нет данных.'
      : 'Нет данных. Обновите срез.';
    return;
  }
  discountSnapshot = discounts;
  status.hidden = true;
  results.hidden = false;
  warning.hidden = !discounts.mismatch;
  warning.textContent = discounts.mismatch
    ? `Сумма по скидкам (${integer.format(discounts.total)}) не совпадает с числом салонов в сводке (${integer.format(discounts.expectedTotal)}). Данные могут быть неполными.`
    : '';
  renderDiscounts();
}

if (discountFilterControls) {
  discountFilterControls.addEventListener('click', event => {
    const button = event.target.closest('.flow-toggle');
    if (!button || !discountSnapshot) return;
    if (button.dataset.discountFilter === 'all') {
      const allOn = discountStatusKeys.every(status => discountSelectedStatuses.has(status));
      discountSelectedStatuses = allOn ? new Set() : new Set(discountStatusKeys);
    } else if (button.dataset.status) {
      if (discountSelectedStatuses.has(button.dataset.status)) discountSelectedStatuses.delete(button.dataset.status);
      else discountSelectedStatuses.add(button.dataset.status);
    }
    updateDiscountFilterButtons();
    renderDiscounts();
  });
  discountHead.addEventListener('click', event => {
    const button = event.target.closest('[data-discount-sort]');
    if (!button || !discountSnapshot) return;
    const key = button.dataset.discountSort;
    discountAscending = key === discountSortKey ? !discountAscending : key === 'status';
    discountSortKey = key;
    renderDiscounts();
  });
}

function displaySnapshot({ snapshot, before, rows, summary, debt, attendance, discounts }) {
  const date = new Date(snapshot);
  if (body && template && Array.isArray(rows)) {
    let total = before;
    const months = rows.map(row => {
      total += row.connected;
      return { ...row, total };
    });
    const nextRows = months.slice(1).map((row, index) => renderRow(row, months[index], index === 0));
    body.replaceChildren(...nextRows);
    sortRows();
  }
  if (summary) displaySummary(summary);
  displayAttendance(attendance);
  displayDebt(debt);
  displayDebtChart(debt);
  displayDiscounts(discounts);
  const cohortSnapshot = document.getElementById('cohort-snapshot');
  if (cohortSnapshot) {
    cohortSnapshot.dateTime = date.toISOString();
    cohortSnapshot.textContent = DashboardRuntime.formatDataAsOf(date);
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
    DashboardRuntime.showSnapshotError(refreshStatus, !DashboardRuntime.isStatic());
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
    .catch(() => { if (!refreshStarted) DashboardRuntime.showSnapshotError(refreshStatus, true); });
}
