'use strict';

const { csvCell } = DashboardRuntime;

const { statusLabel, flowBuckets } = AccountingStatusCharts;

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
const reasonSortButtons = Array.from(document.querySelectorAll('[data-reason-sort]'));
let reasonSortColumn = 'salons';
let reasonSortAscending = false;
let reasonSnapshot = { reasons: [], total: 0 };
let recurringPage = 1;
const ageSortButtons = Array.from(document.querySelectorAll('[data-age-sort]'));
let ageSortColumn = 'label';
let ageSortAscending = true;
let ageSnapshot = [];
const salonRows = document.getElementById('salon-rows');
const downloadSalons = document.getElementById('download-salons');
const salonSortButtons = Array.from(document.querySelectorAll('[data-salon-sort]'));
const salonPrev = document.getElementById('salon-prev');
const salonNext = document.getElementById('salon-next');
const salonReasonFilterGroup = document.getElementById('salon-reason-filter');
const salonEntryFilterGroup = document.getElementById('salon-entry-filter');
const salonAgeSelect = document.getElementById('salon-age-filter');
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
const integer = new Intl.NumberFormat('ru-RU');
const money = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const salonCollator = new Intl.Collator('ru-RU', { numeric: true, sensitivity: 'base' });
const signed = new Intl.NumberFormat('ru-RU', { signDisplay: 'exceptZero' });
const percent = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const decimal = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });

const exportDate = new Intl.DateTimeFormat('sv-SE', {
  year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Europe/Moscow',
});
const weekDay = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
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
const cardEvidenceLabels = {
  charged: 'Было списание',
  linked: 'Есть привязка',
  no_link: 'Нет действующей привязки',
};
let selectedStatus;
let hoveredStatus;
let statusPoints = [];
let statusData;
let statusPeriod = 'day';
let statusMetric = 'share';
let dailySamples;
let salonSnapshot;
let salonSortColumn = 'daysInStatus';
let salonSortAscending = false;
let salonPage = 1;
let salonReasonFilter = null;
let salonEntryFilter = null;
let salonAgeFilter = null;
let entryHistoryAvailable = false;

const ageBands = [
  { key: 'today', label: 'Меньше дня', until: 1 },
  { key: '1–2', label: '1–2 дня', until: 3 },
  { key: '3–4', label: '3–4 дня', until: 5 },
  { key: '5–6', label: '5–6 дней', until: 7 },
  { key: 'week-1', label: '1 неделя (7–13 дней)', until: 14 },
  { key: 'week-2', label: '2 недели (14–20 дней)', until: 21 },
  { key: 'week-3', label: '3 недели (21–27 дней)', until: 28 },
  { key: 'week-4', label: '4 недели (28–34 дня)', until: 35 },
  { key: 'week-5', label: '5 недель (35–41 день)', until: 42 },
  { key: 'week-6', label: '6 недель и больше', until: Infinity },
  { key: 'unknown', label: 'Срок неизвестен' },
];

function salonAgeBand(salon) {
  const age = salon.ageDays ?? salon.daysInStatus;
  if (!Number.isFinite(age) || age < 0) return 'unknown';
  return ageBands.find(band => age < band.until).key;
}

function partitionSalonsByAge(salons) {
  const bands = new Map(ageBands.map((band, index) => [band.key, {
    ...band, index, count: 0, debt: 0, knownBalances: 0,
  }]));
  for (const salon of salons) {
    const band = bands.get(salonAgeBand(salon));
    band.count++;
    if (Number.isFinite(salon.debt)) band.knownBalances++;
    if (salon.debt > 0) band.debt += salon.debt;
  }
  return [...bands.values()];
}

function calendarDate(key) {
  return new Date(`${key}T00:00:00Z`);
}

function mondayKey(day) {
  const date = calendarDate(day);
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  return date.toISOString().slice(0, 10);
}

function statusRange(key) {
  const start = calendarDate(key);
  if (statusPeriod === 'day') return weekDay.format(start);
  const end = calendarDate(key);
  end.setUTCDate(end.getUTCDate() + 6);
  return `${weekDay.format(start)}–${weekDay.format(end)}`;
}

function exactSnapshots(points) {
  return new Map((points ?? []).filter(point => point.snapshot)
    .map(point => [point.snapshot, point]));
}

function availableSamples(data, current) {
  const { paymentError } = data;
  const active = exactSnapshots([...(data.active?.weeks ?? []), ...(data.active?.days ?? [])]);
  const debt = exactSnapshots([...(data.debt?.weeks ?? []), ...(data.debt?.days ?? [])]
    .filter(point => point.source === 'snapshot'));
  const paymentDays = [...(paymentError.weeks ?? []), ...(paymentError.days ?? [])]
    .filter(point => point.snapshot && Number.isFinite(point.count));
  const byDay = new Map(paymentDays.map(point => {
    const activeCount = active.get(point.snapshot)?.count;
    const day = point.day ?? exportDate.format(new Date(point.snapshot));
    return [day, {
      day, snapshot: point.snapshot, count: point.count,
      workingBase: Number.isFinite(activeCount) ? activeCount + point.count : null,
      debt: debt.get(point.snapshot)?.byStatus?.payment_error ?? null,
    }];
  }));
  byDay.set(current.day, current);
  for (const sample of paymentError.comparableDays ?? []) byDay.set(sample.day, sample);
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}

function statusSeries() {
  const step = statusPeriod === 'week' ? 7 : 1;
  const limit = statusPeriod === 'week' ? 8 : 14;
  const bucket = day => statusPeriod === 'week' ? mondayKey(day) : day;
  const saved = new Map(dailySamples.map(sample => [bucket(sample.day), sample]));
  const key = calendarDate(bucket(dailySamples.at(-1).day));
  const first = bucket(dailySamples[0].day);
  const points = [];
  for (let i = 0; i < limit; i++) {
    const period = key.toISOString().slice(0, 10);
    if (period < first) break;
    points.push({ key: period, ...saved.get(period) });
    key.setUTCDate(key.getUTCDate() - step);
  }
  return points.reverse();
}

function statusValue(point) {
  if (statusMetric === 'count') return point.count ?? null;
  if (statusMetric === 'debt') return point.debt ?? null;
  return Number.isFinite(point.count) && point.workingBase > 0 ? 100 * point.count / point.workingBase : null;
}

function describeStatus(point) {
  const value = statusValue(point);
  if (value === null) return 'За этот период замера нет.';
  if (statusMetric === 'count') return `В payment_error · ${integer.format(value)}`;
  if (statusMetric === 'debt') {
    return `Весь долг · ${formatDebt(value)}. Долг салонов в статусе от недели · ${formatDebt(point.oldDebt)}`;
  }
  return shareWithCounts(point.count, point.workingBase);
}

function axisCeiling(maximum) {
  const roughStep = Math.max(1, maximum / 4);
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const step = [1, 2, 2.5, 5, 10].find(size => size * magnitude >= roughStep);
  return step * magnitude * 4;
}

function drawSeries(context, values, x, y, color, dashed = false) {
  context.strokeStyle = color;
  context.fillStyle = color;
  context.lineWidth = 2.5;
  context.setLineDash(dashed ? [5, 4] : []);
  context.beginPath();
  let previous = null;
  values.forEach((value, index) => {
    if (value !== null) {
      if (previous === null) context.moveTo(x(index), y(value));
      else context.lineTo(x(index), y(value));
    }
    previous = value;
  });
  context.stroke();
  context.setLineDash([]);
  values.forEach((value, index) => {
    if (value === null) return;
    context.beginPath();
    context.arc(x(index), y(value), 3, 0, 2 * Math.PI);
    context.fill();
  });
}

function drawChart() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!statusPoints.length || !width || !height) return;
  const density = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
  const context = canvas.getContext('2d');
  context.scale(density, density);
  const styles = getComputedStyle(chartFrame);
  const color = token => styles.getPropertyValue(token).trim();
  const values = statusPoints.map(statusValue);
  const older = statusMetric === 'debt' ? statusPoints.map(point => point.oldDebt ?? null) : [];
  const ceiling = axisCeiling(Math.max(0, ...values, ...older));
  const left = statusList.offsetLeft;
  const right = left + statusList.clientWidth;
  const step = (right - left) / statusPoints.length;
  const top = 18;
  const bottom = height - 26;
  const x = index => left + (index + 0.5) * step;
  const y = value => bottom - value / ceiling * (bottom - top);
  const activeIndex = statusPoints.findIndex(point => point.key === (hoveredStatus ?? selectedStatus));
  if (activeIndex >= 0) {
    context.fillStyle = color('--pending');
    context.fillRect(left + activeIndex * step, top, step, bottom - top);
  }
  context.font = `12px ${styles.fontFamily}`;
  context.textBaseline = 'middle';
  context.textAlign = 'right';
  for (let tick = 0; tick <= 4; tick++) {
    const value = ceiling * tick / 4;
    context.beginPath();
    context.strokeStyle = color('--rule');
    context.moveTo(left, y(value));
    context.lineTo(right, y(value));
    context.stroke();
    context.fillStyle = color('--muted');
    const label = statusMetric === 'share' ? `${decimal.format(value)} %`
      : statusMetric === 'debt' ? `${decimal.format(value / 1000)} тыс.` : integer.format(value);
    context.fillText(label, left - 7, y(value));
  }
  drawSeries(context, values, x, y, color('--chart-line'));
  if (older.length) drawSeries(context, older, x, y, color('--decrease'), true);
  context.textAlign = 'center';
  context.fillStyle = color('--muted');
  statusPoints.forEach((point, index) => {
    context.fillText(weekDay.format(calendarDate(point.key)), x(index), height - 11);
  });
}

function showTooltip(control, point) {
  hoveredStatus = point.key;
  document.getElementById('tooltip-week').textContent = statusRange(point.key);
  document.getElementById('tooltip-count').textContent = describeStatus(point);
  document.getElementById('tooltip-note').textContent = point.snapshot && statusValue(point) !== null
    ? DashboardRuntime.formatDataAsOf(new Date(point.snapshot)) : '';
  tooltip.hidden = false;
  const left = statusList.offsetLeft + control.offsetLeft + (control.offsetWidth - tooltip.offsetWidth) / 2;
  const min = chart.scrollLeft + 6;
  const max = Math.max(min, chart.scrollLeft + chart.clientWidth - tooltip.offsetWidth - 6);
  tooltip.style.left = `${Math.max(min, Math.min(left, max))}px`;
  drawChart();
}

function hideTooltip() {
  tooltip.hidden = true;
  hoveredStatus = undefined;
  drawChart();
}

function selectStatus(point) {
  selectedStatus = point.key;
  for (const control of statusList.children) {
    control.setAttribute('aria-pressed', String(control.dataset.period === selectedStatus));
  }
  statusDetail.textContent = `${statusRange(point.key)} · ${describeStatus(point)}`;
  renderTransitions(point);
  drawChart();
}

function renderStatus() {
  statusPoints = statusSeries();
  const observed = statusPoints.filter(point => statusValue(point) !== null);
  chart.hidden = !observed.length;
  statusDetail.hidden = chart.hidden;
  document.getElementById('debt-legend').hidden = statusMetric !== 'debt' || chart.hidden;
  document.getElementById('chart-empty').hidden = !chart.hidden;
  const metricCaption = {
    share: 'Доля от салонов в active + payment_error.',
    count: 'Количество салонов в payment_error.',
    debt: 'Сумма долга в рублях.',
  }[statusMetric];
  document.getElementById('trend-caption').textContent = statusPeriod === 'week'
    ? `${metricCaption} За неделю показан последний замер.` : metricCaption;
  chartFrame.style.minWidth = `${Math.max(310, statusPoints.length * 43 + 80)}px`;
  tooltip.hidden = true;
  hoveredStatus = undefined;
  const buttons = statusPoints.map(point => {
    const control = document.createElement('button');
    control.className = 'week';
    control.type = 'button';
    control.dataset.period = point.key;
    control.setAttribute('aria-label', `${statusRange(point.key)} · ${describeStatus(point)}`);
    control.addEventListener('pointerenter', () => showTooltip(control, point));
    control.addEventListener('pointerleave', hideTooltip);
    control.addEventListener('focus', () => showTooltip(control, point));
    control.addEventListener('blur', hideTooltip);
    control.addEventListener('keydown', event => { if (event.key === 'Escape') hideTooltip(); });
    control.addEventListener('click', () => selectStatus(point));
    return control;
  });
  statusList.replaceChildren(...buttons);
  selectStatus(statusPoints.find(point => point.key === selectedStatus) ?? observed.at(-1) ?? statusPoints.at(-1));
}

function renderTransitions(point) {
  const flow = flowBuckets(statusData.journalDays ?? [], statusPeriod).find(row => row.key === point.key);
  document.getElementById('flow-period-label').textContent = statusRange(point.key);
  const list = document.getElementById('flow-breakdown');
  const note = document.getElementById('flow-note');
  if (!flow) {
    list.replaceChildren();
    note.textContent = 'Нет истории переходов за выбранный период.';
    return;
  }
  const active = flow.exitedTo.find(row => row.status === 'active')?.count ?? 0;
  const paid = statusData.monitor?.paidReturns?.find(row => row.unit === statusPeriod && row.start === point.key)?.count;
  const labels = [['Попали в payment_error', flow.entered], ['Вернулись в active', active]];
  if (statusData.monitor?.paidReturns && active > 0) labels.push(['Из них с подтверждённой оплатой', paid ?? 0]);
  for (const row of flow.exitedTo.filter(row => row.status !== 'active')) {
    const status = statusLabel(row.status);
    const label = status === 'Неизвестен' ? 'Статус после выхода неизвестен' : `Вышли в ${status}`;
    labels.push([label, row.count]);
  }
  list.replaceChildren(...labels.map(([label, value]) => {
    const row = document.createElement('div');
    const term = document.createElement('dt');
    const count = document.createElement('dd');
    term.textContent = label;
    count.textContent = integer.format(value);
    row.append(term, count);
    return row;
  }));
  note.textContent = `${flow.partial ? 'Период неполный. ' : ''}Считаем переходы. Один салон может попасть в расчёт несколько раз.`;
}

function connectChartSwitch(id, attribute, select) {
  const buttons = document.getElementById(id).querySelectorAll(`[data-${attribute}]`);
  for (const button of buttons) {
    button.addEventListener('click', () => {
      for (const option of buttons) option.setAttribute('aria-pressed', String(option === button));
      select(button.dataset[attribute]);
      if (dailySamples) renderStatus();
    });
  }
}

connectChartSwitch('status-period', 'period', period => {
  if (statusPeriod !== period) selectedStatus = undefined;
  statusPeriod = period;
});
connectChartSwitch('status-metric', 'metric', metric => { statusMetric = metric; });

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

function cardEvidenceLabel(evidence) {
  return cardEvidenceLabels[evidence] ?? 'Нет данных';
}

function cardEvidenceCell(evidence) {
  const cell = document.createElement('td');
  cell.textContent = cardEvidenceLabel(evidence);
  if (evidence === 'charged') cell.title = 'Успешное списание с привязанной карты за 30 дней без связанной ссылки на оплату в БД.';
  if (evidence === 'linked') cell.title = 'Привязка карты есть. Успешное списание без связанной ссылки за 30 дней не подтверждено.';
  return cell;
}

function formatCycleDuration(seconds) {
  if (!Number.isFinite(seconds)) return '—';
  if (seconds < 3600) return 'Меньше часа';
  if (seconds < 86400) return `${decimal.format(seconds / 3600)} ч`;
  return `${decimal.format(seconds / 86400)} дн.`;
}

function renderRecurringSalons() {
  const salons = statusData.recurringSalons;
  const total = salons?.length ?? 0;
  document.getElementById('recurring-title').textContent = Array.isArray(salons)
    ? `Салоны с повторными сбоями оплаты · ${integer.format(total)}`
    : 'Салоны с повторными сбоями оплаты';
  const empty = document.getElementById('recurring-empty');
  empty.hidden = total > 0;
  empty.textContent = Array.isArray(salons)
    ? 'За последние 30 дней таких салонов нет.'
    : 'В сохранённом срезе этих данных ещё нет.';
  document.getElementById('recurring-scroll').hidden = total === 0;
  const { page, start, end } = DashboardRuntime.renderTablePage(total, recurringPage, salonsPerPage, 'recurring');
  recurringPage = page;
  const rows = (salons ?? []).slice(start, end).map(salon => {
    const row = document.createElement('tr');
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = salonName(salon);
    appendSalonDetail(name, [salon.city, statusLabel(salon.status)].filter(Boolean).join(' · '));
    row.append(name);
    row.insertCell().textContent = integer.format(salon.cycles);
    row.insertCell().textContent = integer.format(salon.insufficientFunds);
    row.insertCell().textContent = formatCycleDuration(salon.medianSeconds);
    row.append(cardEvidenceCell(salon.cardEvidence));
    return row;
  });
  document.getElementById('recurring-rows').replaceChildren(...rows);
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

function renderReasons(reasons = reasonSnapshot.reasons, total = reasonSnapshot.total) {
  reasonSnapshot = { reasons: reasons ?? [], total: total ?? 0 };
  document.getElementById('reason-table').hidden = reasonSnapshot.total === 0;
  document.getElementById('reasons-empty').hidden = reasonSnapshot.total > 0;
  const direction = reasonSortAscending ? 1 : -1;
  const sorted = [...reasonSnapshot.reasons].map((row, index) => ({
    ...row,
    index,
    label: reasonLabel(row.reason),
    debtValue: Number(row.debt ?? 0),
  })).sort((left, right) => {
    let cmp = 0;
    if (reasonSortColumn === 'label') cmp = salonCollator.compare(left.label, right.label);
    else if (reasonSortColumn === 'salons' || reasonSortColumn === 'share') {
      cmp = Number(left.salons) - Number(right.salons);
    } else if (reasonSortColumn === 'debt') cmp = left.debtValue - right.debtValue;
    if (cmp === 0) cmp = left.index - right.index;
    return cmp * direction;
  });
  DashboardRuntime.setTableSort(
    reasonSortButtons,
    reasonSortButtons.find(button => button.dataset.reasonSort === reasonSortColumn),
    reasonSortAscending,
  );
  const rows = sorted.map(({ salons, debt, label, reason }) => {
    const row = queueActionRow(label, 'reason', reason);
    const count = document.createElement('td');
    count.textContent = integer.format(salons);
    const share = document.createElement('td');
    share.textContent = reasonSnapshot.total
      ? `${percent.format(100 * salons / reasonSnapshot.total)} %`
      : '—';
    const debtCell = document.createElement('td');
    debtCell.textContent = formatDebt(debt ?? 0);
    row.append(count, share, debtCell);
    return row;
  });
  reasonRows.replaceChildren(...rows);
}

function queueActionRow(label, filter, value) {
  const row = document.createElement('tr');
  row.className = 'table-action-row';
  row.dataset.queueFilter = filter;
  row.dataset.filterValue = value;
  const name = document.createElement('th');
  name.scope = 'row';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'row-action';
  button.textContent = label;
  button.setAttribute('aria-label', `${label}. Показать салоны`);
  name.append(button);
  row.append(name);
  return row;
}

function renderAges(bands = ageSnapshot) {
  ageSnapshot = bands ?? [];
  const body = document.getElementById('payment-age-rows');
  const populated = ageSnapshot.filter(band => band.count > 0);
  if (!populated.length) {
    const row = document.createElement('tr');
    const message = row.insertCell();
    message.colSpan = 3;
    message.className = 'table-empty';
    message.textContent = 'В payment_error сейчас нет салонов.';
    body.replaceChildren(row);
  } else {
    const direction = ageSortAscending ? 1 : -1;
    const sorted = [...populated].sort((left, right) => {
      let cmp = 0;
      if (ageSortColumn === 'label') cmp = left.index - right.index;
      else if (ageSortColumn === 'salons') cmp = left.count - right.count;
      else if (ageSortColumn === 'debt') cmp = left.debt - right.debt;
      if (cmp === 0) cmp = left.index - right.index;
      return cmp * direction;
    });
    DashboardRuntime.setTableSort(
      ageSortButtons,
      ageSortButtons.find(button => button.dataset.ageSort === ageSortColumn),
      ageSortAscending,
    );
    body.replaceChildren(...sorted.map(band => {
      const row = queueActionRow(band.label, 'age', band.key);
      row.insertCell().textContent = integer.format(band.count);
      row.insertCell().textContent = band.knownBalances ? money.format(band.debt) : '—';
      return row;
    }));
  }
  const options = ageSnapshot.filter(band => band.count || band.key === salonAgeFilter);
  salonAgeSelect.replaceChildren(new Option('Любой срок', ''), ...options.map(band => new Option(band.label, band.key)));
  salonAgeSelect.value = salonAgeFilter ?? '';
  document.getElementById('salon-age-field').hidden = !populated.length && !salonAgeFilter;
}

function openQueue(event) {
  const row = event.target.closest('[data-queue-filter]');
  if (!row) return;
  salonAgeFilter = row.dataset.queueFilter === 'age' ? row.dataset.filterValue : null;
  salonReasonFilter = row.dataset.queueFilter === 'reason' ? row.dataset.filterValue : null;
  salonEntryFilter = null;
  salonAgeSelect.value = salonAgeFilter ?? '';
  salonPage = 1;
  syncSalonReasonFilterButtons();
  renderSalonEntryFilter();
  renderSalons();
  const heading = document.getElementById('salons-title');
  heading.focus({ preventScroll: true });
  heading.scrollIntoView({ block: 'start' });
}

function handleReasonSort(event) {
  const column = event.currentTarget.dataset.reasonSort;
  reasonSortAscending = column === reasonSortColumn ? !reasonSortAscending : column === 'label';
  reasonSortColumn = column;
  renderReasons();
}

function handleAgeSort(event) {
  const column = event.currentTarget.dataset.ageSort;
  ageSortAscending = column === ageSortColumn ? !ageSortAscending : column === 'label';
  ageSortColumn = column;
  renderAges();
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

function salonsMatchingReasonAndAge() {
  const salons = salonSnapshot?.salons ?? [];
  return salons.filter(salon => (!salonReasonFilter || salon.reason === salonReasonFilter)
    && (!salonAgeFilter || salonAgeBand(salon) === salonAgeFilter));
}

function filteredSalons() {
  const salons = salonsMatchingReasonAndAge();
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
    cardEvidence: salon => cardEvidenceLabel(salon.cardEvidence),
    debt: salon => salon.debt,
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
  const salons = salonsMatchingReasonAndAge();
  const counts = entryGroupCounts(salons);
  const fragment = document.createDocumentFragment();
  const all = document.createElement('button');
  all.className = 'flow-toggle';
  all.type = 'button';
  all.dataset.entryGroup = '';
  all.textContent = `Все · ${integer.format(salons.length)}`;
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
  const filtered = Boolean(salonReasonFilter || salonEntryFilter || salonAgeFilter);
  for (const row of document.querySelectorAll('[data-queue-filter]')) {
    const selected = row.dataset.queueFilter === 'age' ? salonAgeFilter : salonReasonFilter;
    row.dataset.selected = String(selected === row.dataset.filterValue);
  }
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
    row.append(name, reason, tariff, days, entries, cardEvidenceCell(salon.cardEvidence), debt, contact, phone, address, organizationId);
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
    'Группа', 'Качество истории', 'Автосписание', 'Долг, ₽', 'Контактное лицо', 'Телефон',
    'Источник телефона', 'Адрес', 'organization_id',
  ];
  const lines = [headers.map(header => csvCell(header)).join(';')];
  for (const salon of sortedSalons(salons)) {
    lines.push([
      csvCell(salonName(salon)), csvCell(salon.city), csvCell(reasonLabel(salon.reason)),
      csvCell(tariffLabel(salon.tariff)), csvCell(salon.daysInStatus),
      csvCell(entries30d(salon)),
      csvCell(hasEntryHistoryFields(salon) ? entryGroupLabels.get(salon.entryGroup) : ''),
      csvCell(historyQualityLabel(salon)), csvCell(cardEvidenceLabel(salon.cardEvidence)), csvCell(salon.debt),
      csvCell(salon.contactName), csvCell(formatSalonPhone(salon.phone).label, true),
      csvCell(phoneSources.get(salon.phoneSource)), csvCell(salon.address), csvCell(salon.organizationId),
    ].join(';'));
  }
  DashboardRuntime.downloadCsv(lines, `payment-error-${exportDate.format(date)}.csv`);
}

function shareText(count, denominator) {
  return denominator > 0 ? `${percent.format(100 * count / denominator)} %` : '—';
}

function shareWithCounts(count, denominator) {
  return denominator > 0 ? `${integer.format(count)} / ${integer.format(denominator)} · ${shareText(count, denominator)}` : '—';
}

function displayReport(data) {
  const { snapshot, summary, paymentError } = data;
  const date = new Date(snapshot);
  const time = document.getElementById('snapshot');
  time.dateTime = date.toISOString();
  time.textContent = DashboardRuntime.formatDataAsOf(date);
  const total = summary.payment_error;
  statusData = paymentError;
  const salons = paymentError.salons ?? [];
  const bands = partitionSalonsByAge(salons);
  const debt = paymentError.metrics?.debt ?? bands.reduce((sum, band) => sum + band.debt, 0);
  const long = bands.filter(band => band.key.startsWith('week-'));
  const oldDebt = paymentError.metrics?.oldDebt ?? long.reduce((sum, band) => sum + band.debt, 0);
  document.getElementById('current-count').textContent = integer.format(total);
  document.getElementById('current-all-share').textContent = `${shareText(total, summary.total)} от всех салонов`;
  document.getElementById('current-working-share').textContent = shareText(total, summary.active + total);
  document.getElementById('debt-total').textContent = formatDebt(debt);
  dailySamples = availableSamples(data, {
    day: exportDate.format(date), snapshot, count: total, workingBase: summary.active + total, debt, oldDebt,
  });
  report.hidden = false;
  renderStatus();
  renderAges(bands);
  renderReasons(paymentError.reasons, total);
  renderRecurringSalons();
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
document.getElementById('recurring-prev').addEventListener('click', () => {
  recurringPage--;
  renderRecurringSalons();
});
document.getElementById('recurring-next').addEventListener('click', () => {
  recurringPage++;
  renderRecurringSalons();
});
downloadSalons.addEventListener('click', handleSalonsDownload);
salonReasonFilterGroup.addEventListener('click', handleSalonReasonFilter);
salonEntryFilterGroup.addEventListener('click', handleSalonEntryFilter);
document.getElementById('payment-age-rows').addEventListener('click', openQueue);
reasonRows.addEventListener('click', openQueue);
salonAgeSelect.addEventListener('change', () => {
  salonAgeFilter = salonAgeSelect.value || null;
  salonPage = 1;
  renderSalonEntryFilter();
  renderSalons();
});
resetSalonFilters.addEventListener('click', () => {
  salonReasonFilter = null;
  salonEntryFilter = null;
  salonAgeFilter = null;
  salonAgeSelect.value = '';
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
for (const button of reasonSortButtons) button.addEventListener('click', handleReasonSort);
for (const button of ageSortButtons) button.addEventListener('click', handleAgeSort);
new ResizeObserver(drawChart).observe(chartFrame);
chart.addEventListener('scroll', hideTooltip);
refreshReport(true);
