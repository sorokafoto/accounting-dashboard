'use strict';

const { csvCell } = DashboardRuntime;

const { statusLabel: originLabel, flowBuckets, fillBreakdownRows } = AccountingStatusCharts;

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
const mixSortButtons = Array.from(document.querySelectorAll('[data-mix-sort]'));
const topRevenueRows = document.getElementById('top-revenue-rows');
const topPaysRows = document.getElementById('top-pays-rows');
const salonRows = document.getElementById('salon-rows');
const downloadSalons = document.getElementById('download-salons');
const salonSortButtons = Array.from(document.querySelectorAll('[data-salon-sort]'));
const mixTargets = {
  tariff: tariffRows,
  crm: crmRows,
  staff: staffRows,
  city: cityRows,
};
const mixSortState = {
  tariff: { column: 'salons', ascending: false },
  crm: { column: 'salons', ascending: false },
  staff: { column: 'label', ascending: true },
  city: { column: 'salons', ascending: false },
};
let mixSnapshot = { total: 0, tariff: [], crm: [], staff: [], city: [] };
const salonPrev = document.getElementById('salon-prev');
const salonNext = document.getElementById('salon-next');
const salonsPerPage = 25;
const flowGrid = document.getElementById('flow-grid');
const flowScroll = document.getElementById('flows-scroll');
const transitionMix = document.getElementById('transition-mix');
const transitionEmpty = document.getElementById('transition-empty');
const enteredFromRows = document.getElementById('entered-from-rows');
const exitedToRows = document.getElementById('exited-to-rows');
const pathOutcomeRows = document.getElementById('path-outcome-rows');
const pathOutcomeSortButtons = Array.from(document.querySelectorAll('[data-path-outcome-sort]'));
const integer = new Intl.NumberFormat('ru-RU');
const money = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
const salonCollator = new Intl.Collator('ru-RU', { numeric: true, sensitivity: 'base' });
const signed = new Intl.NumberFormat('ru-RU', { signDisplay: 'exceptZero' });
const percent = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const decimal = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });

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
const staffBucketOrder = ['0', '1-2', '3-5', '6-10', '11-20', '21-30', '31-40', '41-50', '51-60', '61-70', '71-80', '81-90', '91-100', '101+'];
const staffBucketLabels = new Map([
  ['0', '0'],
  ['1-2', '1–2'],
  ['3-5', '3–5'],
  ['6-10', '6–10'],
  ['11-20', '11–20'],
  ['21-30', '21–30'],
  ['31-40', '31–40'],
  ['41-50', '41–50'],
  ['51-60', '51–60'],
  ['61-70', '61–70'],
  ['71-80', '71–80'],
  ['81-90', '81–90'],
  ['91-100', '91–100'],
  ['101+', '101+'],
]);
const numericSalonSorts = new Set(['employees', 'daysInStatus', 'tariff', 'revenue', 'successPays', 'debt']);
const OUTCOMES = ['has_visit', 'known_no_visit', 'partial_unknown', 'no_bookings_covered', 'insufficient'];
const OUTCOME_LABELS = {
  has_visit: 'Есть состоявшийся визит',
  known_no_visit: 'Записи есть, визитов нет',
  partial_unknown: 'Записи есть, визит ещё не наступил',
  no_bookings_covered: 'Салон active, записей от Алики нет',
  insufficient: 'Данных недостаточно',
};
const DIRECTION_OUTCOME_LABELS = {
  has_visit: 'Был хотя бы один визит',
  known_no_visit: 'Были записи, визитов не было',
  partial_unknown: 'Есть запись с неизвестным исходом',
  no_bookings_covered: 'Записей от Алики нет',
  insufficient: 'Недостаточно данных',
};
const SPECIALTIES = [
  'barber', 'nails', 'epilation', 'cosmetology', 'massage_spa',
  'brows_lashes', 'hair', 'beauty', 'multi', 'unknown',
];
const SPECIALTY_LABELS = {
  barber: 'Барбершоп',
  nails: 'Ногти',
  epilation: 'Эпиляция',
  cosmetology: 'Косметология',
  massage_spa: 'Массаж и SPA',
  brows_lashes: 'Брови и ресницы',
  hair: 'Парикмахерская',
  beauty: 'Салон красоты',
  multi: 'Несколько направлений',
  unknown: 'Специализация неизвестна',
};
const TENURE_BUCKETS = ['0-7', '8-14', '15-28', '29-60', '61-90', '91+'];
const TENURE_LABELS = {
  '0-7': '0–7', '8-14': '8–14', '15-28': '15–28',
  '29-60': '29–60', '61-90': '61–90', '91+': '91+',
};
const VOLUME_BUCKETS = ['0', '1-30', '31-100', '101-250', '251-500', '501+', 'insufficient'];
const VOLUME_LABELS = {
  '0': '0 визитов', '1-30': '1–30', '31-100': '31–100', '101-250': '101–250',
  '251-500': '251–500', '501+': '501+', insufficient: 'Недостаточно данных',
};
const PRICE_BUCKETS = [
  'lt-1000', '1000-1499', '1500-1999', '2000-2499', '2500-3499', '3500-4999', '5000+',
];
const PRICE_LABELS = {
  'lt-1000': '< 1 000 ₽',
  '1000-1499': '1 000–1 499 ₽',
  '1500-1999': '1 500–1 999 ₽',
  '2000-2499': '2 000–2 499 ₽',
  '2500-3499': '2 500–3 499 ₽',
  '3500-4999': '3 500–4 999 ₽',
  '5000+': '5 000+ ₽',
};
const priceSortButtons = Array.from(document.querySelectorAll('[data-price-sort]'));
let priceSortColumn = 'price';
let priceSortAscending = true;
let multiSpecialtyExpanded = false;
const expandedSpecialtyOutcomes = new Set();
let sliceWindow = { start: null, end: null };
const windowDay = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
});

function priceBucketOf(salon) {
  if (!salon.priceEligible) return null;
  const value = Number(salon.priceMedian);
  if (Number.isNaN(value)) return null;
  if (value < 1000) return 'lt-1000';
  if (value < 1500) return '1000-1499';
  if (value < 2000) return '1500-1999';
  if (value < 2500) return '2000-2499';
  if (value < 3500) return '2500-3499';
  if (value < 5000) return '3500-4999';
  return '5000+';
}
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
let pathOutcomeSnapshot = [];
let pathOutcomeSortColumn = 'episodes';
let pathOutcomeSortAscending = false;
let salonPage = 1;
let tenureMode = 'connect';
let slicePriceSpecialty = '';
let listFilter = null;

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
  if (count <= 30) return '21-30';
  if (count <= 40) return '31-40';
  if (count <= 50) return '41-50';
  if (count <= 60) return '51-60';
  if (count <= 70) return '61-70';
  if (count <= 80) return '71-80';
  if (count <= 90) return '81-90';
  if (count <= 100) return '91-100';
  return '101+';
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
    ? DashboardRuntime.formatDataAsOf(new Date(week.snapshot)) : 'За этот период среза нет.';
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

function formatDuration(seconds) {
  if (seconds === null || seconds === undefined) return '—';
  if (seconds < 3600) return `${decimal.format(seconds / 60)} мин`;
  if (seconds < 86400) return `${decimal.format(seconds / 3600)} ч`;
  return `${decimal.format(seconds / 86400)} дн`;
}

function pathOutcomeChainKey(outcome) {
  return `${originLabel(outcome.prevStatus ?? 'unknown')} → ${originLabel(outcome.nextStatus ?? 'unknown')}`;
}

function sortedPathOutcomes(outcomes) {
  const total = outcomes.reduce((sum, outcome) => sum + Number(outcome.episodes || 0), 0);
  const direction = pathOutcomeSortAscending ? 1 : -1;
  return outcomes.map(outcome => {
    const episodes = Number(outcome.episodes || 0);
    return {
      outcome,
      episodes,
      share: total ? episodes / total : 0,
      duration: outcome.medianSeconds == null ? null : Number(outcome.medianSeconds),
      chain: pathOutcomeChainKey(outcome),
    };
  }).sort((left, right) => {
    let cmp = 0;
    if (pathOutcomeSortColumn === 'chain') cmp = salonCollator.compare(left.chain, right.chain);
    else if (pathOutcomeSortColumn === 'episodes' || pathOutcomeSortColumn === 'share') {
      cmp = left.episodes - right.episodes;
    } else if (pathOutcomeSortColumn === 'duration') {
      if (left.duration == null && right.duration == null) cmp = 0;
      else if (left.duration == null) cmp = 1;
      else if (right.duration == null) cmp = -1;
      else cmp = left.duration - right.duration;
    }
    if (cmp === 0) {
      const byEpisodes = right.episodes - left.episodes;
      if (byEpisodes) return byEpisodes;
      return salonCollator.compare(left.chain, right.chain);
    }
    return cmp * direction;
  });
}

function updatePathOutcomeSortIndicators() {
  DashboardRuntime.setTableSort(
    pathOutcomeSortButtons,
    pathOutcomeSortButtons.find(button => button.dataset.pathOutcomeSort === pathOutcomeSortColumn),
    pathOutcomeSortAscending,
  );
}

function renderPathOutcomes(outcomes = pathOutcomeSnapshot) {
  pathOutcomeSnapshot = outcomes ?? [];
  const empty = !pathOutcomeSnapshot.length;
  document.getElementById('path-outcome-table').hidden = empty;
  document.getElementById('path-outcomes-empty').hidden = !empty;
  updatePathOutcomeSortIndicators();
  if (empty) {
    pathOutcomeRows.replaceChildren();
    return;
  }
  const rows = sortedPathOutcomes(pathOutcomeSnapshot).map(({ outcome, episodes, share }) => {
    const row = document.createElement('tr');
    const chain = document.createElement('th');
    chain.scope = 'row';
    chain.className = 'text-start';
    const chainLayout = document.createElement('span');
    chainLayout.className = 'outcome-chain';
    const from = document.createElement('span');
    from.className = 'outcome-chain-from';
    from.textContent = originLabel(outcome.prevStatus ?? 'unknown');
    const mid = document.createElement('span');
    mid.className = 'outcome-chain-mid';
    mid.textContent = '→ active →';
    const to = document.createElement('span');
    to.className = 'outcome-chain-to';
    to.textContent = originLabel(outcome.nextStatus ?? 'unknown');
    chainLayout.append(from, mid, to);
    chain.append(chainLayout);
    const episodesCell = document.createElement('td');
    episodesCell.className = 'num-cell';
    episodesCell.textContent = integer.format(episodes);
    const shareCell = document.createElement('td');
    shareCell.className = 'num-cell';
    shareCell.textContent = `${percent.format(100 * share)} %`;
    const duration = document.createElement('td');
    duration.className = 'num-cell';
    duration.textContent = formatDuration(outcome.medianSeconds);
    row.append(chain, episodesCell, shareCell, duration);
    return row;
  });
  pathOutcomeRows.replaceChildren(...rows);
}

function handlePathOutcomeSort(event) {
  const column = event.currentTarget.dataset.pathOutcomeSort;
  pathOutcomeSortAscending = column === pathOutcomeSortColumn
    ? !pathOutcomeSortAscending
    : column === 'chain';
  pathOutcomeSortColumn = column;
  renderPathOutcomes();
}

function renderTransitionBreakdown(flow) {
  if (!transitionMix || !transitionEmpty) return;
  const enteredFrom = flow?.enteredFrom || [];
  const exitedTo = flow?.exitedTo || [];
  const entered = Number(flow?.entered || 0);
  const exited = Number(flow?.exited || 0);
  const hasData = entered + exited > 0;
  transitionMix.hidden = !hasData;
  transitionEmpty.hidden = hasData;
  fillBreakdownRows(enteredFromRows, enteredFrom, entered);
  fillBreakdownRows(exitedToRows, exitedTo, exited);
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
  renderTransitionBreakdown(flow);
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
  document.getElementById('flows-empty').hidden = Boolean(selected);
  if (selected) {
    selectFlow(selected);
    const control = controls[periods.indexOf(selected)];
    flowScroll.scrollLeft = control.offsetLeft + (control.offsetWidth - flowScroll.clientWidth) / 2;
  } else if (transitionMix && transitionEmpty) {
    transitionMix.hidden = true;
    transitionEmpty.hidden = true;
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

function mixLabelOf(table, row) {
  if (table === 'tariff') return tariffLabel(row.key === 'unknown' ? null : row.key);
  if (table === 'staff') return staffBucketLabels.get(row.key) ?? row.key;
  return String(row.key);
}

function mixLabelRank(table, row) {
  if (table === 'staff') {
    const index = staffBucketOrder.indexOf(row.key);
    return index === -1 ? staffBucketOrder.length : index;
  }
  if (table === 'tariff' && (row.key === 'unknown' || row.key == null)) return Number.POSITIVE_INFINITY;
  return mixLabelOf(table, row);
}

function sortMixRows(table, rows, total) {
  const { column, ascending } = mixSortState[table];
  const direction = ascending ? 1 : -1;
  return [...rows].sort((left, right) => {
    let cmp = 0;
    if (column === 'label') {
      const leftRank = mixLabelRank(table, left);
      const rightRank = mixLabelRank(table, right);
      cmp = typeof leftRank === 'number' && typeof rightRank === 'number'
        ? leftRank - rightRank
        : salonCollator.compare(String(leftRank), String(rightRank));
    } else if (column === 'salons' || column === 'share') {
      cmp = left.salons - right.salons;
    } else if (column === 'revenue') {
      cmp = left.revenue - right.revenue;
    }
    if (cmp === 0) {
      cmp = salonCollator.compare(mixLabelOf(table, left), mixLabelOf(table, right));
    }
    return cmp * direction;
  });
}

function renderSegmentTable(table, rows, total) {
  const target = mixTargets[table];
  const buttons = mixSortButtons.filter(button => button.dataset.mixTable === table);
  const active = buttons.find(button => button.dataset.mixSort === mixSortState[table].column);
  DashboardRuntime.setTableSort(buttons, active, mixSortState[table].ascending);
  const items = sortMixRows(table, rows, total).map(row => {
    const item = document.createElement('tr');
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = mixLabelOf(table, row);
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
  mixSnapshot = {
    total,
    tariff: aggregateSegments(salons, salon => salon.tariff ?? 'unknown'),
    crm: aggregateSegments(salons, salon => salon.crm ?? 'unknown'),
    staff: aggregateSegments(salons, salon => staffBucket(salon.employees)),
    city: citySegments(salons),
  };
  for (const table of Object.keys(mixTargets)) {
    renderSegmentTable(table, mixSnapshot[table], total);
  }
}

function handleMixSort(event) {
  const button = event.currentTarget;
  const table = button.dataset.mixTable;
  const column = button.dataset.mixSort;
  const state = mixSortState[table];
  if (!state || !column) return;
  if (state.column === column) state.ascending = !state.ascending;
  else {
    state.column = column;
    state.ascending = column === 'label';
  }
  renderSegmentTable(table, mixSnapshot[table] ?? [], mixSnapshot.total);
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

function medianOf(values) {
  const list = values.filter(v => v != null && !Number.isNaN(Number(v))).map(Number).sort((a, b) => a - b);
  if (!list.length) return null;
  const mid = Math.floor(list.length / 2);
  return list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2;
}

function outcomeDisplayLabel(salon) {
  if (salon.outcome === 'insufficient'
      && Number(salon.alikaApptTotal ?? 0) === 0
      && salon.coverageOk === false) {
    return 'Нет наблюдаемых записей';
  }
  return salon.outcomeLabel || OUTCOME_LABELS[salon.outcome] || salon.outcome;
}

function baseSliceSalons() {
  return salonSnapshot?.salons ?? [];
}

function listedSalons() {
  let salons = baseSliceSalons();
  if (!listFilter) return salons;
  if (listFilter.ids) {
    const ids = new Set(listFilter.ids);
    return salons.filter(salon => ids.has(salon.organizationId));
  }
  if (listFilter.specialty) salons = salons.filter(s => s.specialty === listFilter.specialty);
  if (listFilter.specialtyMix === 'other') {
    const top = new Set(listFilter.topMixes ?? []);
    salons = salons.filter(s => !top.has(specialtyMixKey(s)));
  } else if (listFilter.specialtyMix) {
    salons = salons.filter(s => specialtyMixKey(s) === listFilter.specialtyMix);
  }
  if (listFilter.outcome) salons = salons.filter(s => s.outcome === listFilter.outcome);
  if (listFilter.tenureBucket) {
    salons = salons.filter(s => s[listFilter.tenureAxis] === listFilter.tenureBucket);
  }
  if (listFilter.volumeBucket) salons = salons.filter(s => s.volumeBucket === listFilter.volumeBucket);
  if (listFilter.priceBucket) {
    salons = salons.filter(s => priceBucketOf(s) === listFilter.priceBucket);
    if (listFilter.priceSpecialty) salons = salons.filter(s => s.specialty === listFilter.priceSpecialty);
  }
  return salons;
}

function setListFilter(next, label, { scroll = true } = {}) {
  listFilter = next;
  salonPage = 1;
  const chip = document.getElementById('list-filter-chip');
  const text = document.getElementById('list-filter-label');
  chip.hidden = !next;
  text.textContent = next ? `Выборка · ${label}` : '';
  renderSlices();
  renderSalons();
  if (scroll && next) {
    const title = document.getElementById('salons-title');
    title.focus({ preventScroll: true });
    title.scrollIntoView({ block: 'start' });
  }
}

function clearListFilter() {
  setListFilter(null, '', { scroll: false });
  document.getElementById('salons-title').focus({ preventScroll: true });
}

function setSalonRowAction(row, open, { title = '', selected = false } = {}) {
  const heading = row.querySelector('th');
  const label = heading.textContent.trim().replace(/^[▾▸]\s*/, '');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'row-action';
  button.textContent = `${title || label} →`;
  button.setAttribute('aria-label', `Открыть салоны: ${label}`);
  button.addEventListener('click', open);
  if (title) heading.append(button);
  else heading.replaceChildren(button);
  row.classList.add('table-action-row');
  row.dataset.selected = String(selected);
  row.addEventListener('click', event => {
    if (!event.target.closest('a, button')) open();
  });
}

function fillSliceFilters(salons) {
  const specialtySelect = document.getElementById('slice-price-specialty');
  const specialties = SPECIALTIES.filter(id => salons.some(s => s.specialty === id));
  const options = [new Option('Все', '')];
  for (const id of specialties) {
    options.push(new Option(SPECIALTY_LABELS[id] ?? id, id));
  }
  specialtySelect.replaceChildren(...options);
  specialtySelect.value = specialties.includes(slicePriceSpecialty) || slicePriceSpecialty === ''
    ? slicePriceSpecialty
    : '';
  slicePriceSpecialty = specialtySelect.value;
}

function specialtyGroups(salons) {
  const bySpecialty = new Map();
  for (const id of SPECIALTIES) bySpecialty.set(id, []);
  for (const salon of salons) {
    const key = SPECIALTIES.includes(salon.specialty) ? salon.specialty : 'unknown';
    bySpecialty.get(key).push(salon);
  }
  return SPECIALTIES
    .map(id => ({ id, salons: bySpecialty.get(id) }))
    .filter(row => row.salons.length > 0);
}

function specialtyMixKey(salon) {
  return [...new Set((salon.specialtyNiches ?? [])
    .filter(niche => niche && niche !== 'multi' && niche !== 'unknown'))]
    .sort((left, right) => SPECIALTIES.indexOf(left) - SPECIALTIES.indexOf(right)
      || salonCollator.compare(left, right))
    .join('\0');
}

function specialtyMixLabel(key) {
  if (!key) return 'Без уточнения';
  const parts = key.split('\0').map(id => SPECIALTY_LABELS[id] ?? id);
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return `${parts[0]} · ${parts[1]}`;
  return parts.join(' · ');
}

function multiMixBreakdown(multiSalons) {
  const counts = new Map();
  for (const salon of multiSalons) {
    const key = specialtyMixKey(salon);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const ranked = [...counts.entries()]
    .sort((left, right) => right[1] - left[1]
      || salonCollator.compare(specialtyMixLabel(left[0]), specialtyMixLabel(right[0])));
  const top = ranked.slice(0, 5).map(([key, count]) => ({ key, count, label: specialtyMixLabel(key) }));
  const topKeys = new Set(top.map(row => row.key));
  const otherCount = multiSalons.filter(salon => !topKeys.has(specialtyMixKey(salon))).length;
  return {
    top,
    topKeys,
    otherCount,
    hasOtherMixes: ranked.length > top.length,
  };
}

function renderSpecialtyShare(salons) {
  const body = document.getElementById('specialty-share-rows');
  const empty = document.getElementById('specialty-share-empty');
  const total = salons.length;
  if (!total) {
    body.replaceChildren();
    empty.hidden = false;
    return;
  }
  empty.hidden = true;
  const rows = specialtyGroups(salons)
    .map(row => ({ id: row.id, count: row.salons.length, salons: row.salons }))
    .sort((left, right) => right.count - left.count
      || salonCollator.compare(SPECIALTY_LABELS[left.id], SPECIALTY_LABELS[right.id]));
  const items = [];
  for (const row of rows) {
    const tr = document.createElement('tr');
    const isMulti = row.id === 'multi';
    const pressed = listFilter?.specialty === row.id && !listFilter?.specialtyMix;
    if (isMulti) {
      tr.classList.add('specialty-parent-row');
      const name = document.createElement('th');
      name.scope = 'row';
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'specialty-toggle row-action';
      toggle.setAttribute('aria-expanded', String(multiSpecialtyExpanded));
      const caret = document.createElement('span');
      caret.className = 'specialty-caret';
      caret.setAttribute('aria-hidden', 'true');
      caret.textContent = multiSpecialtyExpanded ? '▾' : '▸';
      toggle.append(caret, document.createTextNode(SPECIALTY_LABELS[row.id]));
      toggle.addEventListener('click', event => {
        event.stopPropagation();
        const restoreFocus = document.activeElement === toggle;
        multiSpecialtyExpanded = !multiSpecialtyExpanded;
        renderSpecialtyShare(salons);
        if (restoreFocus) body.querySelector('.specialty-toggle').focus({ preventScroll: true });
      });
      name.append(toggle);
      const count = document.createElement('td');
      count.textContent = integer.format(row.count);
      const share = document.createElement('td');
      share.textContent = `${percent.format(100 * row.count / total)} %`;
      tr.append(name, count, share);
    } else {
      tr.innerHTML = `
        <th scope="row">${SPECIALTY_LABELS[row.id]}</th>
        <td>${integer.format(row.count)}</td>
        <td>${percent.format(100 * row.count / total)} %</td>`;
    }
    const open = () => setListFilter({ specialty: row.id }, `Направление: ${SPECIALTY_LABELS[row.id]}`);
    setSalonRowAction(tr, open, { title: isMulti ? 'Салоны' : '', selected: pressed });
    items.push(tr);

    if (isMulti && multiSpecialtyExpanded) {
      const { top, topKeys, otherCount, hasOtherMixes } = multiMixBreakdown(row.salons);
      for (const mix of top) {
        const child = document.createElement('tr');
        child.className = 'specialty-child-row';
        child.innerHTML = `
          <th scope="row">${mix.label}</th>
          <td>${integer.format(mix.count)}</td>
          <td>${percent.format(100 * mix.count / total)} %</td>`;
        const openChild = () => setListFilter(
          { specialty: 'multi', specialtyMix: mix.key, topMixes: [...topKeys] },
          `Несколько направлений · ${mix.label}`,
        );
        setSalonRowAction(child, openChild, {
          selected: listFilter?.specialty === 'multi' && listFilter?.specialtyMix === mix.key,
        });
        items.push(child);
      }
      if (hasOtherMixes || otherCount > 0) {
        const child = document.createElement('tr');
        child.className = 'specialty-child-row';
        child.innerHTML = `
          <th scope="row">Другие сочетания</th>
          <td>${integer.format(otherCount)}</td>
          <td>${percent.format(100 * otherCount / total)} %</td>`;
        const openChild = () => setListFilter(
          { specialty: 'multi', specialtyMix: 'other', topMixes: [...topKeys] },
          'Несколько направлений · Другие сочетания',
        );
        setSalonRowAction(child, openChild, {
          selected: listFilter?.specialty === 'multi' && listFilter?.specialtyMix === 'other',
        });
        items.push(child);
      }
    }
  }
  body.replaceChildren(...items);
}

function formatWindowDay(value) {
  if (!value) return '—';
  return windowDay
    .format(new Date(`${String(value).slice(0, 10)}T12:00:00Z`))
    .replace(/\s*г\.$/, '');
}

function updateSpecialtyOutcomeWindow() {
  const el = document.getElementById('specialty-outcome-window');
  if (!el) return;
  const from = formatWindowDay(sliceWindow.start);
  const to = formatWindowDay(sliceWindow.end);
  el.textContent = `Записи и визиты — за 28 завершённых календарных дней по МСК: ${from} – ${to}.`;
}

function formatVisitShare(withVisit, total) {
  if (!total) return '—';
  const share = Math.round(100 * withVisit / total);
  return `${integer.format(withVisit)} из ${integer.format(total)} (${integer.format(share)} %)`;
}

function renderSpecialtyOutcome(salons) {
  const body = document.getElementById('specialty-outcome-rows');
  const empty = document.getElementById('specialty-outcome-empty');
  updateSpecialtyOutcomeWindow();
  if (!salons.length) {
    body.replaceChildren();
    empty.hidden = false;
    return;
  }
  empty.hidden = true;
  const items = [];
  for (const row of specialtyGroups(salons)) {
    const total = row.salons.length;
    const counts = Object.fromEntries(OUTCOMES.map(outcome => [
      outcome,
      row.salons.filter(s => s.outcome === outcome).length,
    ]));
    const withVisit = counts.has_visit;
    const expanded = expandedSpecialtyOutcomes.has(row.id);
    const tr = document.createElement('tr');
    tr.dataset.specialtyId = row.id;
    tr.dataset.expanded = String(expanded);

    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = SPECIALTY_LABELS[row.id];

    const count = document.createElement('td');
    count.className = 'num-cell';
    count.textContent = integer.format(total);

    const visit = document.createElement('td');
    visit.className = 'num-cell';
    visit.textContent = formatVisitShare(withVisit, total);

    const breakdown = document.createElement('td');
    const expand = document.createElement('button');
    expand.type = 'button';
    expand.className = 'specialty-outcome-expand';
    expand.setAttribute('aria-expanded', String(expanded));
    expand.setAttribute(
      'aria-label',
      `${expanded ? 'Скрыть' : 'Показать'} разбивку исходов: ${SPECIALTY_LABELS[row.id]}`,
    );
    const caret = document.createElement('span');
    caret.className = 'specialty-caret';
    caret.setAttribute('aria-hidden', 'true');
    caret.textContent = expanded ? '▾' : '▸';
    const track = document.createElement('span');
    track.className = 'outcome-mini-track';
    track.setAttribute('aria-hidden', 'true');
    for (const outcome of OUTCOMES) {
      const n = counts[outcome];
      if (!n) continue;
      const seg = document.createElement('span');
      seg.className = 'outcome-mini-seg';
      seg.dataset.outcome = outcome;
      seg.style.flex = String(n);
      track.append(seg);
    }
    expand.append(caret, track);
    expand.addEventListener('click', event => {
      event.stopPropagation();
      const restoreFocus = document.activeElement === expand;
      if (expanded) expandedSpecialtyOutcomes.delete(row.id);
      else expandedSpecialtyOutcomes.add(row.id);
      renderSpecialtyOutcome(salons);
      if (restoreFocus) {
        const next = body.querySelector(
          `tr[data-specialty-id="${row.id}"] .specialty-outcome-expand`,
        );
        next?.focus({ preventScroll: true });
      }
    });
    breakdown.append(expand);
    tr.append(name, count, visit, breakdown);
    setSalonRowAction(tr, () => {
      setListFilter({ specialty: row.id }, `Направление: ${SPECIALTY_LABELS[row.id]}`);
    }, { selected: listFilter?.specialty === row.id && !listFilter?.specialtyMix });
    items.push(tr);

    if (expanded) {
      for (const outcome of OUTCOMES) {
        const n = counts[outcome];
        const child = document.createElement('tr');
        child.className = 'specialty-outcome-child';
        const childName = document.createElement('th');
        childName.scope = 'row';
        const swatch = document.createElement('span');
        swatch.className = 'specialty-outcome-swatch outcome-mini-seg';
        swatch.dataset.outcome = outcome;
        swatch.setAttribute('aria-hidden', 'true');
        childName.append(swatch, document.createTextNode(DIRECTION_OUTCOME_LABELS[outcome]));
        const childCount = document.createElement('td');
        childCount.className = 'num-cell';
        childCount.textContent = integer.format(n);
        const childShare = document.createElement('td');
        childShare.className = 'num-cell';
        childShare.colSpan = 2;
        childShare.textContent = total
          ? `${integer.format(Math.round(100 * n / total))} % от направления`
          : '—';
        child.append(childName, childCount, childShare);
        items.push(child);
      }
    }
  }
  body.replaceChildren(...items);
}

function renderSpecialtyMedian(salons) {
  const body = document.getElementById('specialty-median-rows');
  const empty = document.getElementById('specialty-median-empty');
  if (!body) return;
  if (!salons.length) {
    body.replaceChildren();
    if (empty) empty.hidden = false;
    return;
  }
  if (empty) empty.hidden = true;
  const rows = specialtyGroups(salons)
    .map(row => ({
      id: row.id,
      count: row.salons.length,
      median: medianOf(row.salons.map(revenueOf)),
    }))
    .sort((left, right) => (right.median ?? -1) - (left.median ?? -1)
      || right.count - left.count
      || salonCollator.compare(SPECIALTY_LABELS[left.id], SPECIALTY_LABELS[right.id]));
  body.replaceChildren(...rows.map(row => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <th scope="row">${SPECIALTY_LABELS[row.id]}</th>
      <td class="num-cell">${integer.format(row.count)}</td>
      <td class="num-cell">${formatMoney(row.median)}</td>`;
    return tr;
  }));
}

function renderOutcomeTable(salons) {
  const total = salons.length;
  const body = document.getElementById('outcome-rows');
  const rows = OUTCOMES.map(outcome => {
    const group = salons.filter(s => s.outcome === outcome);
    const apptTotal = group.reduce((sum, s) => sum + Number(s.alikaApptTotal ?? 0), 0);
    const arrived = group.reduce((sum, s) => sum + Number(s.alikaApptArrived ?? 0), 0);
    const notArrived = group.reduce((sum, s) => sum + Number(s.alikaApptNotArrived ?? 0), 0);
    const cancelled = group.reduce((sum, s) => sum + Number(s.alikaApptCancelled ?? 0), 0);
    const pending = group.reduce((sum, s) => sum + Number(s.alikaApptPending ?? 0), 0);
    const denom = arrived + notArrived;
    const rate = denom ? `${percent.format(100 * arrived / denom)} % (${integer.format(arrived)}/${integer.format(denom)})` : '—';
    const label = outcome === 'insufficient'
      ? (() => {
        const noObs = group.filter(s => Number(s.alikaApptTotal ?? 0) === 0 && s.coverageOk === false).length;
        return noObs === group.length && group.length
          ? 'Нет наблюдаемых записей'
          : OUTCOME_LABELS[outcome];
      })()
      : OUTCOME_LABELS[outcome];
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <th scope="row">${label}</th>
      <td>${integer.format(group.length)}</td>
      <td>${total ? `${percent.format(100 * group.length / total)} %` : '—'}</td>
      <td>${integer.format(apptTotal)}</td>
      <td>${integer.format(arrived)}</td>
      <td>${rate}</td>
      <td>${integer.format(cancelled)}</td>
      <td>${integer.format(pending)}</td>`;
    const open = () => setListFilter({ outcome }, `Исход: ${label}`);
    setSalonRowAction(tr, open, { selected: listFilter?.outcome === outcome });
    return tr;
  });
  body.replaceChildren(...rows);
}

function renderTenureTable(salons) {
  const key = tenureMode === 'active' ? 'activeTenureBucket' : 'tenureBucket';
  const body = document.getElementById('tenure-rows');
  body.replaceChildren(...TENURE_BUCKETS.map(bucket => {
    const group = salons.filter(s => s[key] === bucket);
    const withVisit = group.filter(s => s.outcome === 'has_visit').length;
    const medRevenue = medianOf(group.map(revenueOf));
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <th scope="row">${TENURE_LABELS[bucket]}</th>
      <td>${integer.format(group.length)}</td>
      <td>${group.length ? `${percent.format(100 * withVisit / group.length)} %` : '—'}</td>
      <td class="num-cell">${formatMoney(medRevenue)}</td>`;
    const open = () => setListFilter(
      { tenureBucket: bucket, tenureAxis: key },
      `${tenureMode === 'active' ? 'Дней в active' : 'С подключения'}: ${TENURE_LABELS[bucket]}`,
    );
    setSalonRowAction(tr, open, { selected: listFilter?.tenureBucket === bucket && listFilter.tenureAxis === key });
    return tr;
  }));
}

function updateVolumeWindow() {
  const el = document.getElementById('volume-window');
  if (!el) return;
  const from = formatWindowDay(sliceWindow.start);
  const to = formatWindowDay(sliceWindow.end);
  el.textContent = `Окно снимка: ${from} – ${to}. Группы — по числу всех состоявшихся визитов в журнале салона за 28 завершённых календарных дней по МСК. Учитываются визиты из всех источников.`;
}

function renderVolumeTable(salons) {
  const body = document.getElementById('volume-rows');
  const empty = document.getElementById('volume-empty');
  const table = document.getElementById('volume-table');
  updateVolumeWindow();
  const total = salons.length;
  if (!total) {
    body.replaceChildren();
    empty.hidden = false;
    if (table) table.hidden = true;
    return;
  }
  empty.hidden = true;
  if (table) table.hidden = false;
  body.replaceChildren(...VOLUME_BUCKETS.map(bucket => {
    const group = salons.filter(s => s.volumeBucket === bucket);
    const count = group.length;
    const share = total ? count / total : 0;
    const mastersMed = bucket === 'insufficient'
      ? null
      : medianOf(group.map(s => s.mastersWithVisits28));
    const tr = document.createElement('tr');
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = VOLUME_LABELS[bucket];
    const countCell = document.createElement('td');
    countCell.textContent = integer.format(count);
    const shareCell = document.createElement('td');
    const shareWrap = document.createElement('div');
    shareWrap.className = 'volume-share-cell';
    const shareText = document.createElement('span');
    shareText.textContent = total ? `${percent.format(100 * share)} %` : '—';
    const track = document.createElement('span');
    track.className = 'volume-share-track';
    track.setAttribute('aria-hidden', 'true');
    const fill = document.createElement('span');
    fill.className = bucket === 'insufficient' ? 'volume-share-fill is-muted' : 'volume-share-fill';
    fill.style.width = `${100 * share}%`;
    track.append(fill);
    shareWrap.append(shareText, track);
    shareCell.append(shareWrap);
    const mastersCell = document.createElement('td');
    if (bucket === 'insufficient') {
      mastersCell.textContent = '—';
      mastersCell.title = 'Окно наблюдения или покрытие данными неполные';
    } else {
      mastersCell.textContent = mastersMed == null ? '—' : decimal.format(mastersMed);
    }
    tr.append(name, countCell, shareCell, mastersCell);
    if (count > 0) {
      setSalonRowAction(tr, () => setListFilter(
        { volumeBucket: bucket },
        `Визитов на салон: ${VOLUME_LABELS[bucket]}`,
      ), { selected: listFilter?.volumeBucket === bucket });
    }
    return tr;
  }));
}

function renderPriceTable(salons) {
  const scoped = slicePriceSpecialty
    ? salons.filter(s => s.specialty === slicePriceSpecialty)
    : salons;
  const eligible = scoped.filter(s => s.priceEligible);
  const total = eligible.length;
  const rows = PRICE_BUCKETS.map((bucket, index) => {
    const group = eligible.filter(s => priceBucketOf(s) === bucket);
    const withVisit = group.filter(s => s.outcome === 'has_visit').length;
    return {
      bucket,
      index,
      salons: group.length,
      share: total ? group.length / total : 0,
      visitShare: group.length ? withVisit / group.length : null,
      withVisit,
    };
  });
  const direction = priceSortAscending ? 1 : -1;
  rows.sort((left, right) => {
    let cmp = 0;
    if (priceSortColumn === 'price') cmp = left.index - right.index;
    else if (priceSortColumn === 'salons') cmp = left.salons - right.salons;
    else if (priceSortColumn === 'share') cmp = left.share - right.share;
    else if (priceSortColumn === 'visitShare') {
      const a = left.visitShare;
      const b = right.visitShare;
      if (a == null && b == null) cmp = 0;
      else if (a == null) cmp = 1;
      else if (b == null) cmp = -1;
      else cmp = a - b;
    }
    if (cmp === 0) cmp = left.index - right.index;
    return cmp * direction;
  });
  DashboardRuntime.setTableSort(
    priceSortButtons,
    priceSortButtons.find(button => button.dataset.priceSort === priceSortColumn),
    priceSortAscending,
  );
  const body = document.getElementById('price-rows');
  body.replaceChildren(...rows.map(row => {
    const tr = document.createElement('tr');
    const visitShareText = row.visitShare == null
      ? '—'
      : `${percent.format(100 * row.visitShare)} %`;
    tr.innerHTML = `
      <th scope="row">${PRICE_LABELS[row.bucket]}</th>
      <td class="num-cell">${integer.format(row.salons)}</td>
      <td class="num-cell">${total ? `${percent.format(100 * row.share)} %` : '—'}</td>
      <td class="num-cell">${visitShareText}</td>`;
    const open = () => setListFilter(
      { priceBucket: row.bucket, priceSpecialty: slicePriceSpecialty },
      `Цена по прайсу: ${PRICE_LABELS[row.bucket]}${slicePriceSpecialty ? ` · ${SPECIALTY_LABELS[slicePriceSpecialty]}` : ''}`,
    );
    setSalonRowAction(tr, open, { selected: listFilter?.priceBucket === row.bucket && listFilter.priceSpecialty === slicePriceSpecialty });
    return tr;
  }));
}

function handlePriceSort(event) {
  const column = event.currentTarget.dataset.priceSort;
  priceSortAscending = column === priceSortColumn ? !priceSortAscending : column === 'price';
  priceSortColumn = column;
  renderPriceTable(baseSliceSalons());
}

function renderSlices() {
  const salons = baseSliceSalons();
  renderSpecialtyShare(salons);
  renderSpecialtyOutcome(salons);
  renderOutcomeTable(salons);
  renderTenureTable(salons);
  renderVolumeTable(salons);
  renderPriceTable(salons);
  renderSpecialtyMedian(salons);
}

function renderSalons() {
  const salons = listedSalons();
  const { page, start, end } = DashboardRuntime.renderSalonPage(salons.length, salonPage, salonsPerPage, { filtered: Boolean(listFilter) });
  salonPage = page;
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
    employees.textContent = DashboardRuntime.formatCount(salon.employees);
    const days = document.createElement('td');
    days.className = 'num-cell';
    days.textContent = DashboardRuntime.formatCount(salon.daysInStatus);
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
}

function handleSalonSort(event) {
  const column = event.currentTarget.dataset.salonSort;
  salonSortAscending = column === salonSortColumn ? !salonSortAscending : false;
  salonSortColumn = column;
  salonPage = 1;
  DashboardRuntime.setTableSort(
    salonSortButtons,
    salonSortButtons.find(button => button.dataset.salonSort === salonSortColumn),
    salonSortAscending,
  );
  renderSalons();
}

function handleSalonsDownload() {
  const { date } = salonSnapshot;
  const salons = listedSalons();
  const headers = [
    'Салон', 'Город', 'CRM', 'CRM id', 'Тариф', 'Сотрудники', 'Дней в active',
    'Дней с подключения', 'Специализация', 'Исход', 'Записи Алики', 'Визиты Алики',
    'Визиты салона 28д', 'Цена по прайсу', 'Выручка 28д', 'Success 28д',
    'Выручка всё время', 'Success всё время', 'Долг', 'Адрес', 'organization_id',
  ];
  const lines = [headers.map(header => csvCell(header)).join(';')];
  for (const salon of sortedSalons(salons)) {
    lines.push([
      csvCell(salonName(salon)), csvCell(salon.city), csvCell(salon.crm), csvCell(salon.crmId, true),
      csvCell(tariffLabel(salon.tariff)), csvCell(salon.employees), csvCell(salon.daysInStatus),
      csvCell(salon.daysSinceConnect),
      csvCell(SPECIALTY_LABELS[salon.specialty] ?? salon.specialty),
      csvCell(outcomeDisplayLabel(salon)),
      csvCell(salon.alikaApptTotal), csvCell(salon.alikaApptArrived),
      csvCell(salon.salonArrived28), csvCell(salon.priceEligible ? salon.priceMedian : ''),
      csvCell(salon.revenue28), csvCell(salon.successPays28),
      csvCell(salon.revenueAll), csvCell(salon.successPaysAll),
      csvCell(salon.debt), csvCell(salon.address), csvCell(salon.organizationId),
    ].join(';'));
  }
  DashboardRuntime.downloadCsv(lines, `active-${exportDate.format(date)}.csv`);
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
  fillSliceFilters(salons);
  renderSlices();
  renderSalons();
}

function displayReport(data) {
  const { snapshot, summary, active } = data;
  const date = new Date(snapshot);
  const time = document.getElementById('snapshot');
  time.dateTime = date.toISOString();
  time.textContent = DashboardRuntime.formatDataAsOf(date);
  document.getElementById('current-count').textContent = integer.format(summary.active);
  document.getElementById('success-bookings').textContent = integer.format(active.successBookings ?? 0);
  report.hidden = false;
  statusData = active;
  sliceWindow = {
    start: active.windowStart ?? null,
    end: active.windowEnd ?? null,
  };
  renderStatus();
  journalDays = active.journalDays ?? [];
  renderFlows();
  renderPathOutcomes(active.outcomes);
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
    DashboardRuntime.showSnapshotError(refreshStatus, !report.hidden);
  } finally {
    refresh.disabled = false;
  }
}

refresh.addEventListener('click', () => refreshReport());
downloadSalons.addEventListener('click', handleSalonsDownload);
salonPrev.addEventListener('click', () => { salonPage -= 1; renderSalons(); });
salonNext.addEventListener('click', () => { salonPage += 1; renderSalons(); });
for (const button of salonSortButtons) button.addEventListener('click', handleSalonSort);
for (const button of pathOutcomeSortButtons) button.addEventListener('click', handlePathOutcomeSort);
for (const button of mixSortButtons) button.addEventListener('click', handleMixSort);
document.getElementById('list-filter-clear').addEventListener('click', clearListFilter);
document.getElementById('slice-price-specialty').addEventListener('change', event => {
  slicePriceSpecialty = event.target.value;
  renderPriceTable(baseSliceSalons());
});
for (const button of priceSortButtons) button.addEventListener('click', handlePriceSort);
for (const button of document.querySelectorAll('#tenure-mode [data-tenure-mode]')) {
  button.addEventListener('click', () => {
    tenureMode = button.dataset.tenureMode;
    for (const option of document.querySelectorAll('#tenure-mode [data-tenure-mode]')) {
      option.setAttribute('aria-pressed', String(option === button));
    }
    renderTenureTable(baseSliceSalons());
  });
}
window.addEventListener('resize', () => {
  if (!report.hidden) drawChart();
});
refreshReport(true);
