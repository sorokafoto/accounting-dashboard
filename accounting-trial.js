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
const monthNames = new Intl.DateTimeFormat('ru-RU', { month: 'long', timeZone: 'UTC' });
const c1MonthRows = document.getElementById('c1-month-rows');
const c1MonthNote = document.getElementById('c1-month-note');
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
const agingLabels = new Map([
  ['0-3', '0–3 дня'],
  ['4-7', '4–7 дней'],
  ['8-14', '8–14 дней'],
  ['15-30', '15–30 дней'],
  ['31+', '31+ дней'],
  ['unknown', 'Дата неизвестна'],
]);
const originLabels = new Map([
  ['created', 'Создание'],
  ['active', 'active'],
  ['sync_failed', 'sync_failed'],
  ['payment_error', 'payment_error'],
  ['disabled', 'disabled'],
  ['trial', 'trial'],
  ['missing_journal', 'Неизвестен'],
  ['unknown', 'Неизвестен'],
]);
const tariffLabels = new Map([
  [1, '~300 ₽'],
  [2, '~599 ₽'],
  ['1', '~300 ₽'],
  ['2', '~599 ₽'],
]);
const numericSalonSorts = new Set(['daysInStatus', 'tariff']);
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
let flowPeriod = 'day';
let selectedFlow;
let salonSnapshot;
let salonSortColumn = 'daysInStatus';
let salonSortAscending = false;
let salonPage = 1;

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
  return `${label}${partial} · Вышли из trial ${integer.format(flow.exited)} · Вошли в trial ${integer.format(flow.entered)} · Дельта ${formatChange(flow.entered - flow.exited)}`;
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

function originLabel(origin) {
  return originLabels.get(origin) ?? origin;
}

function agingLabel(bucket) {
  return agingLabels.get(bucket) ?? bucket;
}

function tariffLabel(tariff) {
  if (tariff === null || tariff === undefined || tariff === '') return '—';
  return tariffLabels.get(tariff) ?? String(tariff);
}

function salonName(salon) {
  return salon.name || salon.organizationId;
}

function crmLabel(salon) {
  if (!salon.crmId) return salon.crm ?? '—';
  return `${salon.crm} · ${salon.crmId}`;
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

function formatC1Rate(activated, cohort) {
  if (!cohort) return '—';
  return `${percent.format(100 * activated / cohort)}%`;
}

function formatC1Count(activated, cohort) {
  if (!cohort) return 'нет зрелых';
  return `${integer.format(activated)} / ${integer.format(cohort)}`;
}

function c1Rate(row) {
  if (!row?.cohort) return null;
  return row.activated / row.cohort;
}

function isFullyMatureMonth(row) {
  return row.cohort > 0 && row.cohort === row.connected;
}

function medianRate(rates) {
  if (!rates.length) return null;
  const sorted = [...rates].sort((left, right) => left - right);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function formatPpChange(change) {
  if (change === null || Number.isNaN(change)) return '—';
  const rounded = Math.round(change * 10) / 10;
  return `${signed.format(rounded).replace('-', '−')} п.п.`;
}

function setDeltaClass(element, change) {
  element.classList.toggle('increase', change > 0);
  element.classList.toggle('decrease', change < 0);
}

function renderC1Horizon(key, horizon) {
  const cohort = horizon?.cohort ?? 0;
  const activated = horizon?.activated ?? 0;
  document.getElementById(`c1-${key}`).textContent = formatC1Rate(activated, cohort);
  document.getElementById(`c1-${key}-count`).textContent = formatC1Count(activated, cohort);
}

function c1MonthLabel(month, firstShown) {
  const label = monthNames.format(new Date(`${month}-01T00:00:00Z`));
  const year = firstShown || month.endsWith('-01') ? ` ${month.slice(0, 4)}` : '';
  return label[0].toUpperCase() + label.slice(1) + year;
}

function renderC1Baseline(d30, months) {
  const baselineEl = document.getElementById('c1-d30-vs-baseline');
  const windowEl = document.getElementById('c1-window');
  const mature = months.filter(isFullyMatureMonth);
  const baselineRates = mature.slice(-6).map(c1Rate).filter(rate => rate !== null);
  const roles =
    'D30 — основная доля за месяц. D14 и D7 — ранние срезы скорости старта, без оценки «хорошо/плохо».';

  if (baselineRates.length < 3) {
    baselineEl.textContent = '';
    baselineEl.classList.remove('increase', 'decrease');
    windowEl.textContent = `${roles} Мало зрелых месяцев для сравнения.`;
    return null;
  }

  const baseline = medianRate(baselineRates);
  const baselinePct = percent.format(100 * baseline);
  const d30Rate = c1Rate({ activated: d30?.activated ?? 0, cohort: d30?.cohort ?? 0 });
  if (d30Rate === null) {
    baselineEl.textContent = `медиана 6 мес.: ${baselinePct}%`;
    baselineEl.classList.remove('increase', 'decrease');
  } else {
    const deltaPp = 100 * (d30Rate - baseline);
    baselineEl.textContent = `к медиане 6 мес. (${baselinePct}%): ${formatPpChange(deltaPp)}`;
    setDeltaClass(baselineEl, deltaPp);
  }
  windowEl.textContent = `${roles} Медиана 6 зрелых мес.: ${baselinePct}%.`;
  return baseline;
}

function renderC1(trial) {
  const c1 = trial.c1 ?? {};
  const months = trial.c1Months ?? [];
  renderC1Horizon('d30', c1.d30);
  renderC1Horizon('d14', c1.d14);
  renderC1Horizon('d7', c1.d7);
  renderC1Baseline(c1.d30, months);

  let firstShown = true;
  let hasPending = false;
  let previousMatureRate = null;
  const rows = months.map(row => {
    const pending = row.cohort < row.connected;
    const immature = row.cohort === 0;
    const fullyMature = isFullyMatureMonth(row);
    if (pending && row.cohort > 0) hasPending = true;
    const item = document.createElement('tr');
    if (pending) item.classList.add('pending');
    if (immature) item.classList.add('immature');
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = c1MonthLabel(row.month, firstShown);
    firstShown = false;
    const connected = document.createElement('td');
    connected.textContent = integer.format(row.connected);
    const cohort = document.createElement('td');
    cohort.textContent = integer.format(row.cohort);
    const activated = document.createElement('td');
    activated.textContent = integer.format(row.activated);
    const rate = document.createElement('td');
    const delta = document.createElement('td');
    delta.className = 'c1-delta';
    if (immature) {
      rate.textContent = 'ещё рано';
      rate.setAttribute('aria-label', 'Месяц ещё не созрел для C1 D30');
      delta.textContent = '—';
    } else if (row.cohort) {
      const text = formatC1Rate(row.activated, row.cohort);
      if (pending) {
        const annotation = document.createElement('span');
        const marker = document.createElement('sup');
        marker.textContent = '*';
        annotation.append(text, marker);
        rate.append(annotation);
        delta.textContent = '—';
      } else {
        rate.textContent = text;
        if (previousMatureRate === null) {
          delta.textContent = '—';
        } else {
          const deltaPp = 100 * (c1Rate(row) - previousMatureRate);
          delta.textContent = formatPpChange(deltaPp);
          setDeltaClass(delta, deltaPp);
        }
      }
    } else {
      rate.textContent = 'ещё рано';
      delta.textContent = '—';
    }
    if (fullyMature) previousMatureRate = c1Rate(row);
    item.append(name, connected, cohort, activated, rate, delta);
    return item;
  });
  c1MonthRows.replaceChildren(...rows);
  c1MonthNote.hidden = !hasPending;
  document.getElementById('c1-month-table').hidden = months.length === 0;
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

function renderMix(trial, total) {
  document.getElementById('mix-grid').hidden = total === 0;
  document.getElementById('mix-empty').hidden = total > 0;
  renderShareTable(agingRows, trial.aging ?? [], row => agingLabel(row.bucket), total);
  renderShareTable(crmRows, trial.crm ?? [], row => row.crm, total);
  renderShareTable(originRows, trial.origins ?? [], row => originLabel(row.origin), total);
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
    createdAt: salon => salon.createdAt ?? '',
    address: salon => salon.address ?? '',
  }[salonSortColumn];
  const direction = salonSortAscending ? 1 : -1;
  return salons.map(salon => ({ salon, key: value(salon) })).sort((left, right) => {
    if (left.key === right.key) {
      if (salonSortColumn === 'daysInStatus' || salonSortColumn === 'tariff') {
        return salonCollator.compare(left.salon.crm ?? '', right.salon.crm ?? '')
          || salonCollator.compare(salonName(left.salon), salonName(right.salon));
      }
      return 0;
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
    const created = document.createElement('td');
    created.textContent = salon.createdAt ?? '—';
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
    row.append(name, crm, tariff, days, created, contact, phone, address, organizationId);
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
  salonSortAscending = column === salonSortColumn ? !salonSortAscending : column !== 'daysInStatus';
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
    'Салон', 'Город', 'CRM', 'CRM id', 'Тариф', 'Дней в статусе', 'Создан',
    'Контактное лицо', 'Телефон', 'Источник телефона', 'Адрес', 'organization_id',
  ];
  const lines = [headers.map(header => csvCell(header)).join(';')];
  for (const salon of sortedSalons(salons)) {
    lines.push([
      csvCell(salonName(salon)), csvCell(salon.city), csvCell(salon.crm), csvCell(salon.crmId, true),
      csvCell(tariffLabel(salon.tariff)), csvCell(salon.daysInStatus), csvCell(salon.createdAt),
      csvCell(salon.contactName), csvCell(formatSalonPhone(salon.phone).label, true),
      csvCell(phoneSources.get(salon.phoneSource)), csvCell(salon.address), csvCell(salon.organizationId),
    ].join(';'));
  }
  const file = new Blob(['\uFEFF', lines.join('\r\n'), '\r\n'], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = `trial-${exportDate.format(date)}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function displayReport(data) {
  const { snapshot, summary, trial } = data;
  const date = new Date(snapshot);
  const time = document.getElementById('snapshot');
  time.dateTime = date.toISOString();
  time.textContent = formatDataAsOf(date);
  const total = summary.trial;
  document.getElementById('current-count').textContent = integer.format(total);
  document.getElementById('aged-count').textContent = integer.format(trial.aged8Plus ?? 0);
  document.getElementById('aged31-count').textContent = integer.format(trial.aged31Plus ?? 0);
  document.getElementById('median-days').textContent = formatMedianDays(trial.medianDays);
  report.hidden = false;
  renderC1(trial);
  statusData = trial;
  renderStatus();
  journalDays = trial.journalDays ?? [];
  renderFlows();
  renderMix(trial, total);
  salonSnapshot = { salons: trial.salons, date };
  renderSalons();
}

async function refreshReport(useCache = false) {
  refresh.disabled = true;
  refreshStatus.removeAttribute('data-error');
  refreshStatus.textContent = useCache ? 'Загружаю срез…' : 'Запрашиваю данные…';
  try {
    const { data, updated } = await DashboardRuntime.loadSnapshot('trial', { preferCache: useCache });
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
chart.addEventListener('scroll', hideTooltip);
refreshReport(true);
