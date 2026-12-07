const moscowDay = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit',
});
const calendarDate = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric',
});
const shortDay = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'UTC', month: '2-digit', day: '2-digit',
});
const monthTitle = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'UTC', month: 'short', year: '2-digit',
});
const calendarMonth = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'UTC', month: 'long', year: 'numeric',
});
const moscowTimestamp = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow', dateStyle: 'short', timeStyle: 'short',
});
const countFormat = new Intl.NumberFormat('ru-RU');
const textOrder = new Intl.Collator('ru-RU', { numeric: true, sensitivity: 'base' });
const operationsPerPage = 25;
const rubFormat = new Intl.NumberFormat('ru-RU', {
  style: 'currency', currency: 'RUB', minimumFractionDigits: 0, maximumFractionDigits: 2,
});

function calendarDay(day) {
  return new Date(`${day}T00:00:00Z`);
}

function shiftDay(day, offset) {
  const date = calendarDay(day);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function shiftMonth(day, offset) {
  const [year, month] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 10);
}

function formatRub(minor) {
  return rubFormat.format(minor / 100);
}

export function sortCreditOperations(operations, column, ascending) {
  const direction = ascending ? 1 : -1;
  return [...operations].sort((left, right) => {
    const a = left[column];
    const b = right[column];
    const aMissing = a == null || a === '';
    const bMissing = b == null || b === '';
    if (aMissing || bMissing) return Number(aMissing) - Number(bMissing);

    if (column === 'processedAt') return direction * (Date.parse(a) - Date.parse(b));
    if (typeof a === 'string') return direction * textOrder.compare(a, b);
    return direction * (Number(a) - Number(b));
  });
}

export function balanceCreditsView(operations, snapshot, period) {
  const today = moscowDay.format(new Date(snapshot));
  const daily = period === 'days';
  const through = daily ? shiftDay(today, -1) : today;
  let from;
  if (daily) from = shiftDay(today, -28);
  else if (period === 'months') from = shiftMonth(today, -11);
  else from = operations.reduce((earliest, op) => op.day < earliest ? op.day : earliest, today);

  const selected = operations.filter(op => op.day >= from && op.day <= through);
  const amounts = new Map();
  let total = 0;
  const salons = new Set();
  for (const operation of selected) {
    const key = daily ? operation.day : operation.day.slice(0, 7) + '-01';
    amounts.set(key, (amounts.get(key) ?? 0) + operation.amountMinor);
    total += operation.amountMinor;
    if (operation.organizationId) salons.add(operation.organizationId);
  }

  const points = [];
  const firstPoint = daily ? from : shiftMonth(from, 0);
  const advance = daily ? shiftDay : shiftMonth;
  for (let day = firstPoint; day <= through; day = advance(day, 1)) {
    points.push({ day, amountMinor: amounts.get(day) ?? 0 });
  }
  return {
    from, through, daily, points,
    operations: selected,
    salons: salons.size,
    total,
  };
}

function mount() {
  const el = id => document.getElementById(id);
  const runtime = window.DashboardRuntime;
  const { axisCeiling, traceSegments, connectPeriodSwitch } = window.AccountingStatusCharts;
  const refresh = el('refresh');
  const status = el('refresh-status');
  const report = el('credits-report');
  const chart = el('credits-chart');
  const frame = el('credits-chart-frame');
  const canvas = el('credits-chart-canvas');
  const chartPoints = el('credits-points');
  const detail = el('credits-chart-detail');
  const tooltip = el('credits-chart-tooltip');
  const sortButtons = Array.from(document.querySelectorAll('[data-credits-sort]'));
  let current;
  let period = 'days';
  let visibleOperations = [];
  let currentPage = 1;
  let sortColumn = 'processedAt';
  let sortAscending = false;
  let trend = [];
  let selectedPoint = -1;
  let hoveredPoint = -1;

  function drawTrend() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!trend.length || !width || !height) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    const density = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
    context.scale(density, density);

    const styles = getComputedStyle(frame);
    const color = token => styles.getPropertyValue(token).trim();
    const left = chartPoints.offsetLeft;
    const right = left + chartPoints.clientWidth;
    const step = (right - left) / trend.length;
    const top = 25;
    const bottom = height - 24;
    const amounts = trend.map(point => point.amountMinor);
    const upper = axisCeiling(Math.max(0, ...amounts));
    const minimum = Math.min(0, ...amounts);
    const lower = minimum < 0 ? -axisCeiling(-minimum) : 0;
    const y = amount => bottom - (amount - lower) / (upper - lower) * (bottom - top);
    const points = trend.map((point, index) => ({ x: left + (index + 0.5) * step, y: y(point.amountMinor) }));
    const active = hoveredPoint >= 0 ? hoveredPoint : selectedPoint;
    if (active >= 0) {
      context.fillStyle = color('--pending');
      context.fillRect(left + active * step, top, step, bottom - top);
    }

    context.font = `12px ${styles.fontFamily}`;
    context.textBaseline = 'middle';
    context.textAlign = 'right';
    context.strokeStyle = color('--rule');
    context.fillStyle = color('--muted');
    const ticks = lower < 0 ? [lower, lower / 2, 0, upper / 2, upper] : [0, upper / 4, upper / 2, upper * 3 / 4, upper];
    for (const amount of ticks) {
      context.beginPath();
      context.moveTo(left, y(amount));
      context.lineTo(right, y(amount));
      context.stroke();
      context.fillText(formatRub(amount), left - 8, y(amount));
    }

    traceSegments(context, points, y(0), color('--chart-line'));
    const labelStep = Math.max(1, Math.ceil(48 / step));
    const last = points.length - 1;
    context.textAlign = 'center';
    points.forEach((point, index) => {
      context.fillStyle = color('--chart-line');
      context.beginPath();
      context.arc(point.x, point.y, index === active ? 4 : 2, 0, 2 * Math.PI);
      context.fill();
      if (index === last || (index % labelStep === 0 && last - index >= labelStep)) {
        context.fillStyle = color('--muted');
        context.fillText(trend[index].tick, point.x, height - 10);
      }
    });
  }

  function hideTooltip() {
    hoveredPoint = -1;
    tooltip.hidden = true;
    drawTrend();
  }

  function showTooltip(button, point, index) {
    hoveredPoint = index;
    el('credits-tooltip-period').textContent = point.label;
    el('credits-tooltip-amount').textContent = point.amount;
    tooltip.hidden = false;
    const center = chartPoints.offsetLeft + button.offsetLeft + button.offsetWidth / 2;
    const min = chart.scrollLeft + 6;
    const max = chart.scrollLeft + chart.clientWidth - tooltip.offsetWidth - 6;
    tooltip.style.left = `${Math.max(min, Math.min(center - tooltip.offsetWidth / 2, max))}px`;
    drawTrend();
  }

  function renderTrend({ points, daily, operations }) {
    const hasOperations = operations.length > 0;
    el('credits-trend').hidden = !hasOperations;
    el('credits-partial-month').hidden = daily;
    trend = hasOperations ? points.map((point, index) => {
      const date = calendarDay(point.day);
      const partial = !daily && index === points.length - 1 ? '*' : '';
      return {
        amountMinor: point.amountMinor,
        amount: formatRub(point.amountMinor),
        label: (daily ? calendarDate : calendarMonth).format(date) + partial,
        tick: (daily ? shortDay : monthTitle).format(date).replace(/\s*г\.$/, '') + partial,
      };
    }) : [];
    hoveredPoint = -1;
    tooltip.hidden = true;
    selectedPoint = trend.findLastIndex(point => point.amountMinor !== 0);
    if (selectedPoint < 0) selectedPoint = trend.length - 1;
    frame.style.minWidth = `${Math.max(320, trend.length * (daily ? 24 : 55) + 100)}px`;
    chart.scrollLeft = 0;

    const buttons = trend.map((point, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'week';
      const label = `${point.label} · ${point.amount}`;
      button.setAttribute('aria-label', label);
      button.setAttribute('aria-pressed', String(index === selectedPoint));
      button.addEventListener('mouseenter', () => showTooltip(button, point, index));
      button.addEventListener('mouseleave', hideTooltip);
      button.addEventListener('focus', () => showTooltip(button, point, index));
      button.addEventListener('blur', hideTooltip);
      button.addEventListener('click', () => {
        chartPoints.children[selectedPoint]?.setAttribute('aria-pressed', 'false');
        selectedPoint = index;
        button.setAttribute('aria-pressed', 'true');
        detail.textContent = label;
        drawTrend();
      });
      return button;
    });
    chartPoints.replaceChildren(...buttons);
    detail.textContent = buttons[selectedPoint]?.getAttribute('aria-label') ?? '';
    drawTrend();
  }

  function renderTable() {
    const operations = sortCreditOperations(visibleOperations, sortColumn, sortAscending);
    runtime.setTableSort(sortButtons, sortButtons.find(button => button.dataset.creditsSort === sortColumn), sortAscending);
    const count = el('credits-table-count');
    count.hidden = operations.length === 0;
    count.textContent = `Операций за период — ${countFormat.format(operations.length)}`;
    el('credits-empty').hidden = operations.length > 0;
    el('credits-table-scroll').hidden = operations.length === 0;
    const { page, start, end } = runtime.renderTablePage(operations.length, currentPage, operationsPerPage, 'credits');
    currentPage = page;
    el('credits-rows').replaceChildren(...operations.slice(start, end).map(operation => {
      const row = document.createElement('tr');
      const date = document.createElement('th');
      date.scope = 'row';
      const time = document.createElement('time');
      time.dateTime = operation.processedAt;
      time.textContent = moscowTimestamp.format(new Date(operation.processedAt));
      date.append(time);
      row.append(date);
      row.insertCell().textContent = operation.salon || 'Салон не указан';
      const amount = row.insertCell();
      amount.className = 'num-cell';
      amount.textContent = formatRub(operation.amountMinor);
      row.insertCell().textContent = operation.comment || '—';
      return row;
    }));
  }

  function render() {
    const data = current?.balanceCredits;
    const hasData = Array.isArray(data?.operations);
    el('credits-no-data').hidden = hasData;
    report.hidden = !hasData;
    if (!hasData) return;

    const view = balanceCreditsView(data.operations, current.snapshot, period);
    el('credits-range').textContent = calendarDate.formatRange(calendarDay(view.from), calendarDay(view.through)) + ' · МСК';
    el('credits-total').textContent = formatRub(view.total);
    el('credits-count').textContent = countFormat.format(view.operations.length);
    el('credits-salons').textContent = countFormat.format(view.salons);
    renderTrend(view);
    visibleOperations = view.operations;
    renderTable();
  }

  async function load(preferCache = false) {
    refresh.disabled = true;
    status.removeAttribute('data-error');
    status.textContent = preferCache ? 'Загружаю срез…' : 'Запрашиваю данные…';
    try {
      const { data, updated } = await runtime.loadSnapshot('balance-credits', { preferCache });
      current = data;
      if (data?.snapshot) {
        const stamp = el('credits-snapshot');
        stamp.dateTime = data.snapshot;
        stamp.textContent = runtime.formatDataAsOf(new Date(data.snapshot));
      }
      render();
      status.textContent = updated ? 'Срез обновлён' : '';
      if (runtime.isStatic()) runtime.showStaticStamp(data);
    } catch {
      runtime.showSnapshotError(status, !report.hidden);
    } finally {
      refresh.disabled = false;
    }
  }

  connectPeriodSwitch('credits-period', nextPeriod => {
    period = nextPeriod;
    currentPage = 1;
    render();
  });
  for (const button of sortButtons) {
    button.addEventListener('click', () => {
      const column = button.dataset.creditsSort;
      sortAscending = column === sortColumn ? !sortAscending : column === 'salon' || column === 'comment';
      sortColumn = column;
      currentPage = 1;
      renderTable();
    });
  }
  el('credits-prev').addEventListener('click', () => {
    currentPage -= 1;
    renderTable();
  });
  el('credits-next').addEventListener('click', () => {
    currentPage += 1;
    renderTable();
  });
  refresh.addEventListener('click', () => load());
  new ResizeObserver(drawTrend).observe(frame);
  window.addEventListener('dashboard:themechange', drawTrend);
  chart.addEventListener('scroll', hideTooltip);
  runtime.prepareStaticUi();
  load(true);
}

if (typeof document !== 'undefined') mount();
