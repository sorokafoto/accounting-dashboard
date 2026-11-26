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
const winbackChart = document.getElementById('winback-chart');
const winbackFrame = document.getElementById('winback-frame');
const winbackCanvas = document.getElementById('winback-canvas');
const winbackList = document.getElementById('winback-weeks');
const winbackTooltip = document.getElementById('winback-tooltip');
const winbackDetail = document.getElementById('winback-detail');
const agingRows = document.getElementById('aging-rows');
const crmRows = document.getElementById('crm-rows');
const originRows = document.getElementById('origin-rows');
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
const salonCollator = new Intl.Collator('ru-RU', { numeric: true, sensitivity: 'base' });
const signed = new Intl.NumberFormat('ru-RU', { signDisplay: 'exceptZero' });
const percent = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const decimal = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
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
const winbackLabels = {
  day: { bar: 'За день', period: 'За день' },
  week: { bar: 'За неделю', period: 'За неделю' },
  month: { bar: 'За месяц', period: 'За месяц' },
};
const agingLabels = new Map([
  ['<30', 'до 30 дней'],
  ['30-90', '30–90 дней'],
  ['90-180', '90–180 дней'],
  ['180+', '180+ дней'],
  ['unknown', 'Дата неизвестна'],
]);
const originLabels = new Map([
  ['active', 'active'],
  ['trial', 'trial'],
  ['payment_error', 'payment_error'],
  ['sync_failed', 'sync_failed'],
  ['disabled', 'disabled'],
  ['missing_journal', 'Неизвестен'],
  ['unknown', 'Неизвестен'],
]);
const tariffLabels = new Map([
  [1, '~300 ₽'],
  [2, '~599 ₽'],
  ['1', '~300 ₽'],
  ['2', '~599 ₽'],
]);
const numericSalonSorts = new Set(['daysInStatus', 'draftPriority', 'successPays', 'employees', 'tariff']);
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
let salonSortColumn = 'draftPriority';
let salonSortAscending = false;
let salonPage = 1;
let winbackDays = [];
let winbackPoints = [];
let winbackPeriod = 'month';
let selectedWinback;
let hoveredWinback;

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
  return monthTitle.format(new Date(`${point.month}T00:00:00Z`));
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
  const labels = statusLabels[statusPeriod];
  document.getElementById('stock-delta-label').textContent = labels.legend;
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
  return `${label}${partial} · Включено ${integer.format(flow.exited)} · Выключено ${integer.format(flow.entered)} · Дельта ${formatChange(flow.entered - flow.exited)}`;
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

connectPeriodSwitch('winback-period', period => {
  if (winbackPeriod !== period) selectedWinback = undefined;
  winbackPeriod = period;
  renderWinbacks();
});

function winbackRange(point) {
  if (winbackPeriod === 'week') return weekRange({ week: point.key, current: point.current });
  if (winbackPeriod === 'day') {
    return weekDay.format(new Date(`${point.key}T00:00:00Z`)) + (point.current ? ' (сегодня)' : '');
  }
  return monthTitle.format(new Date(`${point.key}T00:00:00Z`));
}

function describeWinback(point) {
  return `${winbackRange(point)} · ${winbackLabels[winbackPeriod].period} ${integer.format(point.winbacks)} · Накопительно ${integer.format(point.cumulative)}`;
}

function winbackBuckets(days, period) {
  if (period === 'day') {
    const last = days.at(-1)?.day;
    return days.map(day => ({
      key: day.day,
      winbacks: day.winbacks,
      cumulative: day.cumulative,
      partial: day.partial,
      current: day.day === last,
    }));
  }
  const groups = new Map();
  for (const day of days) {
    const key = period === 'week' ? day.week : day.month;
    const group = groups.get(key) ?? {
      key, winbacks: 0, cumulative: 0, days: 0, partial: false,
    };
    group.winbacks += day.winbacks;
    group.cumulative = day.cumulative;
    group.days++;
    group.partial ||= day.partial;
    groups.set(key, group);
  }
  const buckets = Array.from(groups.values());
  const lastKey = buckets.at(-1)?.key;
  return buckets.map(group => ({
    ...group,
    current: group.key === lastKey,
    partial: group.partial || (period === 'week' ? group.days < 7 : false),
  }));
}

function drawWinbackChart() {
  const width = winbackCanvas.clientWidth;
  const height = winbackCanvas.clientHeight;
  if (!winbackPoints.length || !width || !height) return;

  const density = window.devicePixelRatio || 1;
  winbackCanvas.width = Math.round(width * density);
  winbackCanvas.height = Math.round(height * density);
  const context = winbackCanvas.getContext('2d');
  context.scale(density, density);

  const styles = getComputedStyle(winbackFrame);
  const color = token => styles.getPropertyValue(token).trim();
  const normalFont = `12px ${styles.fontFamily}`;
  const labelFont = `600 ${normalFont}`;
  const left = winbackList.offsetLeft;
  const right = left + winbackList.clientWidth;
  const stepX = (right - left) / winbackPoints.length;
  const top = 25;
  const bottom = height - 23;
  const areaFloor = top + (bottom - top) * 2 / 3;
  const barTop = areaFloor + 18;
  const barBottom = bottom - 5;
  const leftMax = axisCeiling(Math.max(1, ...winbackPoints.map(point => point.cumulative)));
  const rightMax = axisCeiling(Math.max(1, ...winbackPoints.map(point => point.winbacks)));
  const areaY = amount => areaFloor - amount / leftMax * (areaFloor - top);
  const barHeight = amount => amount / rightMax * (barBottom - barTop);
  const points = winbackPoints.map((point, index) => ({
    x: left + (index + 0.5) * stepX,
    y: areaY(point.cumulative),
  }));

  const activeIndex = winbackPoints.findIndex(point => point.key === (hoveredWinback ?? selectedWinback));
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
  for (const value of [rightMax, 0]) {
    const y = value === 0 ? barBottom : barBottom - barHeight(value);
    context.fillText(integer.format(value), right + 8, y);
  }

  const lineColor = color('--chart-line');
  traceSegments(context, points, areaFloor, lineColor);
  const first = 0;
  const peak = winbackPoints.reduce((best, point, index) => (
    point.cumulative >= winbackPoints[best].cumulative ? index : best
  ), first);
  const labeled = new Set([first, peak, winbackPoints.length - 1]);
  context.textAlign = 'center';
  context.font = labelFont;
  context.fillStyle = lineColor;
  for (const [index, point] of points.entries()) {
    context.beginPath();
    context.arc(point.x, point.y, labeled.has(index) ? 3 : 2, 0, 2 * Math.PI);
    context.fill();
    if (labeled.has(index)) {
      context.fillText(integer.format(winbackPoints[index].cumulative), point.x, point.y - 11);
    }
  }

  const barWidth = Math.min(38, stepX * 0.47);
  winbackPoints.forEach((point, index) => {
    const { x } = points[index];
    if (point.winbacks > 0) {
      const heightBar = Math.max(1, barHeight(point.winbacks));
      context.fillStyle = color('--increase');
      context.fillRect(x - barWidth / 2, barBottom - heightBar, barWidth, heightBar);
      context.font = labelFont;
      context.fillText(integer.format(point.winbacks), x, barBottom - heightBar - 9);
    }
    context.font = normalFont;
    context.fillStyle = color('--muted');
    const date = new Date(`${point.key}T00:00:00Z`);
    const label = winbackPeriod === 'month'
      ? monthTick.format(date).replace(/\s*г\.$/, '')
      : weekDay.format(date);
    context.fillText(label + (point.current ? '*' : ''), x, height - 10);
  });
}

function showWinbackTooltip(control, point) {
  hoveredWinback = point.key;
  document.getElementById('winback-tooltip-period').textContent = winbackRange(point);
  document.getElementById('winback-tooltip-period-count').textContent =
    `${winbackLabels[winbackPeriod].period} ${integer.format(point.winbacks)}`;
  document.getElementById('winback-tooltip-total').textContent =
    `Накопительно ${integer.format(point.cumulative)}`;
  winbackTooltip.hidden = false;
  const target = winbackList.offsetLeft + control.offsetLeft + control.offsetWidth / 2;
  const min = winbackChart.scrollLeft + 6;
  const max = winbackChart.scrollLeft + winbackChart.clientWidth - winbackTooltip.offsetWidth - 6;
  winbackTooltip.style.left = `${Math.max(min, Math.min(target - winbackTooltip.offsetWidth / 2, max))}px`;
  drawWinbackChart();
}

function hideWinbackTooltip() {
  winbackTooltip.hidden = true;
  hoveredWinback = undefined;
  drawWinbackChart();
}

function selectWinback(point) {
  selectedWinback = point.key;
  for (const control of winbackList.children) {
    control.setAttribute('aria-pressed', String(control.dataset.period === selectedWinback));
  }
  winbackDetail.textContent = describeWinback(point);
  drawWinbackChart();
}

function renderWinbacks() {
  winbackPoints = winbackBuckets(winbackDays, winbackPeriod);
  document.getElementById('winback-bar-label').textContent = winbackLabels[winbackPeriod].bar;
  const hasData = winbackPoints.some(point => point.cumulative > 0 || point.winbacks > 0);
  winbackChart.hidden = !hasData;
  winbackDetail.hidden = !hasData;
  document.getElementById('winback-legend').hidden = !hasData;
  document.getElementById('winback-empty').hidden = hasData;
  const step = winbackPeriod === 'day' ? 44 : 52;
  winbackFrame.style.minWidth = `${Math.max(440, winbackPoints.length * step + 104)}px`;
  winbackTooltip.hidden = true;
  hoveredWinback = undefined;

  const buttons = winbackPoints.map(point => {
    const control = document.createElement('button');
    control.className = 'week';
    control.type = 'button';
    control.dataset.period = point.key;
    control.setAttribute('aria-label', describeWinback(point));
    control.addEventListener('pointerenter', () => showWinbackTooltip(control, point));
    control.addEventListener('pointerleave', hideWinbackTooltip);
    control.addEventListener('focus', () => showWinbackTooltip(control, point));
    control.addEventListener('blur', hideWinbackTooltip);
    control.addEventListener('keydown', event => { if (event.key === 'Escape') hideWinbackTooltip(); });
    control.addEventListener('click', () => {
      selectWinback(point);
      showWinbackTooltip(control, point);
    });
    return control;
  });
  winbackList.replaceChildren(...buttons);
  const selected = winbackPoints.find(point => point.key === selectedWinback) ?? winbackPoints.at(-1);
  if (selected) selectWinback(selected);
}

function originLabel(origin) {
  return originLabels.get(origin) ?? origin;
}

function agingLabel(bucket) {
  return agingLabels.get(bucket) ?? bucket;
}

function salonName(salon) {
  return salon.name || salon.organizationId;
}

function crmLabel(salon) {
  if (!salon.crmId) return salon.crm ?? '—';
  return `${salon.crm} · ${salon.crmId}`;
}

function tariffLabel(tariff) {
  if (tariff === null || tariff === undefined || tariff === '') return '—';
  return tariffLabels.get(tariff) ?? String(tariff);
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

function formatMedianDays(value) {
  if (value === null || value === undefined) return '—';
  return Number.isInteger(value) ? integer.format(value) : decimal.format(value);
}

function renderShareTable(target, rows, labelOf, total) {
  const items = rows.map(row => {
    const item = document.createElement('tr');
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = labelOf(row);
    const count = document.createElement('td');
    count.textContent = integer.format(row.salons);
    const share = document.createElement('td');
    share.textContent = total ? `${percent.format(100 * row.salons / total)} %` : '—';
    item.append(name, count, share);
    return item;
  });
  target.replaceChildren(...items);
}

function renderMix(disabled, total) {
  document.getElementById('mix-grid').hidden = total === 0;
  document.getElementById('mix-empty').hidden = total > 0;
  renderShareTable(agingRows, disabled.aging ?? [], row => agingLabel(row.bucket), total);
  renderShareTable(crmRows, disabled.crm ?? [], row => row.crm, total);
  renderShareTable(originRows, disabled.origins ?? [], row => originLabel(row.origin), total);
}

function appendSalonDetail(cell, value) {
  if (!value) return;
  const detail = document.createElement('small');
  detail.className = 'salon-detail';
  detail.textContent = value;
  cell.append(detail);
}

function sortedSalons(salons) {
  const value = {
    name: salonName,
    crm: salon => salon.crm ?? '',
    tariff: salon => salon.tariff,
    daysInStatus: salon => salon.daysInStatus,
    draftPriority: salon => salon.draftPriority,
    enteredFrom: salon => originLabel(salon.enteredFrom),
    successPays: salon => salon.successPays,
    employees: salon => salon.employees,
    address: salon => salon.address ?? '',
  }[salonSortColumn];
  const direction = salonSortAscending ? 1 : -1;
  return salons.map(salon => ({ salon, key: value(salon) })).sort((left, right) => {
    if (left.key === right.key) {
      if (salonSortColumn === 'draftPriority') {
        const days = (left.salon.daysInStatus ?? Number.POSITIVE_INFINITY)
          - (right.salon.daysInStatus ?? Number.POSITIVE_INFINITY);
        if (days) return days;
      }
      return salonCollator.compare(salonName(left.salon), salonName(right.salon));
    }
    if (left.key === null || left.key === '') return 1;
    if (right.key === null || right.key === '') return -1;
    const difference = numericSalonSorts.has(salonSortColumn)
      ? left.key - right.key : salonCollator.compare(left.key, right.key);
    return difference * direction;
  }).map(({ salon }) => salon);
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
    const days = document.createElement('td');
    days.className = 'status-days';
    days.textContent = salon.daysInStatus === null ? '—' : integer.format(salon.daysInStatus);
    const priority = document.createElement('td');
    priority.className = 'num-cell';
    priority.textContent = salon.draftPriority === null || salon.draftPriority === undefined
      ? '—' : integer.format(salon.draftPriority);
    const origin = document.createElement('td');
    origin.textContent = originLabel(salon.enteredFrom);
    const pays = document.createElement('td');
    pays.className = 'num-cell';
    pays.textContent = integer.format(salon.successPays ?? 0);
    const employees = document.createElement('td');
    employees.className = 'num-cell';
    employees.textContent = integer.format(salon.employees ?? 0);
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
    row.append(name, crm, tariff, days, priority, origin, pays, employees, contact, phone, address, organizationId);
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
  salonSortAscending = column === salonSortColumn ? !salonSortAscending : !numericSalonSorts.has(column);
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
    'Салон', 'Город', 'CRM', 'CRM id', 'Тариф', 'Дней в статусе', 'Приоритет',
    'Статус до отключения', 'Успешных оплат', 'Сотрудников',
    'Контактное лицо', 'Телефон', 'Источник телефона', 'Адрес', 'organization_id',
  ];
  const lines = [headers.map(header => csvCell(header)).join(';')];
  for (const salon of sortedSalons(salons)) {
    lines.push([
      csvCell(salonName(salon)), csvCell(salon.city), csvCell(salon.crm), csvCell(salon.crmId, true),
      csvCell(tariffLabel(salon.tariff)), csvCell(salon.daysInStatus), csvCell(salon.draftPriority),
      csvCell(originLabel(salon.enteredFrom)), csvCell(salon.successPays), csvCell(salon.employees),
      csvCell(salon.contactName), csvCell(formatSalonPhone(salon.phone).label, true),
      csvCell(phoneSources.get(salon.phoneSource)), csvCell(salon.address), csvCell(salon.organizationId),
    ].join(';'));
  }
  const file = new Blob(['\uFEFF', lines.join('\r\n'), '\r\n'], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = `disabled-${exportDate.format(date)}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function displayReport(data) {
  const { snapshot, summary, disabled } = data;
  const date = new Date(snapshot);
  const time = document.getElementById('snapshot');
  time.dateTime = date.toISOString();
  time.textContent = formatDataAsOf(date);
  const total = summary.disabled;
  document.getElementById('current-count').textContent = integer.format(total);
  document.getElementById('median-days').textContent = formatMedianDays(disabled.medianDays);
  document.getElementById('winbacks-count').textContent = integer.format(disabled.winBacks ?? 0);
  report.hidden = false;
  statusData = disabled;
  renderStatus();
  winbackDays = disabled.winbackDays ?? [];
  renderWinbacks();
  journalDays = disabled.journalDays ?? [];
  renderFlows();
  renderMix(disabled, total);
  salonSnapshot = { salons: disabled.salons, date };
  renderSalons();
}

async function refreshReport(useCache = false) {
  refresh.disabled = true;
  refreshStatus.removeAttribute('data-error');
  refreshStatus.textContent = useCache ? 'Загружаю срез…' : 'Запрашиваю данные…';
  try {
    const { data, updated } = await DashboardRuntime.loadSnapshot('disabled', { preferCache: useCache });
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
new ResizeObserver(drawWinbackChart).observe(winbackFrame);
chart.addEventListener('scroll', hideTooltip);
winbackChart.addEventListener('scroll', hideWinbackTooltip);
refreshReport(true);
