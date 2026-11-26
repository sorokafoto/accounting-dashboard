'use strict';

const refresh = document.getElementById('refresh');
const refreshStatus = document.getElementById('refresh-status');
const report = document.getElementById('report');
const statusList = document.getElementById('weeks');
const statusDetail = document.getElementById('week-detail');
const chart = document.getElementById('chart');
const chartFrame = document.getElementById('combo-frame');
const canvas = document.getElementById('combo-canvas');
const tooltip = document.getElementById('chart-tooltip');
const reasonRows = document.getElementById('reason-rows');
const salonRows = document.getElementById('salon-rows');
const downloadSalons = document.getElementById('download-salons');
const salonSortButtons = Array.from(document.querySelectorAll('[data-salon-sort]'));
const salonPagination = document.getElementById('salon-pagination');
const salonPageInfo = document.getElementById('salon-page-info');
const salonPrev = document.getElementById('salon-prev');
const salonNext = document.getElementById('salon-next');
const salonReasonFilterGroup = document.getElementById('salon-reason-filter');
const salonsEmpty = document.getElementById('salons-empty');
const salonsPerPage = 25;
const flowGrid = document.getElementById('flow-grid');
const flowScroll = document.getElementById('flows-scroll');
const flowDetail = document.getElementById('flow-detail');
const integer = new Intl.NumberFormat('ru-RU');
const money = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
const salonCollator = new Intl.Collator('ru-RU', { numeric: true, sensitivity: 'base' });
const signed = new Intl.NumberFormat('ru-RU', { signDisplay: 'exceptZero' });
const percent = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const moscowStampParts = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric', month: 'long', year: 'numeric',
  hour: '2-digit', minute: '2-digit',
  hourCycle: 'h23', timeZone: 'Europe/Moscow',
});

function formatMoscowStamp(date) {
  const parts = Object.fromEntries(
    moscowStampParts.formatToParts(date).filter(part => part.type !== 'literal').map(part => [part.type, part.value]),
  );
  return `${parts.day} ${parts.month} ${parts.year} года, ${parts.hour}:${parts.minute} МСК`;
}

function formatDataAsOf(date) {
  return `Данные на ${formatMoscowStamp(date)}`;
}
const exportDate = new Intl.DateTimeFormat('sv-SE', {
  year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Europe/Moscow',
});
const weekDay = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
const monthTick = new Intl.DateTimeFormat('ru-RU', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const monthTitle = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const statusLabels = {
  week: {
    delta: 'К прошлой неделе',
    legend: 'Дельта к прошлой неделе',
  },
  day: {
    delta: 'К прошлому дню',
    legend: 'Дельта к прошлому дню',
  },
  month: {
    delta: 'К прошлому месяцу',
    legend: 'Дельта к прошлому месяцу',
  },
};
const reasonLabels = new Map([
  ['insufficient_funds', 'Недостаточно средств'],
  ['card_unavailable', 'Карта недоступна'],
  ['non_retryable_decline', 'Отказ без возможности повтора'],
  ['exhausted', 'Исчерпаны попытки списания'],
  ['unclassified_decline', 'Провайдер не указал причину'],
  ['no_linked_decline', 'Не найдена связанная неуспешная попытка'],
]);
const tariffLabels = new Map([
  [1, '~300 ₽'],
  [2, '~599 ₽'],
  ['1', '~300 ₽'],
  ['2', '~599 ₽'],
]);
const phoneSources = new Map([
  ['lead_main', 'Основной контакт (ОП)'],
  ['organization', 'Общий телефон салона'],
]);
let selectedStatus;
let hoveredStatus;
let statusPoints = [];
let statusData;
let statusPeriod = 'day';
let journalDays = [];
let flowPeriod = 'week';
let selectedFlow;
let salonSnapshot;
let salonSortColumn = 'daysInStatus';
let salonSortAscending = false;
let salonPage = 1;
let salonReasonFilter = null;

function formatChange(change) {
  return change === null ? '—' : signed.format(change).replace('-', '−');
}

function weekRange(week) {
  const start = new Date(`${week.week}T00:00:00Z`);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6);
  return `${weekDay.format(start)}–${weekDay.format(end)}${week.current ? ' (текущая неделя)' : ''}`;
}

function statusRange(point) {
  if (statusPeriod === 'week') return weekRange(point);
  if (statusPeriod === 'day') {
    return weekDay.format(new Date(`${point.day}T00:00:00Z`)) + (point.current ? ' (сегодня)' : '');
  }
  const label = monthTitle.format(new Date(`${point.month}T00:00:00Z`));
  return label + (point.current ? ' (текущий месяц)' : '');
}

function describeStatus(point) {
  if (point.count === null) return `${statusRange(point)} · Среза нет`;
  return `${statusRange(point)} · Салонов ${integer.format(point.count)} · ${statusLabels[statusPeriod].delta} ${formatChange(point.delta)}`;
}

function traceSegments(context, points, baseline, color) {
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
    traceLine(context, segment);
    context.lineTo(last.x, baseline);
    context.lineTo(first.x, baseline);
    context.closePath();
    context.globalAlpha = 0.14;
    context.fill();
    context.globalAlpha = 1;
    traceLine(context, segment);
    context.stroke();
  }
}

function axisCeiling(maximum) {
  const roughStep = Math.max(1, maximum / 4);
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const step = [1, 2, 2.5, 5, 10].map(size => size * magnitude).find(size => size >= roughStep);
  return step * 4;
}

function traceLine(context, points) {
  context.beginPath();
  context.moveTo(points[0].x, points[0].y);
  for (let index = 1; index < points.length; index++) {
    const before = points[index - 1];
    const after = points[index];
    const center = (before.x + after.x) / 2;
    context.bezierCurveTo(center, before.y, center, after.y, after.x, after.y);
  }
}

function drawChart() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const observed = statusPoints.flatMap((week, index) => week.count === null ? [] : [index]);
  if (!observed.length || !width || !height) return;

  const density = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
  const context = canvas.getContext('2d');
  context.scale(density, density);

  const styles = getComputedStyle(chartFrame);
  const color = token => styles.getPropertyValue(token).trim();
  const normalFont = `12px ${styles.fontFamily}`;
  const labelFont = `600 ${normalFont}`;
  const left = statusList.offsetLeft;
  const right = left + statusList.clientWidth;
  const stepX = (right - left) / statusPoints.length;
  const top = 25;
  const bottom = height - 23;
  const areaFloor = top + (bottom - top) * 2 / 3;
  const barTop = areaFloor + 18;
  const barBottom = bottom - 5;
  const barZero = (barTop + barBottom) / 2;
  const leftMax = axisCeiling(Math.max(...observed.map(index => statusPoints[index].count)));
  const rightMax = axisCeiling(Math.max(...statusPoints.map(week => Math.abs(week.delta ?? 0))));
  const areaY = amount => areaFloor - amount / leftMax * (areaFloor - top);
  const barY = amount => barZero - amount / rightMax * (barBottom - barZero);
  const points = statusPoints.map((week, index) => ({
    x: left + (index + 0.5) * stepX, y: week.count === null ? null : areaY(week.count),
  }));

  const activeIndex = statusPoints.findIndex(week => week[statusPeriod] === (hoveredStatus ?? selectedStatus));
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
    context.fillText(integer.format(value), left - 8, y);
  }
  context.textAlign = 'left';
  if (statusPoints.some(week => week.delta !== null)) {
    for (const value of [rightMax, 0, -rightMax]) {
      context.fillText(formatChange(value), right + 8, barY(value));
    }
  }

  const lineColor = color('--chart-line');
  traceSegments(context, points, areaFloor, lineColor);
  const first = observed[0];
  const peak = observed.reduce((best, index) => statusPoints[index].count >= statusPoints[best].count ? index : best, first);
  const labeled = new Set([first, peak, observed.at(-1)]);
  context.textAlign = 'center';
  context.font = labelFont;
  for (const index of observed) {
    const point = points[index];
    context.beginPath();
    context.arc(point.x, point.y, labeled.has(index) ? 3 : 2, 0, 2 * Math.PI);
    context.fill();
    if (labeled.has(index)) context.fillText(integer.format(statusPoints[index].count), point.x, point.y - 11);
  }

  const barWidth = Math.min(38, stepX * 0.47);
  statusPoints.forEach((week, index) => {
    const { x } = points[index];
    if (week.delta !== null) {
      const y = barY(week.delta);
      context.fillStyle = color(week.delta > 0 ? '--increase' : week.delta < 0 ? '--decrease' : '--muted');
      context.fillRect(x - barWidth / 2, Math.min(y, barZero), barWidth, Math.max(1, Math.abs(y - barZero)));
      context.font = labelFont;
      context.fillText(formatChange(week.delta), x, Math.min(y, barZero) - 9);
    }
    context.font = normalFont;
    context.fillStyle = color('--muted');
    const date = new Date(`${week[statusPeriod]}T00:00:00Z`);
    const label = statusPeriod === 'month'
      ? monthTick.format(date).replace(/\s*г\.$/, '')
      : weekDay.format(date);
    context.fillText(label + (week.current ? '*' : ''), x, height - 10);
  });
}

function showTooltip(control, week) {
  hoveredStatus = week[statusPeriod];
  document.getElementById('tooltip-week').textContent = statusRange(week);
  document.getElementById('tooltip-count').textContent = `Салонов ${week.count === null ? '—' : integer.format(week.count)}`;
  document.getElementById('tooltip-delta').textContent = `${statusLabels[statusPeriod].delta} ${formatChange(week.delta)}`;
  document.getElementById('tooltip-note').textContent = week.snapshot
    ? formatDataAsOf(new Date(week.snapshot)) : 'За этот период среза нет.';
  tooltip.hidden = false;
  const target = statusList.offsetLeft + control.offsetLeft + control.offsetWidth / 2;
  const min = chart.scrollLeft + 6;
  const max = chart.scrollLeft + chart.clientWidth - tooltip.offsetWidth - 6;
  tooltip.style.left = `${Math.max(min, Math.min(target - tooltip.offsetWidth / 2, max))}px`;
  drawChart();
}

function hideTooltip() {
  tooltip.hidden = true;
  hoveredStatus = undefined;
  drawChart();
}

function statusSeries() {
  if (statusPeriod === 'day') return statusData.days;
  if (statusPeriod === 'month') return statusData.months;
  return statusData.weeks;
}

function renderStatus() {
  statusPoints = statusSeries() ?? [];
  document.getElementById('stock-delta-label').textContent = statusLabels[statusPeriod].legend;
  chart.hidden = !statusPoints.some(week => week.count !== null);
  statusDetail.hidden = chart.hidden;
  document.getElementById('chart-legend').hidden = chart.hidden;
  document.getElementById('chart-empty').hidden = !chart.hidden;
  const step = statusPeriod === 'day' ? 44 : 52;
  chartFrame.style.minWidth = `${Math.max(440, statusPoints.length * step + 104)}px`;
  tooltip.hidden = true;
  hoveredStatus = undefined;

  const buttons = statusPoints.map(week => {
    const control = document.createElement('button');
    control.className = 'week';
    control.type = 'button';
    control.dataset.period = week[statusPeriod];
    control.setAttribute('aria-label', describeStatus(week));
    control.addEventListener('pointerenter', () => showTooltip(control, week));
    control.addEventListener('pointerleave', hideTooltip);
    control.addEventListener('focus', () => showTooltip(control, week));
    control.addEventListener('blur', hideTooltip);
    control.addEventListener('keydown', event => { if (event.key === 'Escape') hideTooltip(); });
    control.addEventListener('click', () => {
      selectStatus(week);
      showTooltip(control, week);
    });
    return control;
  });
  statusList.replaceChildren(...buttons);
  const selected = statusPoints.find(week => week[statusPeriod] === selectedStatus) ?? statusPoints.at(-1);
  if (selected) selectStatus(selected);
}

function selectStatus(week) {
  selectedStatus = week[statusPeriod];
  for (const control of statusList.children) {
    control.setAttribute('aria-pressed', String(control.dataset.period === selectedStatus));
  }
  statusDetail.textContent = describeStatus(week);
  drawChart();
}

function flowBuckets(days, period) {
  if (period === 'day') return days.map(day => ({ ...day, key: day.day }));
  const weeks = new Map();
  for (const day of days) {
    const week = weeks.get(day.week) ?? { key: day.week, entered: 0, exited: 0, days: 0, partial: false };
    week.entered += day.entered;
    week.exited += day.exited;
    week.days++;
    week.partial ||= day.partial;
    weeks.set(day.week, week);
  }
  return Array.from(weeks.values(), week => ({ ...week, partial: week.partial || week.days < 7 }));
}

function describeFlow(flow) {
  const label = flowPeriod === 'week' ? weekRange({ week: flow.key }) : weekDay.format(new Date(`${flow.key}T00:00:00Z`));
  const partial = flow.partial ? (flowPeriod === 'week' ? ' (неполная неделя)' : ' (неполный день)') : '';
  return `${label}${partial} · Возобновили работу ${integer.format(flow.exited)} · Ошибок оплаты ${integer.format(flow.entered)} · Дельта ${formatChange(flow.entered - flow.exited)}`;
}

function selectFlow(flow) {
  selectedFlow = flow.key;
  for (const control of flowGrid.children) {
    control.setAttribute('aria-pressed', String(control.dataset.period === selectedFlow));
  }
  flowDetail.textContent = describeFlow(flow);
}

function flowArm(direction, count, scale) {
  const arm = document.createElement('span');
  arm.className = `flow-arm flow-${direction}`;
  const bar = document.createElement('span');
  bar.className = 'flow-bar';
  bar.style.setProperty('--magnitude', `${76 * count / scale}%`);
  const number = document.createElement('span');
  number.textContent = integer.format(count);
  if (direction === 'exited') arm.append(number, bar);
  else arm.append(bar, number);
  return arm;
}

function renderFlows() {
  const periods = flowBuckets(journalDays, flowPeriod);
  const scale = Math.max(1, ...periods.map(flow => Math.max(flow.entered, flow.exited)));
  const selected = periods.find(flow => flow.key === selectedFlow) ?? periods.at(-1);
  const controls = periods.map(flow => {
    const control = document.createElement('button');
    control.className = 'flow-period';
    control.type = 'button';
    control.dataset.period = flow.key;
    control.setAttribute('aria-label', describeFlow(flow));
    const delta = document.createElement('span');
    delta.className = 'flow-change';
    delta.textContent = formatChange(flow.entered - flow.exited);
    const label = document.createElement('span');
    label.className = 'flow-date';
    label.textContent = weekDay.format(new Date(`${flow.key}T00:00:00Z`)) + (flow.partial ? '*' : '');
    control.append(flowArm('exited', flow.exited, scale), delta, flowArm('entered', flow.entered, scale), label);
    control.addEventListener('click', () => selectFlow(flow));
    return control;
  });
  flowGrid.replaceChildren(...controls);
  flowScroll.hidden = !selected;
  flowDetail.hidden = !selected;
  document.getElementById('flows-empty').hidden = Boolean(selected);
  if (selected) {
    selectFlow(selected);
    const control = controls[periods.indexOf(selected)];
    flowScroll.scrollLeft = control.offsetLeft + (control.offsetWidth - flowScroll.clientWidth) / 2;
  }
}

function connectPeriodSwitch(id, select) {
  const options = document.getElementById(id).querySelectorAll('[data-period]');
  for (const button of options) {
    button.addEventListener('click', () => {
      for (const option of options) option.setAttribute('aria-pressed', String(option === button));
      select(button.dataset.period);
    });
  }
}

connectPeriodSwitch('status-period', period => {
  if (statusPeriod !== period) selectedStatus = undefined;
  statusPeriod = period;
  renderStatus();
});

connectPeriodSwitch('flow-period', period => {
  flowPeriod = period;
  renderFlows();
});

function reasonLabel(reason) {
  return reasonLabels.get(reason) ?? reason;
}

function tariffLabel(tariff) {
  if (tariff === null || tariff === undefined || tariff === '') return '—';
  return tariffLabels.get(tariff) ?? String(tariff);
}

function salonName(salon) {
  return salon.name || salon.organizationId;
}

function formatSalonPhone(phone) {
  const digits = phone?.replace(/[\s().-]/g, '');
  const local = digits?.match(/^(?:\+?7|8)(\d{3})(\d{3})(\d{2})(\d{2})$/);
  if (local) {
    const groups = local.slice(1);
    return { dialNumber: `+7${groups.join('')}`, label: `+7 ${groups.join(' ')}` };
  }
  return { dialNumber: digits, label: phone };
}

function renderReasons(reasons, total) {
  document.getElementById('reason-table').hidden = total === 0;
  document.getElementById('reasons-empty').hidden = total > 0;
  const rows = reasons.map(({ reason, salons, debt }) => {
    const row = document.createElement('tr');
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = reasonLabel(reason);
    const count = document.createElement('td');
    count.textContent = integer.format(salons);
    const share = document.createElement('td');
    share.textContent = `${percent.format(100 * salons / total)} %`;
    const debtCell = document.createElement('td');
    debtCell.textContent = formatDebt(debt ?? 0);
    row.append(name, count, share, debtCell);
    return row;
  });
  reasonRows.replaceChildren(...rows);
}

function appendSalonDetail(cell, value) {
  if (!value) return;
  const detail = document.createElement('small');
  detail.className = 'salon-detail';
  detail.textContent = value;
  cell.append(detail);
}

function formatDebt(debt) {
  if (debt === null || debt === undefined) return '—';
  return `${money.format(debt)} ₽`;
}

function filteredSalons() {
  const salons = salonSnapshot?.salons ?? [];
  if (!salonReasonFilter) return salons;
  return salons.filter(salon => salon.reason === salonReasonFilter);
}

function sortedSalons(salons) {
  const value = {
    name: salonName,
    reason: salon => reasonLabel(salon.reason),
    tariff: salon => salon.tariff,
    daysInStatus: salon => salon.daysInStatus,
    debt: salon => salon.debt,
    address: salon => salon.address ?? '',
  }[salonSortColumn];
  const direction = salonSortAscending ? 1 : -1;
  return salons.map(salon => ({ salon, key: value(salon) })).sort((left, right) => {
    if (left.key === right.key) return 0;
    if (left.key === null || left.key === '') return 1;
    if (right.key === null || right.key === '') return -1;
    const difference = salonSortColumn === 'daysInStatus' || salonSortColumn === 'debt'
      || salonSortColumn === 'tariff'
      ? left.key - right.key : salonCollator.compare(left.key, right.key);
    return difference * direction;
  }).map(({ salon }) => salon);
}

function syncSalonReasonFilterButtons() {
  for (const button of salonReasonFilterGroup.querySelectorAll('[data-reason]')) {
    const reason = button.dataset.reason || null;
    button.setAttribute('aria-pressed', String(reason === salonReasonFilter || (!reason && !salonReasonFilter)));
  }
}

function handleSalonReasonFilter(event) {
  const button = event.target.closest('[data-reason]');
  if (!button || !salonReasonFilterGroup.contains(button)) return;
  const reason = button.dataset.reason || null;
  salonReasonFilter = reason;
  salonPage = 1;
  syncSalonReasonFilterButtons();
  renderSalons();
}

function renderSalonReasonFilter(reasons) {
  const hasSalons = (salonSnapshot?.salons?.length ?? 0) > 0;
  salonReasonFilterGroup.hidden = !hasSalons;
  if (!hasSalons) {
    salonReasonFilterGroup.replaceChildren();
    salonReasonFilter = null;
    return;
  }
  if (salonReasonFilter && !(reasons ?? []).some(({ reason }) => reason === salonReasonFilter)) {
    salonReasonFilter = null;
  }
  const fragment = document.createDocumentFragment();
  const all = document.createElement('button');
  all.className = 'flow-toggle';
  all.type = 'button';
  all.dataset.reason = '';
  all.textContent = 'Все причины';
  fragment.append(all);
  for (const { reason } of reasons ?? []) {
    const button = document.createElement('button');
    button.className = 'flow-toggle';
    button.type = 'button';
    button.dataset.reason = reason;
    button.textContent = reasonLabel(reason);
    fragment.append(button);
  }
  salonReasonFilterGroup.replaceChildren(fragment);
  syncSalonReasonFilterButtons();
}

function renderSalons() {
  const salons = filteredSalons();
  const pageCount = Math.ceil(salons.length / salonsPerPage);
  salonPage = Math.min(salonPage, Math.max(pageCount, 1));
  const start = (salonPage - 1) * salonsPerPage;
  const end = Math.min(start + salonsPerPage, salons.length);
  const rows = document.createDocumentFragment();
  for (const salon of sortedSalons(salons).slice(start, end)) {
    const row = document.createElement('tr');
    const name = document.createElement('th');
    name.scope = 'row';
    const title = document.createElement('span');
    title.className = 'salon-name';
    title.textContent = salonName(salon);
    title.title = title.textContent;
    name.append(title);
    appendSalonDetail(name, salon.city);
    const reason = document.createElement('td');
    reason.textContent = reasonLabel(salon.reason);
    const tariff = document.createElement('td');
    tariff.textContent = tariffLabel(salon.tariff);
    const days = document.createElement('td');
    days.className = 'status-days';
    days.textContent = salon.daysInStatus === null ? '—' : integer.format(salon.daysInStatus);
    const debt = document.createElement('td');
    debt.className = 'num-cell';
    debt.textContent = formatDebt(salon.debt);
    const contact = document.createElement('td');
    contact.textContent = salon.contactName ?? '—';
    const phone = document.createElement('td');
    const { dialNumber, label } = formatSalonPhone(salon.phone);
    if (dialNumber && /^\+?\d{7,15}$/.test(dialNumber)) {
      const link = document.createElement('a');
      link.href = `tel:${dialNumber}`;
      link.textContent = label;
      phone.append(link);
    } else {
      phone.textContent = label ?? '—';
    }
    if (salon.phoneSource === 'organization') appendSalonDetail(phone, 'Общий номер салона');
    const address = document.createElement('td');
    address.textContent = salon.address ?? '—';
    const organizationId = document.createElement('td');
    organizationId.className = 'org-id';
    organizationId.textContent = salon.organizationId ?? '—';
    row.append(name, reason, tariff, days, debt, contact, phone, address, organizationId);
    rows.append(row);
  }
  salonRows.replaceChildren(rows);
  downloadSalons.disabled = salons.length === 0;
  document.getElementById('salons-scroll').hidden = salons.length === 0;
  salonsEmpty.hidden = salons.length > 0;
  salonsEmpty.textContent = salonReasonFilter
    ? 'Нет салонов с этой причиной.'
    : 'Салонов в этом статусе нет.';
  salonPagination.hidden = pageCount <= 1;
  salonPrev.disabled = salonPage <= 1;
  salonNext.disabled = salonPage >= pageCount;
  salonPageInfo.textContent = salonPagination.hidden ? ''
    : `Страница ${integer.format(salonPage)} из ${integer.format(pageCount)} · ${integer.format(start + 1)}–${integer.format(end)} из ${integer.format(salons.length)}`;
}

function handleSalonSort(event) {
  const column = event.currentTarget.dataset.salonSort;
  salonSortAscending = column === salonSortColumn
    ? !salonSortAscending
    : column !== 'daysInStatus' && column !== 'debt' && column !== 'tariff';
  salonSortColumn = column;
  salonPage = 1;
  for (const button of salonSortButtons) {
    const heading = button.closest('th');
    const icon = button.querySelector('.sort-icon');
    if (button.dataset.salonSort === salonSortColumn) {
      heading.setAttribute('aria-sort', salonSortAscending ? 'ascending' : 'descending');
      icon.textContent = salonSortAscending ? '↑' : '↓';
    } else {
      heading.removeAttribute('aria-sort');
      icon.textContent = '↕';
    }
  }
  renderSalons();
}

function csvCell(value, forceText = false) {
  const text = String(value ?? '');
  const protectedText = text && (forceText || /^\s*[=+\-@]|^[\t\r\n]/.test(text)) ? `'${text}` : text;
  return `"${protectedText.replaceAll('"', '""')}"`;
}

function handleSalonsDownload() {
  const { date } = salonSnapshot;
  const salons = filteredSalons();
  const headers = [
    'Салон', 'Город', 'Причина ошибки', 'Тариф', 'Дней в статусе', 'Долг, ₽', 'Контактное лицо', 'Телефон',
    'Источник телефона', 'Адрес', 'organization_id',
  ];
  const lines = [headers.map(header => csvCell(header)).join(';')];
  for (const salon of sortedSalons(salons)) {
    lines.push([
      csvCell(salonName(salon)), csvCell(salon.city), csvCell(reasonLabel(salon.reason)),
      csvCell(tariffLabel(salon.tariff)), csvCell(salon.daysInStatus), csvCell(salon.debt),
      csvCell(salon.contactName), csvCell(formatSalonPhone(salon.phone).label, true),
      csvCell(phoneSources.get(salon.phoneSource)), csvCell(salon.address), csvCell(salon.organizationId),
    ].join(';'));
  }
  const file = new Blob(['\uFEFF', lines.join('\r\n'), '\r\n'], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = `payment-error-${exportDate.format(date)}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function displayReport(data) {
  const { snapshot, summary, paymentError } = data;
  const date = new Date(snapshot);
  const time = document.getElementById('snapshot');
  time.dateTime = date.toISOString();
  time.textContent = formatDataAsOf(date);
  const total = summary.payment_error;
  document.getElementById('current-count').textContent = integer.format(total);
  const debtTotal = (paymentError.salons ?? []).reduce(
    (sum, salon) => (salon.debt == null ? sum : sum + Number(salon.debt)),
    0,
  );
  document.getElementById('debt-total').textContent = formatDebt(debtTotal);
  report.hidden = false;
  statusData = paymentError;
  renderStatus();
  journalDays = paymentError.journalDays ?? [];
  renderFlows();
  renderReasons(paymentError.reasons, total);
  salonSnapshot = { salons: paymentError.salons, date };
  renderSalonReasonFilter(paymentError.reasons);
  renderSalons();
}

async function refreshReport(useCache = false) {
  refresh.disabled = true;
  refreshStatus.removeAttribute('data-error');
  refreshStatus.textContent = useCache ? 'Загружаю срез…' : 'Запрашиваю данные…';
  try {
    const { data, updated } = await DashboardRuntime.loadSnapshot('payment-error', { preferCache: useCache });
    displayReport(data);
    if (DashboardRuntime.isStatic()) DashboardRuntime.showStaticStamp(data);
    else refreshStatus.textContent = updated ? 'Срез обновлён' : '';
  } catch {
    refreshStatus.setAttribute('data-error', '');
    refreshStatus.textContent = report.hidden
      ? (DashboardRuntime.isStatic() ? 'Не удалось расшифровать срез.' : 'Не удалось загрузить данные из БД.')
      : 'БД недоступна. Показан предыдущий срез.';
  } finally {
    refresh.disabled = false;
  }
}

refresh.addEventListener('click', () => refreshReport());
downloadSalons.addEventListener('click', handleSalonsDownload);
salonReasonFilterGroup.addEventListener('click', handleSalonReasonFilter);
salonPrev.addEventListener('click', () => {
  salonPage--;
  renderSalons();
});
salonNext.addEventListener('click', () => {
  salonPage++;
  renderSalons();
});
for (const button of salonSortButtons) button.addEventListener('click', handleSalonSort);
new ResizeObserver(drawChart).observe(chartFrame);
chart.addEventListener('scroll', hideTooltip);
refreshReport(true);
