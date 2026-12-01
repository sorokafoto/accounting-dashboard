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

  global.AccountingStatusCharts = {
    STATUS_LABELS,
    WINBACK_LABELS,
    statusLabel,
    aggregateBreakdown,
    sortBreakdownRows,
    fillBreakdownRows,
    flowBuckets,
    winbackBuckets,
    filterDaysByRange,
    observationBuckets,
    sumWinbacks,
    defaultFourCompletedWeeksMsk,
    axisCeiling,
    traceSegments,
    connectPeriodSwitch,
  };
})(typeof window !== 'undefined' ? window : globalThis);
