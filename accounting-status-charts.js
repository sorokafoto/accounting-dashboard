'use strict';

/**
 * Shared helpers for status flow tornado and winback combo charts.
 */
(function (global) {
  /** Канон подписей статуса в таблицах потоков и очередей: slug как есть. */
  const STATUS_LABELS = {
    created: 'Создание',
    active: 'active',
    payment_error: 'payment_error',
    sync_failed: 'sync_failed',
    disabled: 'disabled',
    trial: 'trial',
    missing_journal: 'Неизвестен',
    unknown: 'Неизвестен',
  };

  const WINBACK_LABELS = {
    day: { bar: 'За день', period: 'За день' },
    week: { bar: 'За неделю', period: 'За неделю' },
    month: { bar: 'За месяц', period: 'За месяц' },
  };

  function statusLabel(status) {
    return Object.hasOwn(STATUS_LABELS, status) ? STATUS_LABELS[status] : status || '—';
  }

  function aggregateBreakdown(parts) {
    const totals = new Map();
    for (const part of parts || []) {
      const status = part.status ?? 'unknown';
      totals.set(status, (totals.get(status) || 0) + Number(part.count || 0));
    }
    return Array.from(totals.entries(), ([status, count]) => ({ status, count }))
      .sort((a, b) => b.count - a.count || String(a.status).localeCompare(String(b.status)));
  }

  const integer = new Intl.NumberFormat('ru-RU');

  const breakdownCollator = new Intl.Collator('ru-RU', { numeric: true, sensitivity: 'base' });

  function sortBreakdownRows(rows, {
    column = 'count',
    ascending = false,
    labelFor = row => statusLabel(row.status),
  } = {}) {
    const direction = ascending ? 1 : -1;
    return [...(rows || [])].sort((left, right) => {
      const leftLabel = String(labelFor(left) ?? '');
      const rightLabel = String(labelFor(right) ?? '');
      let cmp = 0;
      if (column === 'label') {
        cmp = breakdownCollator.compare(leftLabel, rightLabel);
      } else {
        cmp = Number(left.count || 0) - Number(right.count || 0);
      }
      if (cmp === 0) {
        cmp = breakdownCollator.compare(leftLabel, rightLabel);
        if (cmp === 0) cmp = Number(right.count || 0) - Number(left.count || 0);
        return cmp;
      }
      return cmp * direction;
    });
  }

  function fillBreakdownRows(tbody, rows, total, labelFor = row => statusLabel(row.status)) {
    if (!tbody) return;
    if (!rows.length || !total) {
      const row = document.createElement('tr');
      const cell = row.insertCell();
      cell.colSpan = 3;
      cell.className = 'table-empty';
      cell.textContent = total ? 'Нет разбивки по статусам.' : 'Нет переходов за выбранный период.';
      tbody.replaceChildren(row);
      return;
    }

    function breakdownRow(label, count, share) {
      const row = document.createElement('tr');
      const heading = document.createElement('th');
      heading.scope = 'row';
      heading.append(label);
      row.append(heading);
      row.insertCell().textContent = integer.format(count);
      row.insertCell().textContent = share;
      return row;
    }

    const items = rows.map(row => breakdownRow(labelFor(row), row.count, global.DashboardRuntime.formatShare(row.count, total)));
    const totalRow = breakdownRow('Всего', total, global.DashboardRuntime.formatShare(total, total));
    totalRow.className = 'table-total';
    tbody.replaceChildren(...items, totalRow);
  }

  /**
   * Разбивка потоков с кликабельным числом (фильтр списков салонов).
   * onSelect(side, status|null) — повторный клик по выбранному сбрасывает фильтр.
   */
  function fillClickableBreakdownRows(tbody, rows, total, {
    side,
    selected = { side: null, status: null },
    onSelect,
    labelFor = row => statusLabel(row.status),
  } = {}) {
    if (!tbody) return;
    if (!rows.length || !total) {
      const row = document.createElement('tr');
      const cell = row.insertCell();
      cell.colSpan = 3;
      cell.className = 'table-empty';
      cell.textContent = total ? 'Нет разбивки по статусам.' : 'Нет переходов за выбранный период.';
      tbody.replaceChildren(row);
      return;
    }
    const items = rows.map(row => {
      const tr = document.createElement('tr');
      tr.className = 'table-action-row';
      if (selected.side === side && selected.status === row.status) {
        tr.dataset.selected = 'true';
      }
      const heading = document.createElement('th');
      heading.scope = 'row';
      heading.textContent = labelFor(row);
      const count = document.createElement('td');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'row-action';
      button.textContent = integer.format(row.count);
      button.setAttribute('aria-label', `${integer.format(row.count)}. Показать салоны`);
      button.addEventListener('click', () => {
        if (typeof onSelect !== 'function') return;
        if (selected.side === side && selected.status === row.status) onSelect(null, null);
        else onSelect(side, row.status);
      });
      count.append(button);
      const share = document.createElement('td');
      share.textContent = global.DashboardRuntime.formatShare(row.count, total);
      tr.append(heading, count, share);
      return tr;
    });
    const totalRow = document.createElement('tr');
    totalRow.className = 'table-total';
    const totalHeading = document.createElement('th');
    totalHeading.scope = 'row';
    totalHeading.textContent = 'Всего';
    totalRow.append(totalHeading);
    totalRow.insertCell().textContent = integer.format(total);
    totalRow.insertCell().textContent = global.DashboardRuntime.formatShare(total, total);
    tbody.replaceChildren(...items, totalRow);
  }

  function transitionsForFlow(journalDays, flow) {
    if (!flow) return { entered: [], exited: [] };
    const days = (journalDays || []).filter(
      day => flow.days?.includes(day.day) || day.day === flow.key || day.week === flow.key,
    );
    return {
      entered: days.flatMap(day => day.enteredTransitions || []),
      exited: days.flatMap(day => day.exitedTransitions || []),
    };
  }

  function flowBuckets(days, period) {
    if (period === 'day') {
      return days.map(day => ({
        key: day.day,
        entered: day.entered,
        exited: day.exited,
        enteredFrom: day.enteredFrom || [],
        exitedTo: day.exitedTo || [],
        partial: day.partial,
        days: [day.day],
      }));
    }
    const weeks = new Map();
    for (const day of days) {
      const week = weeks.get(day.week) ?? {
        key: day.week, entered: 0, exited: 0, dayCount: 0, partial: false, parts: [], days: [],
      };
      week.entered += day.entered;
      week.exited += day.exited;
      week.dayCount++;
      week.partial ||= day.partial;
      week.parts.push(day);
      week.days.push(day.day);
      weeks.set(day.week, week);
    }
    return Array.from(weeks.values(), week => ({
      key: week.key,
      entered: week.entered,
      exited: week.exited,
      enteredFrom: aggregateBreakdown(week.parts.flatMap(day => day.enteredFrom || [])),
      exitedTo: aggregateBreakdown(week.parts.flatMap(day => day.exitedTo || [])),
      partial: week.partial || week.dayCount < 7,
      days: week.days,
    }));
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
        key, winbacks: 0, cumulative: 0, dayCount: 0, partial: false,
      };
      group.winbacks += day.winbacks;
      group.cumulative = day.cumulative;
      group.dayCount++;
      group.partial ||= day.partial;
      groups.set(key, group);
    }
    const buckets = Array.from(groups.values());
    const lastKey = buckets.at(-1)?.key;
    return buckets.map(group => ({
      ...group,
      current: group.key === lastKey,
      partial: group.partial || (period === 'week' ? group.dayCount < 7 : false),
    }));
  }

  function filterDaysByRange(days, fromDay, toDay, dayKey = 'day') {
    return (days ?? []).filter(row => {
      const day = row[dayKey];
      if (!day) return false;
      if (fromDay && day < fromDay) return false;
      if (toDay && day > toDay) return false;
      return true;
    });
  }

  function observationBuckets(observations, period, range, today = global.DashboardRuntime.moscowDateKey()) {
    if (!observations.length) return [];

    const { shiftDate, mondayOf } = global.DashboardRuntime;
    const first = observations[0].day;
    const last = observations.at(-1).day;
    const from = range.from && range.from > first ? range.from : first;
    const to = range.to && range.to < last ? range.to : last;
    if (from > to) return [];

    const monthOf = day => `${day.slice(0, 7)}-01`;
    const keyFor = { day: day => day, week: mondayOf, month: monthOf }[period];
    function nextKey(key) {
      if (period !== 'month') return shiftDate(key, period === 'week' ? 7 : 1);
      const date = new Date(`${key}T00:00:00Z`);
      date.setUTCMonth(date.getUTCMonth() + 1);
      return date.toISOString().slice(0, 10);
    }

    const latest = new Map();
    for (const entry of filterDaysByRange(observations, from, to)) {
      latest.set(keyFor(entry.day), entry);
    }

    const points = [];
    for (let key = keyFor(from); key <= to; key = nextKey(key)) {
      const entry = latest.get(key);
      const previous = points.at(-1)?.count;
      const end = shiftDate(nextKey(key), -1);
      points.push({
        [period]: key,
        from: key < from ? from : key,
        to: end > to ? to : end,
        count: entry?.count ?? null,
        snapshot: entry?.snapshot ?? null,
        delta: entry && previous != null ? entry.count - previous : null,
        current: key === keyFor(today),
      });
    }
    return points;
  }

  function sumWinbacks(days) {
    return (days ?? []).reduce((sum, day) => sum + Number(day.winbacks || 0), 0);
  }

  /** Last 4 completed ISO weeks (Mon–Sun) in Europe/Moscow, clipped to [minDay, maxDay]. */
  function defaultFourCompletedWeeksMsk(asOfIso, minDay, maxDay) {
    const asOf = asOfIso ? new Date(asOfIso) : new Date();
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Moscow',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const weekdayFmt = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Europe/Moscow',
      weekday: 'short',
    });

    function mskYmd(date) {
      return fmt.format(date);
    }

    function addUtcDays(ymd, delta) {
      const date = new Date(`${ymd}T12:00:00Z`);
      date.setUTCDate(date.getUTCDate() + delta);
      return mskYmd(date);
    }

    // Walk back from as-of MSK calendar day to find last completed Sunday.
    let cursor = mskYmd(asOf);
    // If today is not past a full week end, start from yesterday conceptually:
    // find most recent day that is Sunday in MSK and strictly before today.
    for (let i = 0; i < 14; i += 1) {
      const probe = addUtcDays(cursor, -i);
      const wd = weekdayFmt.format(new Date(`${probe}T12:00:00Z`));
      if (wd === 'Sun' && probe < mskYmd(asOf)) {
        cursor = probe;
        break;
      }
    }

    let to = cursor;
    let from = addUtcDays(to, -27); // 4 weeks = 28 days inclusive Mon..Sun ending on Sunday

    // Ensure from is Monday: Sunday - 27 days = Monday.
    if (minDay && from < minDay) from = minDay;
    if (maxDay && to > maxDay) to = maxDay;
    if (minDay && to < minDay) to = minDay;
    if (maxDay && from > maxDay) from = maxDay;
    if (from > to) {
      from = minDay || to;
      to = maxDay || from;
    }
    return { from, to };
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

  function connectPeriodSwitch(rootId, select) {
    const root = document.getElementById(rootId);
    if (!root) return;
    const options = root.querySelectorAll('[data-period]');
    for (const button of options) {
      button.addEventListener('click', () => {
        for (const option of options) option.setAttribute('aria-pressed', String(option === button));
        select(button.dataset.period);
      });
    }
  }

  const SECTION_BY_STATUS = {
    payment_error: 'paymentError',
    sync_failed: 'syncFailed',
    disabled: 'disabled',
  };

  const SUMMARY_BY_STATUS = {
    payment_error: 'payment_error',
    sync_failed: 'sync_failed',
    disabled: 'disabled',
  };

  /**
   * Канон графика «Динамика {status}»: доля / салоны / долг, дни / недели.
   * root — section[data-status-trend] с разметкой как на /payment-error.
   */
  function mountStatusTrend({ statusKey, root }) {
    if (!root || !SECTION_BY_STATUS[statusKey]) {
      throw new Error(`mountStatusTrend: неизвестный statusKey ${statusKey}`);
    }

    const integer = new Intl.NumberFormat('ru-RU');
    const signed = new Intl.NumberFormat('ru-RU', { signDisplay: 'exceptZero' });
    const decimal = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
    const exportDate = new Intl.DateTimeFormat('sv-SE', {
      year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Europe/Moscow',
    });
    const weekDay = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });

    const statusList = root.querySelector('.weeks');
    const chart = root.querySelector('.chart-scroll');
    const chartFrame = root.querySelector('.combo-frame');
    const canvas = root.querySelector('.combo-canvas');
    const tooltip = root.querySelector('.chart-tooltip');
    const tooltipWeek = root.querySelector('[data-trend-tooltip-week]');
    const tooltipCount = root.querySelector('[data-trend-tooltip-count]');
    const tooltipExtra = root.querySelector('[data-trend-tooltip-extra]');
    const debtLegend = root.querySelector('[data-trend-debt-legend]');
    const showOldDebt = Boolean(root.querySelector('.trend-line-old'));
    const chartEmpty = root.querySelector('[data-trend-empty]');
    const trendCaption = root.querySelector('[data-trend-caption]');
    const periodRoot = root.querySelector('[data-trend-period]');
    const metricRoot = root.querySelector('[data-trend-metric]');

    let selectedKey;
    let hoveredKey;
    let statusPoints = [];
    let statusPeriod = 'day';
    let statusMetric = 'share';
    let dailySamples = [];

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

    function shareWithCounts(count, denominator) {
      return denominator > 0
        ? `${integer.format(count)} / ${integer.format(denominator)} · ${global.DashboardRuntime.formatShare(count, denominator)}`
        : '—';
    }

    function exactSnapshots(points) {
      return new Map((points ?? []).filter(point => point.snapshot)
        .map(point => [point.snapshot, point]));
    }

    function oldDebtFromSalons(salons) {
      return (salons ?? []).reduce((sum, salon) => {
        const age = salon.daysInStatus ?? salon.ageDays;
        if (!(Number.isFinite(age) && age >= 7) || !(salon.debt > 0)) return sum;
        return sum + Number(salon.debt);
      }, 0);
    }

    function availableSamples(data, current) {
      const section = data[SECTION_BY_STATUS[statusKey]] ?? {};
      const active = exactSnapshots([...(data.active?.weeks ?? []), ...(data.active?.days ?? [])]);
      const debt = exactSnapshots([...(data.debt?.weeks ?? []), ...(data.debt?.days ?? [])]
        .filter(point => point.source === 'snapshot'));
      const debtByDay = new Map((data.debt?.days ?? [])
        .filter(point => point.day && point.byStatus)
        .map(point => [point.day, point]));
      const activeByDay = new Map([...(data.active?.days ?? [])]
        .filter(point => point.day && Number.isFinite(point.count))
        .map(point => [point.day, point.count]));
      const statusDays = [...(section.weeks ?? []), ...(section.days ?? [])]
        .filter(point => point.snapshot && Number.isFinite(point.count));
      const byDay = new Map(statusDays.map(point => {
        const day = point.day ?? exportDate.format(new Date(point.snapshot));
        const activeCount = active.get(point.snapshot)?.count ?? activeByDay.get(day);
        return [day, {
          day,
          snapshot: point.snapshot,
          source: point.source ?? 'snapshot',
          count: point.count,
          workingBase: Number.isFinite(activeCount) ? activeCount + point.count : null,
          debt: debt.get(point.snapshot)?.byStatus?.[statusKey]
            ?? debtByDay.get(day)?.byStatus?.[statusKey]
            ?? null,
        }];
      }));
      byDay.set(current.day, current);
      for (const sample of section.comparableDays ?? []) byDay.set(sample.day, sample);
      return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
    }

    function statusSeries() {
      if (!dailySamples.length) return [];
      const step = statusPeriod === 'week' ? 7 : 1;
      const limit = statusPeriod === 'week' ? 8 : 14;
      const bucket = day => (statusPeriod === 'week' ? mondayKey(day) : day);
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
      return Number.isFinite(point.count) && point.workingBase > 0
        ? 100 * point.count / point.workingBase
        : null;
    }

    function previousCalendarSample(point) {
      if (!point?.day) return null;
      const previous = calendarDate(point.day);
      previous.setUTCDate(previous.getUTCDate() - 1);
      const key = previous.toISOString().slice(0, 10);
      return dailySamples.find(sample => sample.day === key) ?? null;
    }

    function formatCountDelta(change) {
      return signed.format(change).replace('-', '−');
    }

    function formatDebtDelta(change) {
      const sign = change > 0 ? '+' : change < 0 ? '−' : '';
      return `${sign}${global.DashboardRuntime.formatDebt(Math.abs(change))}`;
    }

    function formatShareDelta(change) {
      const sign = change > 0 ? '+' : change < 0 ? '−' : '';
      return `${sign}${decimal.format(Math.abs(change))} п.п.`;
    }

    function statusTooltipLines(point) {
      const value = statusValue(point);
      if (value === null) return { primary: 'За этот период замера нет.', secondary: '' };
      const previous = previousCalendarSample(point);
      if (statusMetric === 'count') {
        const delta = previous && Number.isFinite(previous.count) ? value - previous.count : null;
        const suffix = Number.isFinite(delta) ? ` (${formatCountDelta(delta)})` : '';
        const note = point.source === 'journal' ? ' Восстановлено по истории статусов на конец суток МСК.' : '';
        return { primary: `В ${statusKey} · ${integer.format(value)}${suffix}`, secondary: note.trim() };
      }
      if (statusMetric === 'debt') {
        const debtDelta = previous && Number.isFinite(previous.debt) ? value - previous.debt : null;
        const debtSuffix = Number.isFinite(debtDelta) ? ` (${formatDebtDelta(debtDelta)})` : '';
        let secondary = '';
        if (showOldDebt && point.oldDebt != null) {
          const oldDelta = previous && Number.isFinite(previous.oldDebt)
            ? point.oldDebt - previous.oldDebt : null;
          const oldSuffix = Number.isFinite(oldDelta) ? ` (${formatDebtDelta(oldDelta)})` : '';
          secondary = `Долг старше семи дней · ${global.DashboardRuntime.formatDebt(point.oldDebt)}${oldSuffix}`;
        }
        return { primary: `Весь долг · ${global.DashboardRuntime.formatDebt(value)}${debtSuffix}`, secondary };
      }
      const share = shareWithCounts(point.count, point.workingBase);
      const previousShare = previous && Number.isFinite(previous.count) && previous.workingBase > 0
        ? 100 * previous.count / previous.workingBase : null;
      const shareDelta = previousShare !== null ? value - previousShare : null;
      const suffix = Number.isFinite(shareDelta) ? ` (${formatShareDelta(shareDelta)})` : '';
      return { primary: `${share}${suffix}`, secondary: '' };
    }

    function describeStatus(point) {
      const { primary, secondary } = statusTooltipLines(point);
      return secondary ? `${primary}. ${secondary}` : primary;
    }

    function chartValueLabel(value) {
      if (statusMetric === 'share') return `${decimal.format(value)} %`;
      if (statusMetric === 'debt') return value ? `${decimal.format(value / 1000)} тыс.` : '0';
      return integer.format(value);
    }

    function labelOverlaps(box, other) {
      return box.left < other.right && box.right > other.left
        && box.top < other.bottom && box.bottom > other.top;
    }

    function seriesLabelBox(text, x, y, textWidth) {
      const width = textWidth + 6;
      const height = 15;
      return {
        left: x - width / 2, right: x + width / 2, top: y - height / 2, bottom: y + height / 2, text, x, y,
      };
    }

    function drawSeriesLabels(context, values, xAt, yAt, color, fontFamily, bounds, occupied) {
      context.font = `600 11px ${fontFamily}`;
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.lineJoin = 'round';
      const active = statusPoints.findIndex(point => point.key === (hoveredKey ?? selectedKey));
      const order = [];
      if (active >= 0) order.push(active);
      for (let index = values.length - 1; index >= 0; index -= 1) {
        if (index !== active) order.push(index);
      }
      const placed = [];
      for (const index of order) {
        const value = values[index];
        if (value === null) continue;
        const text = chartValueLabel(value);
        const textWidth = context.measureText(text).width;
        const cx = xAt(index);
        const cy = yAt(value);
        const box = [seriesLabelBox(text, cx, cy - 16, textWidth), seriesLabelBox(text, cx, cy + 16, textWidth)]
          .find(candidate => candidate.left >= bounds.left && candidate.right <= bounds.right
            && candidate.top >= bounds.top && candidate.bottom <= bounds.bottom
            && occupied.every(other => !labelOverlaps(candidate, other)));
        if (!box) continue;
        occupied.push(box);
        placed.push(box);
      }
      for (const box of placed) {
        context.lineWidth = 4;
        context.strokeStyle = bounds.halo;
        context.strokeText(box.text, box.x, box.y);
        context.fillStyle = color;
        context.fillText(box.text, box.x, box.y);
      }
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
      const older = statusMetric === 'debt' && showOldDebt
        ? statusPoints.map(point => point.oldDebt ?? null)
        : [];
      const ceiling = axisCeiling(Math.max(0, ...values.filter(v => v !== null), ...older.filter(v => v !== null), 1));
      const left = statusList.offsetLeft;
      const right = left + statusList.clientWidth;
      const step = (right - left) / statusPoints.length;
      const top = 18;
      const bottom = height - 26;
      const x = index => left + (index + 0.5) * step;
      const y = value => bottom - value / ceiling * (bottom - top);
      const activeIndex = statusPoints.findIndex(point => point.key === (hoveredKey ?? selectedKey));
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
      if (older.some(value => value !== null)) drawSeries(context, older, x, y, color('--decrease'), true);
      const occupied = [];
      for (const series of [values, older]) {
        series.forEach((value, index) => {
          if (value === null) return;
          const cx = x(index);
          const cy = y(value);
          occupied.push({ left: cx - 5, right: cx + 5, top: cy - 5, bottom: cy + 5 });
        });
      }
      const labelBounds = { left: 2, right: width - 2, top: 1, bottom: height - 20, halo: color('--surface') };
      drawSeriesLabels(context, values, x, y, color('--chart-line'), styles.fontFamily, labelBounds, occupied);
      if (older.some(value => value !== null)) {
        drawSeriesLabels(context, older, x, y, color('--decrease'), styles.fontFamily, labelBounds, occupied);
      }
      context.font = `12px ${styles.fontFamily}`;
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillStyle = color('--muted');
      statusPoints.forEach((point, index) => {
        context.fillText(weekDay.format(calendarDate(point.key)), x(index), height - 11);
      });
    }

    function showTooltip(control, point) {
      hoveredKey = point.key;
      const { primary, secondary } = statusTooltipLines(point);
      tooltipWeek.textContent = statusRange(point.key);
      tooltipCount.textContent = primary;
      tooltipExtra.textContent = secondary;
      tooltipExtra.hidden = !secondary;
      tooltip.hidden = false;
      const left = statusList.offsetLeft + control.offsetLeft + (control.offsetWidth - tooltip.offsetWidth) / 2;
      const min = chart.scrollLeft + 6;
      const max = Math.max(min, chart.scrollLeft + chart.clientWidth - tooltip.offsetWidth - 6);
      tooltip.style.left = `${Math.max(min, Math.min(left, max))}px`;
      drawChart();
    }

    function hideTooltip() {
      tooltip.hidden = true;
      hoveredKey = undefined;
      drawChart();
    }

    function selectPoint(point) {
      if (!point) return;
      selectedKey = point.key;
      for (const control of statusList.children) {
        control.setAttribute('aria-pressed', String(control.dataset.period === selectedKey));
      }
      drawChart();
    }

    function render() {
      statusPoints = statusSeries();
      const observed = statusPoints.filter(point => statusValue(point) !== null);
      chart.hidden = !observed.length;
      if (debtLegend) debtLegend.hidden = statusMetric !== 'debt' || chart.hidden;
      if (chartEmpty) chartEmpty.hidden = !chart.hidden;
      const metricCaption = {
        share: `Доля от салонов в active + ${statusKey}.`,
        count: `Количество салонов в ${statusKey}.`,
        debt: 'Сумма долга в рублях.',
      }[statusMetric];
      if (trendCaption) {
        trendCaption.textContent = statusPeriod === 'week'
          ? `${metricCaption} За неделю показан последний замер.`
          : metricCaption;
      }
      chartFrame.style.minWidth = `${Math.max(310, statusPoints.length * 43 + 80)}px`;
      tooltip.hidden = true;
      hoveredKey = undefined;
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
        control.addEventListener('click', () => selectPoint(point));
        return control;
      });
      statusList.replaceChildren(...buttons);
      selectPoint(statusPoints.find(point => point.key === selectedKey) ?? observed.at(-1) ?? statusPoints.at(-1));
    }

    function connectSwitch(container, attribute, onSelect) {
      if (!container) return;
      const buttons = container.querySelectorAll(`[data-${attribute}]`);
      for (const button of buttons) {
        button.addEventListener('click', () => {
          for (const option of buttons) option.setAttribute('aria-pressed', String(option === button));
          onSelect(button.dataset[attribute]);
          if (dailySamples.length) render();
        });
      }
    }

    connectSwitch(periodRoot, 'period', period => {
      if (statusPeriod !== period) selectedKey = undefined;
      statusPeriod = period;
    });
    connectSwitch(metricRoot, 'metric', metric => { statusMetric = metric; });

    new ResizeObserver(drawChart).observe(chartFrame);
    global.addEventListener('dashboard:themechange', drawChart);
    chart.addEventListener('scroll', hideTooltip);

    function setSnapshot(data) {
      const section = data[SECTION_BY_STATUS[statusKey]] ?? {};
      const summaryKey = SUMMARY_BY_STATUS[statusKey];
      const total = data.summary?.[summaryKey] ?? section.salons?.length ?? 0;
      const activeNow = data.summary?.active ?? 0;
      const debtNow = data.debt?.byStatus?.[statusKey]
        ?? (section.salons ?? []).reduce((sum, salon) => (salon.debt > 0 ? sum + Number(salon.debt) : sum), 0);
      const oldDebt = oldDebtFromSalons(section.salons);
      const snapshot = data.snapshot;
      const day = exportDate.format(new Date(snapshot));
      dailySamples = availableSamples(data, {
        day,
        snapshot,
        count: total,
        workingBase: activeNow + total,
        debt: debtNow,
        oldDebt,
      });
      render();
    }

    return { setSnapshot, redraw: drawChart };
  }

  global.AccountingStatusCharts = {
    STATUS_LABELS,
    WINBACK_LABELS,
    statusLabel,
    aggregateBreakdown,
    sortBreakdownRows,
    fillBreakdownRows,
    fillClickableBreakdownRows,
    transitionsForFlow,
    flowBuckets,
    winbackBuckets,
    filterDaysByRange,
    observationBuckets,
    sumWinbacks,
    defaultFourCompletedWeeksMsk,
    axisCeiling,
    traceSegments,
    connectPeriodSwitch,
    mountStatusTrend,
  };
})(typeof window !== 'undefined' ? window : globalThis);
