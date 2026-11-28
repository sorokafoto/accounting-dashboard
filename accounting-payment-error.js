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
const reasonRows = document.getElementById('reason-rows');
const outcomeRows = document.getElementById('outcome-rows');
const outcomeSortButtons = Array.from(document.querySelectorAll('[data-outcome-sort]'));
const salonRows = document.getElementById('salon-rows');
const downloadSalons = document.getElementById('download-salons');
const salonSortButtons = Array.from(document.querySelectorAll('[data-salon-sort]'));
const salonPrev = document.getElementById('salon-prev');
const salonNext = document.getElementById('salon-next');
const salonReasonFilterGroup = document.getElementById('salon-reason-filter');
const salonEntryFilterGroup = document.getElementById('salon-entry-filter');
const entryHistoryHint = document.getElementById('entry-history-hint');
const resetSalonFilters = document.getElementById('reset-salon-filters');
const salonsPerPage = 25;
const entryGroupOrder = ['one', 'two', 'three_plus', 'before_window', 'incomplete'];
const entryGroupLabels = new Map([
  ['one', '1 раз'],
  ['two', '2 раза'],
  ['three_plus', '3+ раза'],
  ['before_window', '30+ дней'],
  ['incomplete', 'История неполная'],
]);
const historyQualityLabels = new Map([
  ['complete', 'полная'],
  ['incomplete', 'неполная'],
  ['unavailable', 'недоступна в срезе'],
]);
const flowGrid = document.getElementById('flow-grid');
const flowScroll = document.getElementById('flows-scroll');
const transitionMix = document.getElementById('transition-mix');
const transitionEmpty = document.getElementById('transition-empty');
const enteredFromRows = document.getElementById('entered-from-rows');
const exitedToRows = document.getElementById('exited-to-rows');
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
let outcomeSnapshot = [];
let outcomeSortColumn = 'episodes';
let outcomeSortAscending = false;
let salonPage = 1;
let salonReasonFilter = null;
let salonEntryFilter = null;
let entryHistoryAvailable = false;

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
  return `${label}${partial} · Вышли из payment_error ${integer.format(flow.exited)} · Вошли в payment_error ${integer.format(flow.entered)} · Дельта ${formatChange(flow.entered - flow.exited)} · переходы`;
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

function formatDuration(seconds) {
  if (seconds === null || seconds === undefined) return '—';
  if (seconds < 3600) return `${decimal.format(seconds / 60)} мин`;
  if (seconds < 86400) return `${decimal.format(seconds / 3600)} ч`;
  return `${decimal.format(seconds / 86400)} дн`;
}

function chainStatusLabel(status) {
  return originLabel(status);
}

function outcomeChainKey(outcome) {
  return `${chainStatusLabel(outcome.prevStatus ?? 'unknown')} → ${chainStatusLabel(outcome.nextStatus ?? 'unknown')}`;
}

function sortedOutcomes(outcomes) {
  const total = outcomes.reduce((sum, outcome) => sum + Number(outcome.episodes || 0), 0);
  const direction = outcomeSortAscending ? 1 : -1;
  return outcomes.map(outcome => {
    const episodes = Number(outcome.episodes || 0);
    return {
      outcome,
      episodes,
      share: total ? episodes / total : 0,
      duration: outcome.medianSeconds == null ? null : Number(outcome.medianSeconds),
      chain: outcomeChainKey(outcome),
    };
  }).sort((left, right) => {
    let cmp = 0;
    if (outcomeSortColumn === 'chain') cmp = salonCollator.compare(left.chain, right.chain);
    else if (outcomeSortColumn === 'episodes' || outcomeSortColumn === 'share') {
      cmp = left.episodes - right.episodes;
    } else if (outcomeSortColumn === 'duration') {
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

function updateOutcomeSortIndicators() {
  DashboardRuntime.setTableSort(
    outcomeSortButtons,
    outcomeSortButtons.find(button => button.dataset.outcomeSort === outcomeSortColumn),
    outcomeSortAscending,
  );
}

function renderOutcomes(outcomes = outcomeSnapshot) {
  outcomeSnapshot = outcomes ?? [];
  const empty = !outcomeSnapshot.length;
  document.getElementById('outcome-table').hidden = empty;
  document.getElementById('outcomes-empty').hidden = !empty;
  updateOutcomeSortIndicators();
  if (empty) {
    outcomeRows.replaceChildren();
    return;
  }
  const rows = sortedOutcomes(outcomeSnapshot).map(({ outcome, episodes, share }) => {
    const row = document.createElement('tr');
    const chain = document.createElement('th');
    chain.scope = 'row';
    chain.className = 'text-start';
    const chainLayout = document.createElement('span');
    chainLayout.className = 'outcome-chain';
    const from = document.createElement('span');
    from.className = 'outcome-chain-from';
    from.textContent = chainStatusLabel(outcome.prevStatus ?? 'unknown');
    const mid = document.createElement('span');
    mid.className = 'outcome-chain-mid';
    mid.textContent = '→ payment_error →';
    const to = document.createElement('span');
    to.className = 'outcome-chain-to';
    to.textContent = chainStatusLabel(outcome.nextStatus ?? 'unknown');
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
  outcomeRows.replaceChildren(...rows);
}

function handleOutcomeSort(event) {
  const column = event.currentTarget.dataset.outcomeSort;
  outcomeSortAscending = column === outcomeSortColumn
    ? !outcomeSortAscending
    : column === 'chain';
  outcomeSortColumn = column;
  renderOutcomes();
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

function hasEntryHistoryFields(salon) {
  return salon
    && Object.prototype.hasOwnProperty.call(salon, 'entryGroup')
    && Object.prototype.hasOwnProperty.call(salon, 'entries30d');
}

function reasonFilteredSalons() {
  const salons = salonSnapshot?.salons ?? [];
  if (!salonReasonFilter) return salons;
  return salons.filter(salon => salon.reason === salonReasonFilter);
}

function filteredSalons() {
  const salons = reasonFilteredSalons();
  if (!salonEntryFilter || !entryHistoryAvailable) return salons;
  return salons.filter(salon => salon.entryGroup === salonEntryFilter);
}

function entryGroupCounts(salons) {
  const counts = Object.fromEntries(entryGroupOrder.map(group => [group, 0]));
  for (const salon of salons) {
    if (counts[salon.entryGroup] !== undefined) counts[salon.entryGroup] += 1;
  }
  return counts;
}

function entries30d(salon) {
  if (!hasEntryHistoryFields(salon) || salon.entries30d == null || salon.entries30d === '') return null;
  const count = Number(salon.entries30d);
  return Number.isFinite(count) && !(salon.entryGroup === 'incomplete' && count === 0) ? count : null;
}

function historyQualityLabel(salon) {
  if (!hasEntryHistoryFields(salon)) return historyQualityLabels.get('unavailable');
  return historyQualityLabels.get(salon.historyQuality) ?? historyQualityLabels.get('unavailable');
}

function sortedSalons(salons) {
  const value = {
    name: salonName,
    reason: salon => reasonLabel(salon.reason),
    tariff: salon => salon.tariff,
    daysInStatus: salon => salon.daysInStatus,
    entries30d,
    debt: salon => salon.debt,
    address: salon => salon.address ?? '',
  }[salonSortColumn];
  const direction = salonSortAscending ? 1 : -1;
  return salons.map(salon => ({ salon, key: value(salon) })).sort((left, right) => {
    if (left.key === right.key) return 0;
    if (left.key === null || left.key === '') return 1;
    if (right.key === null || right.key === '') return -1;
    const difference = salonSortColumn === 'daysInStatus' || salonSortColumn === 'debt'
      || salonSortColumn === 'tariff' || salonSortColumn === 'entries30d'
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
  renderSalonEntryFilter();
  renderSalons();
}

function syncSalonEntryFilterButtons() {
  for (const button of salonEntryFilterGroup.querySelectorAll('[data-entry-group]')) {
    const group = button.dataset.entryGroup || null;
    button.setAttribute('aria-pressed', String(group === salonEntryFilter || (!group && !salonEntryFilter)));
  }
}

function handleSalonEntryFilter(event) {
  const button = event.target.closest('[data-entry-group]');
  if (!button || !salonEntryFilterGroup.contains(button)) return;
  const group = button.dataset.entryGroup || null;
  salonEntryFilter = group;
  salonPage = 1;
  syncSalonEntryFilterButtons();
  renderSalons();
}

function renderSalonEntryFilter() {
  const hasSalons = (salonSnapshot?.salons?.length ?? 0) > 0;
  if (!hasSalons || !entryHistoryAvailable) {
    document.getElementById('salon-entry-field').hidden = true;
    salonEntryFilterGroup.replaceChildren();
    salonEntryFilter = null;
    entryHistoryHint.hidden = !hasSalons || entryHistoryAvailable;
    entryHistoryHint.textContent = hasSalons && !entryHistoryAvailable
      ? 'В этом срезе нет данных о том, сколько раз за 30 дней. Обновите данные из БД.'
      : '';
    return;
  }
  entryHistoryHint.hidden = true;
  entryHistoryHint.textContent = '';
  const counts = entryGroupCounts(reasonFilteredSalons());
  const fragment = document.createDocumentFragment();
  const all = document.createElement('button');
  all.className = 'flow-toggle';
  all.type = 'button';
  all.dataset.entryGroup = '';
  all.textContent = `Все · ${integer.format(reasonFilteredSalons().length)}`;
  fragment.append(all);
  for (const group of entryGroupOrder) {
    const button = document.createElement('button');
    button.className = 'flow-toggle';
    button.type = 'button';
    button.dataset.entryGroup = group;
    const label = group === 'one' ? '1 раз за 30 дней' : entryGroupLabels.get(group);
    button.textContent = `${label} · ${integer.format(counts[group])}`;
    button.title = group === 'one'
      ? 'Салоны, которые за 30 суток один раз попали в payment_error'
      : entryGroupLabels.get(group);
    fragment.append(button);
  }
  salonEntryFilterGroup.replaceChildren(fragment);
  document.getElementById('salon-entry-field').hidden = false;
  syncSalonEntryFilterButtons();
}

function renderSalonReasonFilter(reasons) {
  const hasSalons = (salonSnapshot?.salons?.length ?? 0) > 0;
  document.getElementById('salon-reason-field').hidden = !hasSalons && !salonReasonFilter;
  if (!hasSalons) {
    salonReasonFilterGroup.replaceChildren();
    if (!salonReasonFilter) return;
  }
  const fragment = document.createDocumentFragment();
  const all = document.createElement('button');
  all.className = 'flow-toggle';
  all.type = 'button';
  all.dataset.reason = '';
  all.textContent = 'Все причины';
  fragment.append(all);
  const options = new Set((reasons ?? []).map(({ reason }) => reason));
  if (salonReasonFilter) options.add(salonReasonFilter);
  for (const reason of options) {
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
  const filtered = Boolean(salonReasonFilter || salonEntryFilter);
  resetSalonFilters.disabled = !filtered;
  document.getElementById('salon-reset-field').hidden = !filtered && !salonSnapshot?.salons?.length;
  const { page, start, end } = DashboardRuntime.renderSalonPage(salons.length, salonPage, salonsPerPage, { filtered });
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
    const reason = document.createElement('td');
    reason.textContent = reasonLabel(salon.reason);
    const tariff = document.createElement('td');
    tariff.textContent = tariffLabel(salon.tariff);
    const days = document.createElement('td');
    days.className = 'num-cell';
    days.textContent = DashboardRuntime.formatCount(salon.daysInStatus);
    const entries = document.createElement('td');
    entries.className = 'num-cell';
    entries.textContent = DashboardRuntime.formatCount(entries30d(salon));
    if (hasEntryHistoryFields(salon) && salon.entryGroup && salon.entryGroup !== 'one' && salon.entryGroup !== 'two' && salon.entryGroup !== 'three_plus') {
      appendSalonDetail(entries, entryGroupLabels.get(salon.entryGroup));
    }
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
    row.append(name, reason, tariff, days, entries, debt, contact, phone, address, organizationId);
    rows.append(row);
  }
  salonRows.replaceChildren(rows);
}

function handleSalonSort(event) {
  const column = event.currentTarget.dataset.salonSort;
  salonSortAscending = column === salonSortColumn
    ? !salonSortAscending
    : column !== 'daysInStatus' && column !== 'debt' && column !== 'tariff'
      && column !== 'entries30d';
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
  const salons = filteredSalons();
  const headers = [
    'Салон', 'Город', 'Причина ошибки', 'Тариф', 'Дней в статусе', 'Раз за 30 дней',
    'Группа', 'Качество истории', 'Долг, ₽', 'Контактное лицо', 'Телефон',
    'Источник телефона', 'Адрес', 'organization_id',
  ];
  const lines = [headers.map(header => csvCell(header)).join(';')];
  for (const salon of sortedSalons(salons)) {
    lines.push([
      csvCell(salonName(salon)), csvCell(salon.city), csvCell(reasonLabel(salon.reason)),
      csvCell(tariffLabel(salon.tariff)), csvCell(salon.daysInStatus),
      csvCell(entries30d(salon)),
      csvCell(hasEntryHistoryFields(salon) ? entryGroupLabels.get(salon.entryGroup) : ''),
      csvCell(historyQualityLabel(salon)), csvCell(salon.debt),
      csvCell(salon.contactName), csvCell(formatSalonPhone(salon.phone).label, true),
      csvCell(phoneSources.get(salon.phoneSource)), csvCell(salon.address), csvCell(salon.organizationId),
    ].join(';'));
  }
  DashboardRuntime.downloadCsv(lines, `payment-error-${exportDate.format(date)}.csv`);
}

function displayReport(data) {
  const { snapshot, summary, paymentError } = data;
  const date = new Date(snapshot);
  const time = document.getElementById('snapshot');
  time.dateTime = date.toISOString();
  time.textContent = DashboardRuntime.formatDataAsOf(date);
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
  renderOutcomes(paymentError.outcomes);
  renderReasons(paymentError.reasons, total);
  const salons = paymentError.salons ?? [];
  entryHistoryAvailable = salons.length === 0 || salons.every(hasEntryHistoryFields);
  if (!entryHistoryAvailable) salonEntryFilter = null;
  salonSnapshot = { salons, date };
  renderSalonReasonFilter(paymentError.reasons);
  renderSalonEntryFilter();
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
    DashboardRuntime.showSnapshotError(refreshStatus, !report.hidden);
  } finally {
    refresh.disabled = false;
  }
}

refresh.addEventListener('click', () => refreshReport());
downloadSalons.addEventListener('click', handleSalonsDownload);
salonReasonFilterGroup.addEventListener('click', handleSalonReasonFilter);
salonEntryFilterGroup.addEventListener('click', handleSalonEntryFilter);
resetSalonFilters.addEventListener('click', () => {
  salonReasonFilter = null;
  salonEntryFilter = null;
  salonPage = 1;
  syncSalonReasonFilterButtons();
  renderSalonEntryFilter();
  renderSalons();
  salonReasonFilterGroup.querySelector('button')?.focus();
});
salonPrev.addEventListener('click', () => {
  salonPage--;
  renderSalons();
});
salonNext.addEventListener('click', () => {
  salonPage++;
  renderSalons();
});
for (const button of salonSortButtons) button.addEventListener('click', handleSalonSort);
for (const button of outcomeSortButtons) button.addEventListener('click', handleOutcomeSort);
new ResizeObserver(drawChart).observe(chartFrame);
chart.addEventListener('scroll', hideTooltip);
refreshReport(true);
