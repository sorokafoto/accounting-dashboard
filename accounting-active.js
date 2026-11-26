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
const tariffRows = document.getElementById('tariff-rows');
const crmRows = document.getElementById('crm-rows');
const staffRows = document.getElementById('staff-rows');
const cityRows = document.getElementById('city-rows');
const topRevenueRows = document.getElementById('top-revenue-rows');
const topPaysRows = document.getElementById('top-pays-rows');
const salonRows = document.getElementById('salon-rows');
const downloadSalons = document.getElementById('download-salons');
const salonSortButtons = Array.from(document.querySelectorAll('[data-salon-sort]'));
const salonPagination = document.getElementById('salon-pagination');
const salonPageInfo = document.getElementById('salon-page-info');
const salonPrev = document.getElementById('salon-prev');
const salonNext = document.getElementById('salon-next');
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
  week: { delta: 'К прошлой неделе', legend: 'Дельта к прошлой неделе' },
  day: { delta: 'К прошлому дню', legend: 'Дельта к прошлому дню' },
  month: { delta: 'К прошлому месяцу', legend: 'Дельта к прошлому месяцу' },
};
const tariffLabels = new Map([
  [1, '~300 ₽'], [2, '~599 ₽'], ['1', '~300 ₽'], ['2', '~599 ₽'],
]);
const staffBucketOrder = ['0', '1-2', '3-5', '6-10', '11-20', '21+'];
const staffBucketLabels = new Map([
  ['0', '0'],
  ['1-2', '1–2'],
  ['3-5', '3–5'],
  ['6-10', '6–10'],
  ['11-20', '11–20'],
  ['21+', '21+'],
]);
const numericSalonSorts = new Set(['employees', 'daysInStatus', 'tariff', 'revenue', 'successPays', 'debt']);
let selectedStatus;
let hoveredStatus;
let statusPoints = [];
let statusData;
let statusPeriod = 'day';
let journalDays = [];
let flowPeriod = 'day';
let selectedFlow;
let salonSnapshot;
let salonSortColumn = 'revenue';
let salonSortAscending = false;
let salonPage = 1;

function formatChange(change) {
  return change === null ? '—' : signed.format(change).replace('-', '−');
}

function formatMoney(value) {
  if (value === null || value === undefined) return '—';
  return `${money.format(value)} ₽`;
}

function tariffLabel(tariff) {
  if (tariff === null || tariff === undefined || tariff === '') return '—';
  return tariffLabels.get(tariff) ?? String(tariff);
}

function salonName(salon) {
  return salon.name || salon.organizationId;
}

function revenueOf(salon) {
  return Number(salon.revenue28 ?? 0);
}

function paysOf(salon) {
  return Number(salon.successPays28 ?? 0);
}

function revenueAllOf(salon) {
  return Number(salon.revenueAll ?? 0);
}

function staffBucket(employees) {
  const count = Number(employees ?? 0);
  if (count <= 0) return '0';
  if (count <= 2) return '1-2';
  if (count <= 5) return '3-5';
  if (count <= 10) return '6-10';
  if (count <= 20) return '11-20';
  return '21+';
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
  return `${label}${partial} · Вышли из active ${integer.format(flow.exited)} · Вошли в active ${integer.format(flow.entered)} · Дельта ${formatChange(flow.entered - flow.exited)}`;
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

function aggregateSegments(salons, keyOf) {
  const groups = new Map();
  for (const salon of salons) {
    const key = keyOf(salon);
    const row = groups.get(key) ?? { key, salons: 0, revenue: 0 };
    row.salons += 1;
    row.revenue += revenueOf(salon);
    groups.set(key, row);
  }
  return Array.from(groups.values());
}

function renderSegmentTable(target, rows, labelOf, total, order) {
  const sorted = [...rows].sort((left, right) => {
    if (order) return order.indexOf(left.key) - order.indexOf(right.key);
    return right.salons - left.salons
      || salonCollator.compare(String(left.key), String(right.key));
  });
  const items = sorted.map(row => {
    const item = document.createElement('tr');
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = labelOf(row);
    const count = document.createElement('td');
    count.textContent = integer.format(row.salons);
    const share = document.createElement('td');
    share.textContent = total ? `${percent.format(100 * row.salons / total)} %` : '—';
    const revenue = document.createElement('td');
    revenue.className = 'num-cell';
    revenue.textContent = formatMoney(row.revenue);
    item.append(name, count, share, revenue);
    return item;
  });
  target.replaceChildren(...items);
}

function citySegments(salons) {
  const rows = aggregateSegments(salons, salon => salon.city?.trim() || 'Без города');
  rows.sort((left, right) => right.salons - left.salons
    || salonCollator.compare(left.key, right.key));
  if (rows.length <= 12) return rows;
  const head = rows.slice(0, 12);
  const rest = rows.slice(12);
  head.push({
    key: 'Прочие',
    salons: rest.reduce((sum, row) => sum + row.salons, 0),
    revenue: rest.reduce((sum, row) => sum + row.revenue, 0),
  });
  return head;
}

function renderMix(salons, total) {
  document.getElementById('mix-grid').hidden = total === 0;
  document.getElementById('mix-empty').hidden = total > 0;
  renderSegmentTable(
    tariffRows,
    aggregateSegments(salons, salon => salon.tariff ?? 'unknown'),
    row => tariffLabel(row.key === 'unknown' ? null : row.key),
    total,
  );
  renderSegmentTable(
    crmRows,
    aggregateSegments(salons, salon => salon.crm ?? 'unknown'),
    row => row.key,
    total,
  );
  renderSegmentTable(
    staffRows,
    aggregateSegments(salons, salon => staffBucket(salon.employees)),
    row => staffBucketLabels.get(row.key) ?? row.key,
    total,
    staffBucketOrder,
  );
  renderSegmentTable(cityRows, citySegments(salons), row => row.key, total);
}

function renderTopTable(target, salons, primary, secondary) {
  const items = salons.map(salon => {
    const row = document.createElement('tr');
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = salonName(salon);
    if (salon.city) {
      const detail = document.createElement('small');
      detail.className = 'salon-detail';
      detail.textContent = salon.city;
      name.append(detail);
    }
    const first = document.createElement('td');
    first.className = 'num-cell';
    first.textContent = primary(salon);
    const second = document.createElement('td');
    second.className = 'num-cell';
    second.textContent = secondary(salon);
    row.append(name, first, second);
    return row;
  });
  target.replaceChildren(...items);
}

function renderTops(salons) {
  const byRevenue = [...salons]
    .filter(salon => revenueOf(salon) > 0)
    .sort((left, right) => revenueOf(right) - revenueOf(left)
      || paysOf(right) - paysOf(left)
      || salonCollator.compare(salonName(left), salonName(right)))
    .slice(0, 10);
  const byPays = [...salons]
    .filter(salon => paysOf(salon) > 0)
    .sort((left, right) => paysOf(right) - paysOf(left)
      || revenueOf(right) - revenueOf(left)
      || salonCollator.compare(salonName(left), salonName(right)))
    .slice(0, 10);
  document.getElementById('tops-grid').hidden = byRevenue.length === 0 && byPays.length === 0;
  document.getElementById('tops-empty').hidden = byRevenue.length > 0 || byPays.length > 0;
  renderTopTable(topRevenueRows, byRevenue, salon => formatMoney(revenueOf(salon)), salon => integer.format(paysOf(salon)));
  renderTopTable(topPaysRows, byPays, salon => integer.format(paysOf(salon)), salon => formatMoney(revenueOf(salon)));
}

function sortedSalons(salons) {
  const value = {
    name: salonName,
    crm: salon => salon.crm ?? '',
    tariff: salon => salon.tariff,
    employees: salon => salon.employees,
    daysInStatus: salon => salon.daysInStatus,
    revenue: revenueOf,
    successPays: paysOf,
    debt: salon => salon.debt,
  }[salonSortColumn];
  const direction = salonSortAscending ? 1 : -1;
  return salons.map(salon => ({ salon, key: value(salon) })).sort((left, right) => {
    if (left.key === right.key) {
      return salonCollator.compare(salonName(left.salon), salonName(right.salon));
    }
    if (left.key === null || left.key === '') return 1;
    if (right.key === null || right.key === '') return -1;
    const difference = numericSalonSorts.has(salonSortColumn)
      ? left.key - right.key : salonCollator.compare(left.key, right.key);
    return difference * direction;
  }).map(({ salon }) => salon);
}

function appendSalonDetail(cell, value) {
  if (!value) return;
  const detail = document.createElement('small');
  detail.className = 'salon-detail';
  detail.textContent = value;
  cell.append(detail);
}

function renderSalons() {
  const { salons } = salonSnapshot;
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
    const crm = document.createElement('td');
    crm.textContent = salon.crm ?? '—';
    appendSalonDetail(crm, salon.crmId);
    const tariff = document.createElement('td');
    tariff.textContent = tariffLabel(salon.tariff);
    const employees = document.createElement('td');
    employees.className = 'num-cell';
    employees.textContent = integer.format(salon.employees ?? 0);
    const days = document.createElement('td');
    days.className = 'status-days';
    days.textContent = salon.daysInStatus === null ? '—' : integer.format(salon.daysInStatus);
    const revenue = document.createElement('td');
    revenue.className = 'num-cell';
    revenue.textContent = formatMoney(revenueOf(salon));
    const pays = document.createElement('td');
    pays.className = 'num-cell';
    pays.textContent = integer.format(paysOf(salon));
    const debt = document.createElement('td');
    debt.className = 'num-cell';
    debt.textContent = salon.debt === null || salon.debt === undefined
      ? '—'
      : formatMoney(salon.debt);
    const organizationId = document.createElement('td');
    organizationId.className = 'org-id';
    organizationId.textContent = salon.organizationId ?? '—';
    row.append(name, crm, tariff, employees, days, revenue, pays, debt, organizationId);
    rows.append(row);
  }
  salonRows.replaceChildren(rows);
  downloadSalons.disabled = salons.length === 0;
  document.getElementById('salons-scroll').hidden = salons.length === 0;
  document.getElementById('salons-empty').hidden = salons.length > 0;
  salonPagination.hidden = pageCount <= 1;
  salonPrev.disabled = salonPage <= 1;
  salonNext.disabled = salonPage >= pageCount;
  salonPageInfo.textContent = salonPagination.hidden ? ''
    : `Страница ${integer.format(salonPage)} из ${integer.format(pageCount)} · ${integer.format(start + 1)}–${integer.format(end)} из ${integer.format(salons.length)}`;
}

function handleSalonSort(event) {
  const column = event.currentTarget.dataset.salonSort;
  salonSortAscending = column === salonSortColumn ? !salonSortAscending : false;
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
  const { salons, date } = salonSnapshot;
  const headers = [
    'Салон', 'Город', 'CRM', 'CRM id', 'Тариф', 'Сотрудники', 'Дней в active',
    'Выручка 28д', 'Success 28д', 'Выручка всё время', 'Success всё время',
    'Долг', 'Адрес', 'organization_id',
  ];
  const lines = [headers.map(header => csvCell(header)).join(';')];
  for (const salon of sortedSalons(salons)) {
    lines.push([
      csvCell(salonName(salon)), csvCell(salon.city), csvCell(salon.crm), csvCell(salon.crmId, true),
      csvCell(tariffLabel(salon.tariff)), csvCell(salon.employees), csvCell(salon.daysInStatus),
      csvCell(salon.revenue28), csvCell(salon.successPays28),
      csvCell(salon.revenueAll), csvCell(salon.successPaysAll),
      csvCell(salon.debt), csvCell(salon.address), csvCell(salon.organizationId),
    ].join(';'));
  }
  const file = new Blob(['\uFEFF', lines.join('\r\n'), '\r\n'], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = `active-${exportDate.format(date)}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderMoneyViews() {
  const salons = salonSnapshot?.salons ?? [];
  const total = salons.length;
  const revenue28 = salons.reduce((sum, salon) => sum + revenueOf(salon), 0);
  const revenueAll = salons.reduce((sum, salon) => sum + revenueAllOf(salon), 0);
  document.getElementById('revenue-28').textContent = formatMoney(revenue28);
  document.getElementById('revenue-all').textContent = formatMoney(revenueAll);
  renderTops(salons);
  renderMix(salons, total);
  renderSalons();
}

function displayReport(data) {
  const { snapshot, summary, active } = data;
  const date = new Date(snapshot);
  const time = document.getElementById('snapshot');
  time.dateTime = date.toISOString();
  time.textContent = formatDataAsOf(date);
  document.getElementById('current-count').textContent = integer.format(summary.active);
  document.getElementById('success-bookings').textContent = integer.format(active.successBookings ?? 0);
  report.hidden = false;
  statusData = active;
  renderStatus();
  journalDays = active.journalDays ?? [];
  renderFlows();
  salonSnapshot = { salons: active.salons ?? [], date };
  renderMoneyViews();
}

async function refreshReport(useCache = false) {
  refresh.disabled = true;
  refreshStatus.removeAttribute('data-error');
  refreshStatus.textContent = useCache ? 'Загружаю срез…' : 'Запрашиваю данные…';
  try {
    const { data, updated } = await DashboardRuntime.loadSnapshot('active', { preferCache: useCache });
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
salonPrev.addEventListener('click', () => { salonPage -= 1; renderSalons(); });
salonNext.addEventListener('click', () => { salonPage += 1; renderSalons(); });
for (const button of salonSortButtons) button.addEventListener('click', handleSalonSort);
window.addEventListener('resize', () => {
  if (!report.hidden) drawChart();
});
refreshReport(true);
