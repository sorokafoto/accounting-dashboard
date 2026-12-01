'use strict';

const {
  WINBACK_LABELS,
  statusLabel,
  flowBuckets,
  sortBreakdownRows,
  fillBreakdownRows,
  winbackBuckets,
  filterDaysByRange,
  sumWinbacks,
  defaultFourCompletedWeeksMsk,
  axisCeiling,
  traceSegments,
  connectPeriodSwitch,
} = AccountingStatusCharts;

const refresh = document.getElementById('refresh');
const refreshStatus = document.getElementById('refresh-status');
const report = document.getElementById('report');
const reportContent = document.getElementById('report-content');
const openQueue = document.getElementById('open-queue');
const periodError = document.getElementById('period-error');
const reset = document.getElementById('reset-filters');
const integer = new Intl.NumberFormat('ru-RU');
const signed = new Intl.NumberFormat('ru-RU', { signDisplay: 'exceptZero' });
const weekDay = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
const monthTick = new Intl.DateTimeFormat('ru-RU', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const monthTitle = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayFmt = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Moscow',
});

const filters = {
  from: document.getElementById('filter-from'),
  to: document.getElementById('filter-to'),
  prev: document.getElementById('filter-prev'),
  aging: document.getElementById('filter-aging'),
  activated: document.getElementById('filter-activated'),
  tariff: document.getElementById('filter-tariff'),
  crm: document.getElementById('filter-crm'),
  reason: document.getElementById('filter-reason'),
  textTheme: document.getElementById('filter-text-theme'),
  amo: document.getElementById('filter-amo'),
  band: document.getElementById('filter-band'),
};
const cohortSelects = Object.values(filters).filter(field => field.tagName === 'SELECT');

const flowGrid = document.getElementById('flow-grid');
const flowScroll = document.getElementById('flows-scroll');
const transitionMix = document.getElementById('transition-mix');
const transitionEmpty = document.getElementById('transition-empty');
const enteredFromRows = document.getElementById('entered-from-rows');
const exitedToRows = document.getElementById('exited-to-rows');
const flowSortButtons = Array.from(document.querySelectorAll('[data-flow-sort]'));
const flowSortState = {
  entered: { column: 'count', ascending: false },
  exited: { column: 'count', ascending: false },
};
const prevSortButtons = Array.from(document.querySelectorAll('[data-prev-sort]'));
let prevSortColumn = 'salons';
let prevSortAscending = false;
let prevStatusSnapshot = null;
const showrateSortButtons = Array.from(document.querySelectorAll('[data-showrate-sort]'));
let showrateSortColumn = 'label';
let showrateSortAscending = true;
let showrateSnapshot = null;
const winbackChart = document.getElementById('winback-chart');
const winbackFrame = document.getElementById('winback-frame');
const winbackCanvas = document.getElementById('winback-canvas');
const winbackList = document.getElementById('winback-weeks');
const winbackTooltip = document.getElementById('winback-tooltip');
const winbackDetail = document.getElementById('winback-detail');

let payload = null;
let disabledSnapshot = null;
let defaultPeriod;
let flowPeriod = 'week';
let selectedFlow;
let journalDays = [];
let winbackPeriod = 'week';
let selectedWinback;
let hoveredWinback;
let winbackDays = [];
let winbackPoints = [];

function formatChange(change) {
  return change === null ? '—' : signed.format(change).replace('-', '−');
}

function formatShare(rate) {
  return DashboardRuntime.formatShare(rate, 1);
}

function agingBucket(days) {
  if (days == null) return 'unknown';
  if (days < 30) return '<30';
  if (days < 90) return '30-90';
  if (days < 180) return '90-180';
  return '180+';
}

function uniqueSorted(values) {
  return [...new Set(values.filter(v => v != null && v !== ''))].sort((a, b) => (
    String(a).localeCompare(String(b), 'ru', { numeric: true })
  ));
}

function fillSelect(select, values, labels = null) {
  const current = select.value;
  const options = [new Option('Все', '')];
  for (const value of values) {
    const label = labels?.get?.(value) ?? statusLabel(value);
    options.push(new Option(label, String(value)));
  }
  if (current && !options.some(option => option.value === current)) {
    options.push(new Option(select.selectedOptions[0].textContent, current));
  }
  select.replaceChildren(...options);
  select.value = current;
}

function parseTs(value) {
  if (!value) return NaN;
  if (typeof value === 'number') return value;
  let text = String(value).trim().replace(' ', 'T');
  text = text.replace(/(\.\d{3})\d+/, '$1');
  if (!/[zZ]$|[+-]\d{2}:?\d{2}$/.test(text)) text += 'Z';
  return Date.parse(text);
}

function isReturnEligible(transitionAt, cutoff, days) {
  if (!transitionAt || !cutoff) return false;
  const t = parseTs(transitionAt);
  const c = parseTs(cutoff);
  if (Number.isNaN(t) || Number.isNaN(c)) return false;
  return c >= t + days * 86400000;
}

function returnedWithin(transitionAt, returnedAt, days) {
  if (!transitionAt || !returnedAt) return false;
  const t = parseTs(transitionAt);
  const r = parseTs(returnedAt);
  if (Number.isNaN(t) || Number.isNaN(r)) return false;
  return r > t && r <= t + days * 86400000;
}

function returnFraction(episodes, cutoff, days) {
  const eligible = episodes.filter(ep => isReturnEligible(ep.transitionAt, cutoff, days));
  const returned = eligible.filter(ep => returnedWithin(ep.transitionAt, ep.returnedAt, days));
  return { numerator: returned.length, denominator: eligible.length };
}

function filterEpisodes(episodes) {
  return episodes.filter(ep => {
    if (filters.prev.value && ep.prevStatus !== filters.prev.value) return false;
    if (filters.aging.value && agingBucket(ep.daysSince) !== filters.aging.value) return false;
    if (filters.activated.value === 'yes' && !ep.hadActivation) return false;
    if (filters.activated.value === 'no' && ep.hadActivation) return false;
    if (filters.tariff.value !== '' && String(ep.tariff ?? '') !== filters.tariff.value) return false;
    if (filters.crm.value && ep.crm !== filters.crm.value) return false;
    if (filters.reason.value && ep.reason !== filters.reason.value) return false;
    if (filters.textTheme.value && !(ep.textThemes ?? []).includes(filters.textTheme.value)) return false;
    if (filters.amo.value && ep.amoMatch !== filters.amo.value) return false;
    if (filters.band.value && ep.showRateBand !== filters.band.value) return false;
    return true;
  });
}

function setQueueAction(button, episodes, labels) {
  const ids = AccountingQueueSelection.uniqueOrgIds(episodes.map(ep => ep.organizationId));
  button.disabled = !ids.length;
  button.onclick = ids.length ? () => {
    try {
      location.href = AccountingQueueSelection.buildDisabledQueueHref(ids, {
        selectionFrom: 'disabled-insights',
        selectionLabel: labels.join(' · '),
      });
    } catch {
      refreshStatus.setAttribute('data-error', '');
      refreshStatus.textContent = 'Не удалось открыть выборку в этой вкладке.';
    }
  } : null;
}

function syncFilterOptions(episodes) {
  fillSelect(filters.prev, uniqueSorted(episodes.map(ep => ep.prevStatus)));
  fillSelect(filters.reason, uniqueSorted(episodes.map(ep => ep.reason)));
  fillSelect(filters.crm, uniqueSorted(episodes.map(ep => ep.crm)));
  fillSelect(filters.tariff, uniqueSorted(episodes.map(ep => ep.tariff)).filter(v => v != null));
  const themeIds = uniqueSorted(episodes.flatMap(ep => ep.textThemes ?? []));
  const themeLabels = new Map(themeIds.map(id => [id, payload?.themeLabels?.[id] ?? id]));
  fillSelect(filters.textTheme, themeIds, themeLabels);
}

function applyDefaultPeriod() {
  if (defaultPeriod) return;
  const cov = payload.coverage ?? {};
  const journalMin = cov.journalMin ? String(cov.journalMin).slice(0, 10) : null;
  const journalMax = cov.journalMax ? String(cov.journalMax).slice(0, 10) : null;
  defaultPeriod = defaultFourCompletedWeeksMsk(payload.cutoff || payload.snapshot, journalMin, journalMax);
  filters.from.value = defaultPeriod.from;
  filters.to.value = defaultPeriod.to;
}

function renderCoverage() {
  const cov = payload.coverage ?? {};
  const overall = payload.overall ?? {};
  const list = document.getElementById('coverage-list');
  list.replaceChildren(
    ...[
      `История статусов: ${cov.journalMin ?? '—'} — ${cov.journalMax ?? '—'}; записей ${integer.format(cov.journalRows ?? 0)}; разрывов цепочек ${integer.format(cov.chainGaps ?? 0)}.`,
      `Эпизодов disabled: ${integer.format(cov.disabledEpisodes ?? overall.events ?? 0)}; уникальных салонов: ${integer.format(cov.uniqueSalons ?? overall.salons ?? 0)}.`,
      `С amo_deal_id: ${integer.format(cov.withAmoDealId ?? 0)}; подтверждённая связка: ${cov.confirmedAmoEpisodes ?? 0} из ${cov.disabledEpisodes ?? 0}.`,
    ].map(text => {
      const li = document.createElement('li');
      li.textContent = text;
      return li;
    }),
  );
  const gaps = document.getElementById('gap-list');
  gaps.replaceChildren(...(payload.dataGaps ?? []).map(text => {
    const li = document.createElement('li');
    li.textContent = text;
    return li;
  }));
}

function formatPeriod(from, to) {
  const date = day => new Date(`${day}T12:00:00Z`);
  if (from && to) return dayFmt.formatRange(date(from), date(to));
  if (from) return `с ${dayFmt.format(date(from))}`;
  if (to) return `по ${dayFmt.format(date(to))}`;
  return 'Вся история';
}

function renderKpis(episodes, cohortLabels) {
  const salonIds = new Set(episodes.map(ep => ep.organizationId));
  const activeEps = episodes.filter(ep => ep.prevStatus === 'active');
  const activeSalons = new Set(activeEps.map(ep => ep.organizationId));
  document.getElementById('kpi-disabled-count').textContent = integer.format(salonIds.size);
  document.getElementById('kpi-active-count').textContent = integer.format(activeSalons.size);
  const allNote = document.getElementById('kpi-disabled-note');
  const activeNote = document.getElementById('kpi-active-note');
  allNote.hidden = episodes.length === salonIds.size;
  activeNote.hidden = activeEps.length === activeSalons.size;
  allNote.textContent = `Отключений: ${integer.format(episodes.length)}`;
  activeNote.textContent = `Отключений: ${integer.format(activeEps.length)}`;

  const calendarDays = filterDaysByRange(disabledSnapshot?.winbackDays ?? [], filters.from.value, filters.to.value);
  const winbacks = calendarDays.length ? sumWinbacks(calendarDays) : null;
  document.getElementById('kpi-winback-count').textContent = DashboardRuntime.formatCount(winbacks);
  document.getElementById('kpi-winback-note').textContent = calendarDays.length
    ? 'По дате возврата'
    : 'Нет данных за период';

  setQueueAction(openQueue, episodes, cohortLabels);
}

function renderReturnSpeed(episodes) {
  const list = document.getElementById('return-speed');
  const cutoff = payload?.cutoff;
  document.getElementById('cohort-return').hidden = !episodes.length;
  if (!episodes.length) return;

  list.replaceChildren(...[7, 30].map(days => {
    const { numerator, denominator } = returnFraction(episodes, cutoff, days);
    const item = document.createElement('div');
    const label = document.createElement('dt');
    const value = document.createElement('dd');
    label.textContent = `За ${days} дней`;
    value.textContent = denominator
      ? `${DashboardRuntime.formatShare(numerator, denominator)} · ${integer.format(numerator)} из ${integer.format(denominator)}`
      : '— · недостаточно данных';
    item.append(label, value);
    return item;
  }));
}

function describeFlow(flow) {
  const label = formatPeriod(flow.days[0], flow.days.at(-1));
  const partial = flow.partial ? ' (неполный период)' : '';
  return `${label}${partial} · Вошли ${integer.format(flow.entered)} · Вышли ${integer.format(flow.exited)} · Сальдо ${formatChange(flow.entered - flow.exited)}`;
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

function episodesForFlowDays(days, prevStatus = null) {
  const daySet = new Set(days);
  return (payload?.episodes ?? []).filter(ep => {
    if (!daySet.has(ep.transitionDay)) return false;
    if (prevStatus && ep.prevStatus !== prevStatus) return false;
    return true;
  });
}

function flowStatusLabel(row, flow) {
  const label = statusLabel(row.status);
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'row-action';
  button.textContent = `${label} →`;
  button.setAttribute('aria-label', `Открыть салоны из ${label}`);
  setQueueAction(button, episodesForFlowDays(flow.days, row.status), [
    `Переходы ${label} → disabled`,
    `Период (МСК): ${formatPeriod(flow.days[0], flow.days.at(-1))}`,
  ]);
  return button.disabled ? label : button;
}

function updateFlowSortIndicators() {
  for (const table of ['entered', 'exited']) {
    const buttons = flowSortButtons.filter(button => button.dataset.flowTable === table);
    const active = buttons.find(button => button.dataset.flowSort === flowSortState[table].column);
    DashboardRuntime.setTableSort(buttons, active, flowSortState[table].ascending);
  }
}

function renderTransitionBreakdown(flow) {
  const enteredFrom = flow?.enteredFrom || [];
  const exitedTo = flow?.exitedTo || [];
  const entered = Number(flow?.entered || 0);
  const exited = Number(flow?.exited || 0);
  const hasData = entered + exited > 0;
  transitionMix.hidden = !hasData;
  transitionEmpty.hidden = hasData;
  const enteredLabel = row => flowStatusLabel(row, flow);
  fillBreakdownRows(
    enteredFromRows,
    sortBreakdownRows(enteredFrom, { ...flowSortState.entered, labelFor: enteredLabel }),
    entered,
    enteredLabel,
  );
  fillBreakdownRows(
    exitedToRows,
    sortBreakdownRows(exitedTo, flowSortState.exited),
    exited,
  );
  updateFlowSortIndicators();
}

function handleFlowSort(event) {
  const table = event.currentTarget.dataset.flowTable;
  const column = event.currentTarget.dataset.flowSort;
  const state = flowSortState[table];
  if (!state) return;
  state.ascending = column === state.column ? !state.ascending : column === 'label';
  state.column = column;
  const ranged = filterDaysByRange(journalDays, filters.from.value, filters.to.value);
  const periods = flowBuckets(ranged, flowPeriod);
  const selected = periods.find(flow => flow.key === selectedFlow) ?? periods.at(-1);
  if (selected) renderTransitionBreakdown(selected);
}

function selectFlow(flow) {
  selectedFlow = flow.key;
  for (const control of flowGrid.children) {
    control.setAttribute('aria-pressed', String(control.dataset.period === selectedFlow));
  }
  const selection = document.getElementById('flow-selection');
  selection.hidden = false;
  selection.textContent = `Разбивка за ${formatPeriod(flow.days[0], flow.days.at(-1))}`;
  renderTransitionBreakdown(flow);
}

function renderFlows() {
  const ranged = filterDaysByRange(journalDays, filters.from.value, filters.to.value);
  const periods = flowBuckets(ranged, flowPeriod);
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
  document.getElementById('flow-legend').hidden = !selected;
  document.getElementById('flow-partial').hidden = !periods.some(period => period.partial);
  const empty = document.getElementById('flows-empty');
  empty.hidden = Boolean(selected);
  empty.textContent = journalDays.length ? 'За выбранный период история переходов недоступна.' : 'История переходов пока недоступна.';
  if (selected) {
    selectFlow(selected);
    const control = controls[periods.indexOf(selected)];
    flowScroll.scrollLeft = control.offsetLeft + (control.offsetWidth - flowScroll.clientWidth) / 2;
  } else {
    transitionMix.hidden = true;
    transitionEmpty.hidden = true;
    document.getElementById('flow-selection').hidden = true;
  }
}

function winbackRange(point) {
  const label = winbackPeriod === 'month'
    ? monthTitle.format(new Date(`${point.key}T00:00:00Z`))
    : formatPeriod(point.from, point.to);
  return point.partial ? `${label} (неполный период)` : label;
}

function describeWinback(point) {
  return `${winbackRange(point)} · Возвраты ${integer.format(point.winbacks)} · Накопительно ${integer.format(point.cumulative)}`;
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
    context.fillText(label + (point.partial ? '*' : ''), x, height - 10);
  });
}

function showWinbackTooltip(control, point) {
  hoveredWinback = point.key;
  document.getElementById('winback-tooltip-period').textContent = winbackRange(point);
  document.getElementById('winback-tooltip-period-count').textContent =
    `${WINBACK_LABELS[winbackPeriod].period} ${integer.format(point.winbacks)} событий`;
  document.getElementById('winback-tooltip-total').textContent =
    `Накопительно с начала периода ${integer.format(point.cumulative)}`;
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

function rebaseWinbackCumulative(days) {
  let cumulative = 0;
  return days.map(day => {
    cumulative += Number(day.winbacks || 0);
    return { ...day, cumulative };
  });
}

function renderWinbacks() {
  const ranged = rebaseWinbackCumulative(
    filterDaysByRange(winbackDays, filters.from.value, filters.to.value),
  );
  const ranges = new Map();
  for (const day of ranged) {
    const key = day[winbackPeriod];
    const range = ranges.get(key) ?? { from: day.day, to: day.day };
    range.to = day.day;
    ranges.set(key, range);
  }
  winbackPoints = winbackBuckets(ranged, winbackPeriod).map(point => {
    const range = ranges.get(point.key);
    let partial = point.partial;
    if (winbackPeriod === 'month') {
      const start = new Date(`${point.key}T00:00:00Z`);
      const daysInMonth = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
      partial ||= point.dayCount < daysInMonth;
    }
    return { ...point, ...range, partial };
  });
  document.getElementById('winback-bar-label').textContent = WINBACK_LABELS[winbackPeriod].bar;
  const hasData = winbackPoints.length > 0;
  const hasEvents = winbackPoints.some(point => point.winbacks > 0);
  winbackChart.hidden = !hasData;
  winbackDetail.hidden = !hasData;
  document.getElementById('winback-legend').hidden = !hasData;
  document.getElementById('winback-partial').hidden = !winbackPoints.some(point => point.partial);
  const empty = document.getElementById('winback-empty');
  empty.hidden = hasData && hasEvents;
  empty.textContent = hasData && !hasEvents
    ? 'За выбранный период возвратов в active нет.'
    : 'Нет данных о возвратах за выбранный период.';

  if (!hasData) {
    winbackPoints = [];
    return;
  }

  const step = winbackPeriod === 'month' ? 62 : 40;
  winbackFrame.style.minWidth = `${winbackPoints.length * step + 104}px`;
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
  if (selected) {
    selectWinback(selected);
    const control = buttons[winbackPoints.indexOf(selected)];
    winbackChart.scrollLeft = control.offsetLeft + winbackList.offsetLeft + (control.offsetWidth - winbackChart.clientWidth) / 2;
  }
}

function renderPrevStatus(episodes, cohortLabels, hasCohortFilters) {
  const empty = document.getElementById('prev-empty');

  if (episodes && cohortLabels) {
    const byPrev = new Map();
    for (const ep of episodes) {
      const key = ep.prevStatus || 'unknown';
      const row = byPrev.get(key) ?? { status: key, salons: new Set(), episodes: [] };
      row.salons.add(ep.organizationId);
      row.episodes.push(ep);
      byPrev.set(key, row);
    }
    prevStatusSnapshot = {
      rows: [...byPrev.values()],
      cohortLabels,
      hasCohortFilters,
    };
  }
  if (!prevStatusSnapshot) return;

  const direction = prevSortAscending ? 1 : -1;
  const rows = [...prevStatusSnapshot.rows].sort((a, b) => {
    let cmp = 0;
    if (prevSortColumn === 'label') {
      cmp = statusLabel(a.status).localeCompare(statusLabel(b.status), 'ru');
    } else if (prevSortColumn === 'salons') cmp = a.salons.size - b.salons.size;
    else if (prevSortColumn === 'episodes') cmp = a.episodes.length - b.episodes.length;
    if (cmp === 0) {
      cmp = b.salons.size - a.salons.size
        || b.episodes.length - a.episodes.length
        || statusLabel(a.status).localeCompare(statusLabel(b.status), 'ru');
      return cmp;
    }
    return cmp * direction;
  });

  empty.hidden = rows.length > 0;
  empty.textContent = prevStatusSnapshot.hasCohortFilters
    ? 'По выбранным фильтрам отключений нет.'
    : 'За выбранный период отключений не было.';
  document.getElementById('prev-wrap').hidden = !rows.length;
  DashboardRuntime.setTableSort(
    prevSortButtons,
    prevSortButtons.find(button => button.dataset.prevSort === prevSortColumn),
    prevSortAscending,
  );
  const tbody = document.getElementById('prev-rows');
  tbody.replaceChildren(...rows.map(row => {
    const tr = document.createElement('tr');
    const name = document.createElement('th');
    name.scope = 'row';
    const label = statusLabel(row.status);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'row-action';
    button.textContent = `${label} →`;
    button.setAttribute('aria-label', `${label}, открыть салоны в очереди`);
    setQueueAction(button, row.episodes, [
      `Переходы ${label} → disabled`,
      ...prevStatusSnapshot.cohortLabels,
    ]);
    name.append(button.disabled ? label : button);
    tr.append(name);
    tr.insertCell().textContent = integer.format(row.salons.size);
    tr.insertCell().textContent = integer.format(row.episodes.length);
    return tr;
  }));
}

function handlePrevSort(event) {
  const column = event.currentTarget.dataset.prevSort;
  prevSortAscending = column === prevSortColumn ? !prevSortAscending : column === 'label';
  prevSortColumn = column;
  renderPrevStatus();
}

function pairMatchesFilters(pair) {
  if (filters.from.value && pair.transitionDay < filters.from.value) return false;
  if (filters.to.value && pair.transitionDay > filters.to.value) return false;
  if (filters.prev.value && pair.prevStatus !== filters.prev.value) return false;
  if (filters.aging.value && agingBucket(pair.daysSince) !== filters.aging.value) return false;
  if (filters.activated.value === 'yes' && !pair.hadActivation) return false;
  if (filters.activated.value === 'no' && pair.hadActivation) return false;
  if (filters.tariff.value !== '' && String(pair.tariff ?? '') !== filters.tariff.value) return false;
  if (filters.crm.value && pair.crm !== filters.crm.value) return false;
  if (filters.reason.value && pair.reason !== filters.reason.value) return false;
  if (filters.textTheme.value && !(pair.textThemes ?? []).includes(filters.textTheme.value)) return false;
  if (filters.amo.value && pair.amoMatch !== filters.amo.value) return false;
  if (filters.band.value && pair.showRateBand !== filters.band.value) return false;
  return true;
}

function aggregateAppt(rows, side) {
  let total = 0;
  let arrived = 0;
  let notArrived = 0;
  let cancelled = 0;
  let pending = 0;
  for (const row of rows) {
    const appt = row[side];
    total += appt.total || 0;
    arrived += appt.arrived || 0;
    notArrived += appt.notArrived || 0;
    cancelled += appt.cancelled || 0;
    pending += appt.pending || 0;
  }
  const known = arrived + notArrived;
  return {
    pairs: rows.length,
    total,
    arrived,
    notArrived,
    cancelled,
    pending,
    showRate: known ? arrived / known : null,
  };
}

function renderShowRate(episodes) {
  const note = document.getElementById('showrate-note');
  const empty = document.getElementById('showrate-empty');
  const wrap = document.getElementById('showrate-wrap');
  const pairs = payload?.showRate?.pairs;
  note.hidden = true;

  if (!Array.isArray(pairs)) {
    wrap.hidden = true;
    empty.hidden = false;
    empty.textContent = 'В текущем снимке нет данных о сопоставимых парах.';
    showrateSnapshot = null;
    return;
  }

  const filteredPairs = pairs.filter(pairMatchesFilters);
  const activeInSelection = episodes.filter(ep => ep.prevStatus === 'active').length;

  if (!filteredPairs.length) {
    wrap.hidden = true;
    empty.hidden = false;
    empty.textContent = activeInSelection
      ? 'Для отфильтрованных отключений сопоставимых пар нет.'
      : 'В выборке нет переходов active → disabled.';
    showrateSnapshot = null;
    return;
  }

  const caseAgg = aggregateAppt(filteredPairs, 'caseAppt');
  const controlAgg = aggregateAppt(filteredPairs, 'controlAppt');
  const uniqueControls = new Set(filteredPairs.map(pair => String(pair.controlOrganizationId))).size;
  const matchShare = activeInSelection
    ? `${integer.format(filteredPairs.length)} из ${integer.format(activeInSelection)} отключений после active`
    : `${integer.format(filteredPairs.length)} пар`;

  empty.hidden = true;
  wrap.hidden = false;
  note.hidden = false;
  note.textContent = `Окно 28 дней. Доходимость — визиты из записей с исходом «пришёл» или «не явился». Найдено ${matchShare}.`;

  showrateSnapshot = [
    {
      index: 0,
      label: 'Отключившиеся после active',
      pairs: caseAgg.pairs,
      arrived: caseAgg.arrived,
      notArrived: caseAgg.notArrived,
      rate: caseAgg.showRate,
      cancelled: caseAgg.cancelled,
      pending: caseAgg.pending,
      extra: '',
    },
    {
      index: 1,
      label: 'Оставались active',
      pairs: controlAgg.pairs,
      arrived: controlAgg.arrived,
      notArrived: controlAgg.notArrived,
      rate: controlAgg.showRate,
      cancelled: controlAgg.cancelled,
      pending: controlAgg.pending,
      extra: uniqueControls !== filteredPairs.length
        ? ` · ${integer.format(uniqueControls)} уник.`
        : '',
    },
  ];
  renderShowRateRows();
}

function renderShowRateRows() {
  if (!showrateSnapshot) return;
  const direction = showrateSortAscending ? 1 : -1;
  const rows = [...showrateSnapshot].sort((left, right) => {
    let cmp = 0;
    if (showrateSortColumn === 'label') cmp = left.index - right.index;
    else if (showrateSortColumn === 'pairs') cmp = left.pairs - right.pairs;
    else if (showrateSortColumn === 'arrived') cmp = left.arrived - right.arrived;
    else if (showrateSortColumn === 'notArrived') cmp = left.notArrived - right.notArrived;
    else if (showrateSortColumn === 'rate') {
      const a = left.rate;
      const b = right.rate;
      if (a == null && b == null) cmp = 0;
      else if (a == null) cmp = 1;
      else if (b == null) cmp = -1;
      else cmp = a - b;
    } else if (showrateSortColumn === 'cancelled') cmp = left.cancelled - right.cancelled;
    else if (showrateSortColumn === 'pending') cmp = left.pending - right.pending;
    if (cmp === 0) cmp = left.index - right.index;
    return cmp * direction;
  });
  DashboardRuntime.setTableSort(
    showrateSortButtons,
    showrateSortButtons.find(button => button.dataset.showrateSort === showrateSortColumn),
    showrateSortAscending,
  );
  document.getElementById('showrate-rows').replaceChildren(...rows.map(item => {
    const tr = document.createElement('tr');
    const known = (item.arrived || 0) + (item.notArrived || 0);
    const rateText = known
      ? `${formatShare(item.rate)} (${integer.format(item.arrived)} / ${integer.format(known)})`
      : '—';
    tr.innerHTML = `
      <th scope="row">${item.label}</th>
      <td>${integer.format(item.pairs)}${item.extra || ''}</td>
      <td>${integer.format(item.arrived)}</td>
      <td>${integer.format(item.notArrived)}</td>
      <td>${rateText}</td>
      <td>${integer.format(item.cancelled)}</td>
      <td>${integer.format(item.pending)}</td>`;
    return tr;
  }));
}

function handleShowrateSort(event) {
  const column = event.currentTarget.dataset.showrateSort;
  showrateSortAscending = column === showrateSortColumn ? !showrateSortAscending : column === 'label';
  showrateSortColumn = column;
  renderShowRateRows();
}

function renderSubtypes() {
  const block = payload?.customizationSubtypes;
  const coverage = document.getElementById('subtype-coverage');
  const list = document.getElementById('subtype-list');
  if (!block) {
    coverage.textContent = 'Нет данных о запросах на изменения.';
    list.replaceChildren();
    return;
  }
  const unclear = block.subtypes.find(row => row.subtype === 'неясно');
  coverage.textContent = `Источник: сделки amoCRM с меткой «${block.reason}». Единица — сделка. Из ${integer.format(block.total)} строк с меткой в ${integer.format(unclear?.count ?? 0)} запрос неясен.`;

  const clear = block.subtypes.filter(row => row.subtype !== 'неясно');
  list.replaceChildren(...clear.map(row => {
    const li = document.createElement('li');
    li.textContent = `${row.subtype} · ${integer.format(row.count)}`;
    return li;
  }));
}

function renderSlotCases() {
  const cases = payload?.complaints?.cases ?? [];
  const slotCases = cases.filter(item => (item.themeIds ?? []).some(id => id === 'slot' || id === 'booking')
    || (item.reasons ?? []).some(reason => /слот|потеря|отказ.*запис/i.test(reason)));
  const gap = document.getElementById('slot-gap');
  gap.textContent = payload?.complaints?.dataGap
    || 'Общие жалобы на звонки смотрите в исследовании. Здесь — только примеры про занятое время или потерю другой записи.';

  const list = document.getElementById('slot-list');
  list.replaceChildren(...slotCases.slice(0, 5).map(item => {
    const li = document.createElement('li');
    const quote = (item.quote || '').trim();
    const short = quote.length > 220 ? `${quote.slice(0, 217)}…` : quote;
    const label = document.createElement('strong');
    label.textContent = item.salon || 'Салон';
    const source = document.createElement('span');
    source.className = 'example-meta';
    source.textContent = item.source === 'amocrm' ? ' · amoCRM' : ' · Telegram';
    const excerpt = document.createElement('div');
    excerpt.textContent = short || 'Без цитаты';
    li.append(label, source, excerpt);
    return li;
  }));
  if (!slotCases.length) {
    list.replaceChildren(Object.assign(document.createElement('li'), {
      textContent: 'В текущем срезе нет размеченных примеров про слот или потерю записи.',
    }));
  }
}

function renderAll({ calendar = true } = {}) {
  if (!payload) return;
  applyDefaultPeriod();

  const from = filters.from.value;
  const to = filters.to.value;
  const invalidRange = Boolean(from && to && from > to);
  periodError.hidden = !invalidRange;
  for (const field of [filters.from, filters.to]) {
    field.setAttribute('aria-invalid', String(invalidRange));
    if (invalidRange) field.setAttribute('aria-describedby', periodError.id);
    else field.removeAttribute('aria-describedby');
  }
  reportContent.hidden = invalidRange;
  const activeFilters = DashboardRuntime.selectedFilterLabels(cohortSelects);
  reset.disabled = !activeFilters.length && from === defaultPeriod.from && to === defaultPeriod.to;

  const filterSummary = document.getElementById('cohort-filter-summary');
  const advancedFilters = DashboardRuntime.selectedFilterLabels(cohortSelects.filter(field => field !== filters.prev));
  filterSummary.hidden = !advancedFilters.length;
  filterSummary.textContent = advancedFilters.length ? advancedFilters.join(' · ') : '';
  if (invalidRange) return;

  const cohortLabels = [`Период (МСК): ${formatPeriod(from, to)}`, ...activeFilters];
  const periodEpisodes = filterDaysByRange(payload.episodes, from, to, 'transitionDay');
  const episodes = filterEpisodes(periodEpisodes);
  renderKpis(episodes, cohortLabels);
  renderPrevStatus(episodes, cohortLabels, Boolean(periodEpisodes.length && activeFilters.length));
  renderReturnSpeed(episodes);
  if (calendar) {
    renderFlows();
    renderWinbacks();
  }
  renderShowRate(episodes);
}

function resetFilters() {
  for (const field of cohortSelects) field.value = '';
  defaultPeriod = undefined;
  renderAll();
  filters.from.focus();
}

async function loadDisabledSnapshot() {
  try {
    const { data } = await DashboardRuntime.loadSnapshot('disabled', { preferCache: true });
    return data?.disabled ?? disabledSnapshot;
  } catch {
    return disabledSnapshot;
  }
}

function displayInsights(data) {
  payload = data;
  const stamp = data.snapshot || data.cutoff;
  const time = document.getElementById('snapshot');
  if (stamp) {
    const date = new Date(stamp);
    time.dateTime = date.toISOString();
    time.textContent = DashboardRuntime.formatDataAsOf(date);
  }
  syncFilterOptions(data.episodes ?? []);
  renderCoverage();
  renderSubtypes();
  renderSlotCases();
  report.hidden = false;
  renderAll();
}

async function loadData({ refreshFromDb = false } = {}) {
  refresh.disabled = true;
  refreshStatus.removeAttribute('data-error');
  refreshStatus.textContent = refreshFromDb ? 'Запрашиваю данные…' : 'Загружаю срез…';
  try {
    const nextDisabled = await loadDisabledSnapshot();
    let data;
    if (refreshFromDb && !DashboardRuntime.isStatic()) {
      const response = await fetch('/api/disabled-insights/refresh', { method: 'POST' });
      if (!response.ok) throw new Error('refresh failed');
      data = await response.json();
    } else {
      const response = await fetch('/api/disabled-insights/snapshot');
      if (!response.ok) throw new Error('snapshot failed');
      data = await response.json();
    }
    if (!data) throw new Error('snapshot missing');
    disabledSnapshot = nextDisabled;
    journalDays = disabledSnapshot?.journalDays ?? [];
    winbackDays = disabledSnapshot?.winbackDays ?? [];
    displayInsights(data);
    refreshStatus.textContent = refreshFromDb ? 'Срез обновлён' : '';
  } catch {
    DashboardRuntime.showSnapshotError(refreshStatus, !report.hidden);
  } finally {
    refresh.disabled = false;
  }
}

for (const el of Object.values(filters)) {
  el.addEventListener('change', () => renderAll({ calendar: el === filters.from || el === filters.to }));
}
reset.addEventListener('click', resetFilters);
refresh.addEventListener('click', () => loadData({ refreshFromDb: true }));
for (const button of flowSortButtons) button.addEventListener('click', handleFlowSort);
for (const button of prevSortButtons) button.addEventListener('click', handlePrevSort);
for (const button of showrateSortButtons) button.addEventListener('click', handleShowrateSort);

connectPeriodSwitch('flow-period', period => {
  flowPeriod = period;
  selectedFlow = undefined;
  renderFlows();
});
connectPeriodSwitch('winback-period', period => {
  if (winbackPeriod !== period) selectedWinback = undefined;
  winbackPeriod = period;
  renderWinbacks();
});

new ResizeObserver(drawWinbackChart).observe(winbackFrame);
winbackChart.addEventListener('scroll', hideWinbackTooltip);
loadData();
