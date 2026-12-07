'use strict';

const { csvCell } = DashboardRuntime;

const {
  statusLabel: originLabel, flowBuckets, sortBreakdownRows, fillClickableBreakdownRows,
  transitionsForFlow, mountStatusTrend,
} = AccountingStatusCharts;

const refresh = document.getElementById('refresh');
const refreshStatus = document.getElementById('refresh-status');
const report = document.getElementById('report');
const statusTrend = mountStatusTrend({
  statusKey: 'sync_failed',
  root: document.querySelector('[data-status-trend]'),
});
const agingRows = document.getElementById('aging-rows');
const crmRows = document.getElementById('crm-rows');
const originRows = document.getElementById('origin-rows');
const mixSortButtons = Array.from(document.querySelectorAll('[data-mix-sort]'));
const mixTargets = { aging: agingRows, crm: crmRows, origins: originRows };
const mixSortState = {
  aging: { column: 'label', ascending: true },
  crm: { column: 'salons', ascending: false },
  origins: { column: 'salons', ascending: false },
};
let mixSnapshot = { total: 0, aging: [], crm: [], origins: [] };
const outcomeRows = document.getElementById('outcome-rows');
const outcomeSortButtons = Array.from(document.querySelectorAll('[data-outcome-sort]'));
const salonRows = document.getElementById('salon-rows');
const downloadSalons = document.getElementById('download-salons');
const salonSortButtons = Array.from(document.querySelectorAll('[data-salon-sort]'));
const salonPrev = document.getElementById('salon-prev');
const salonNext = document.getElementById('salon-next');
const salonsPerPage = 25;
const flowGrid = document.getElementById('flow-grid');
const flowScroll = document.getElementById('flows-scroll');
const transitionMix = document.getElementById('transition-mix');
const transitionEmpty = document.getElementById('transition-empty');
const transitionLists = document.getElementById('transition-lists');
const transitionFilterNote = document.getElementById('transition-filter-note');
const enteredFromRows = document.getElementById('entered-from-rows');
const exitedToRows = document.getElementById('exited-to-rows');
const enteredTransitionRows = document.getElementById('entered-transition-rows');
const exitedTransitionRows = document.getElementById('exited-transition-rows');
const flowSortButtons = Array.from(document.querySelectorAll('[data-flow-sort]'));
const transitionSortButtons = Array.from(document.querySelectorAll('[data-transition-sort]'));
const flowSortState = {
  entered: { column: 'count', ascending: false },
  exited: { column: 'count', ascending: false },
};
const transitionSortState = {
  entered: { column: 'name', ascending: true },
  exited: { column: 'name', ascending: true },
};
let transitionFilter = { side: null, status: null };
const integer = new Intl.NumberFormat('ru-RU');
const salonCollator = new Intl.Collator('ru-RU', { numeric: true, sensitivity: 'base' });
const signed = new Intl.NumberFormat('ru-RU', { signDisplay: 'exceptZero' });
const percent = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const decimal = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });

const exportDate = new Intl.DateTimeFormat('sv-SE', {
  year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Europe/Moscow',
});
const weekDay = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
const agingLabels = new Map([
  ['0-2', '0–2 дня'],
  ['3-7', '3–7 дней'],
  ['8+', '8+ дней'],
  ['unknown', 'Дата неизвестна'],
]);
const phoneSources = new Map([
  ['lead_main', 'Основной контакт (ОП)'],
  ['organization', 'Общий телефон салона'],
]);
let journalDays = [];
let flowPeriod = 'day';
let selectedFlow;
let salonSnapshot;
let salonSortColumn = 'daysInStatus';
let salonSortAscending = false;
let salonPage = 1;
let outcomeSnapshot = [];
let outcomeSortColumn = 'episodes';
let outcomeSortAscending = false;

function formatChange(change) {
  return change === null ? '—' : signed.format(change).replace('-', '−');
}

function weekRange(week) {
  const start = new Date(`${week.week}T00:00:00Z`);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6);
  return `${weekDay.format(start)}–${weekDay.format(end)}${week.current ? ' (текущая неделя)' : ''}`;
}

function updateFlowSortIndicators() {
  for (const table of ['entered', 'exited']) {
    const buttons = flowSortButtons.filter(button => button.dataset.flowTable === table);
    const active = buttons.find(button => button.dataset.flowSort === flowSortState[table].column);
    DashboardRuntime.setTableSort(buttons, active, flowSortState[table].ascending);
  }
}

function onTransitionFilterSelect(side, status) {
  transitionFilter = side && status ? { side, status } : { side: null, status: null };
  if (side && status) transitionLists.open = true;
  const periods = flowBuckets(journalDays, flowPeriod);
  const selected = periods.find(flow => flow.key === selectedFlow) ?? periods.at(-1);
  if (selected) renderTransitionBreakdown(selected);
}

function sortTransitionRows(rows, state) {
  const direction = state.ascending ? 1 : -1;
  return [...rows].sort((left, right) => {
    let cmp = 0;
    if (state.column === 'day') cmp = String(left.day || '').localeCompare(String(right.day || ''));
    else if (state.column === 'crm') {
      cmp = salonCollator.compare(String(left.crm ?? ''), String(right.crm ?? ''));
      if (cmp === 0) cmp = salonCollator.compare(String(left.crmId ?? ''), String(right.crmId ?? ''));
    } else if (state.column === 'peerStatus' || state.column === 'currentStatus') {
      cmp = salonCollator.compare(originLabel(left[state.column]), originLabel(right[state.column]));
    } else {
      cmp = salonCollator.compare(salonName(left), salonName(right));
    }
    if (cmp === 0) cmp = String(left.organizationId || '').localeCompare(String(right.organizationId || ''));
    return cmp * direction;
  });
}

function renderTransitionSalonRows(tbody, rows, list) {
  if (!tbody) return;
  if (!rows.length) {
    const row = document.createElement('tr');
    const cell = row.insertCell();
    cell.colSpan = 8;
    cell.className = 'table-empty';
    cell.textContent = 'Нет переходов в этом списке.';
    tbody.replaceChildren(row);
    return;
  }
  const sorted = sortTransitionRows(rows, transitionSortState[list]);
  const buttons = transitionSortButtons.filter(button => button.dataset.transitionList === list);
  const active = buttons.find(button => button.dataset.transitionSort === transitionSortState[list].column);
  DashboardRuntime.setTableSort(buttons, active, transitionSortState[list].ascending);
  const fragment = document.createDocumentFragment();
  for (const salon of sorted) {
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
    const day = document.createElement('td');
    day.textContent = salon.day ? weekDay.format(new Date(`${salon.day}T00:00:00Z`)) : '—';
    const peer = document.createElement('td');
    peer.textContent = originLabel(salon.peerStatus);
    const current = document.createElement('td');
    current.textContent = originLabel(salon.currentStatus);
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
    const organizationId = document.createElement('td');
    organizationId.className = 'org-id';
    organizationId.textContent = salon.organizationId ?? '—';
    row.append(name, crm, day, peer, current, contact, phone, organizationId);
    fragment.append(row);
  }
  tbody.replaceChildren(fragment);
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
  fillClickableBreakdownRows(
    enteredFromRows,
    sortBreakdownRows(enteredFrom, flowSortState.entered),
    entered,
    { side: 'entered', selected: transitionFilter, onSelect: onTransitionFilterSelect },
  );
  fillClickableBreakdownRows(
    exitedToRows,
    sortBreakdownRows(exitedTo, flowSortState.exited),
    exited,
    { side: 'exited', selected: transitionFilter, onSelect: onTransitionFilterSelect },
  );
  updateFlowSortIndicators();

  const lists = transitionsForFlow(journalDays, flow);
  let enteredRows = lists.entered;
  let exitedRows = lists.exited;
  if (transitionFilter.side === 'entered' && transitionFilter.status) {
    enteredRows = enteredRows.filter(row => row.peerStatus === transitionFilter.status);
  } else if (transitionFilter.side === 'exited' && transitionFilter.status) {
    exitedRows = exitedRows.filter(row => row.peerStatus === transitionFilter.status);
  }
  transitionLists.hidden = !hasData;
  if (transitionFilter.side && transitionFilter.status) {
    const sideLabel = transitionFilter.side === 'entered' ? 'вошли из' : 'ушли в';
    transitionFilterNote.hidden = false;
    transitionFilterNote.textContent = `Показаны только переходы: ${sideLabel} ${originLabel(transitionFilter.status)}. Ещё раз нажмите число, чтобы сбросить.`;
  } else {
    transitionFilterNote.hidden = true;
    transitionFilterNote.textContent = '';
  }
  document.getElementById('transition-lists-summary').textContent =
    `Салоны за выбранный период · вошли ${integer.format(enteredRows.length)}, вышли ${integer.format(exitedRows.length)}`;
  document.getElementById('entered-list-title').textContent = `Кто вошёл · ${integer.format(enteredRows.length)}`;
  document.getElementById('exited-list-title').textContent = `Кто вышел · ${integer.format(exitedRows.length)}`;
  renderTransitionSalonRows(enteredTransitionRows, enteredRows, 'entered');
  renderTransitionSalonRows(exitedTransitionRows, exitedRows, 'exited');
}

function handleFlowSort(event) {
  const table = event.currentTarget.dataset.flowTable;
  const column = event.currentTarget.dataset.flowSort;
  const state = flowSortState[table];
  if (!state) return;
  state.ascending = column === state.column ? !state.ascending : column === 'label';
  state.column = column;
  const periods = flowBuckets(journalDays, flowPeriod);
  const selected = periods.find(flow => flow.key === selectedFlow) ?? periods.at(-1);
  if (selected) renderTransitionBreakdown(selected);
}

function handleTransitionSort(event) {
  const list = event.currentTarget.dataset.transitionList;
  const column = event.currentTarget.dataset.transitionSort;
  const state = transitionSortState[list];
  if (!state) return;
  state.ascending = column === state.column ? !state.ascending : column === 'name';
  state.column = column;
  const periods = flowBuckets(journalDays, flowPeriod);
  const selected = periods.find(flow => flow.key === selectedFlow) ?? periods.at(-1);
  if (selected) renderTransitionBreakdown(selected);
}

function describeFlow(flow) {
  const label = flowPeriod === 'week' ? weekRange({ week: flow.key }) : weekDay.format(new Date(`${flow.key}T00:00:00Z`));
  const partial = flow.partial ? (flowPeriod === 'week' ? ' (неполная неделя)' : ' (неполный день)') : '';
  return `${label}${partial} · Восстановлений ${integer.format(flow.exited)} · Новых сбоев ${integer.format(flow.entered)} · Дельта ${formatChange(flow.entered - flow.exited)}`;
}

function selectFlow(flow) {
  selectedFlow = flow.key;
  transitionFilter = { side: null, status: null };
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
    transitionLists.hidden = true;
    transitionFilterNote.hidden = true;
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

connectPeriodSwitch('flow-period', period => {
  flowPeriod = period;
  renderFlows();
});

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

function formatMedianDays(value) {
  if (value === null || value === undefined) return '—';
  return Number.isInteger(value) ? integer.format(value) : decimal.format(value);
}

function mixLabelRank(table, row) {
  if (table === 'aging') {
    const keys = [...agingLabels.keys()];
    const index = keys.indexOf(row.key);
    return index === -1 ? keys.length : index;
  }
  return row.label;
}

function sortMixRows(table, rows) {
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
    } else {
      cmp = left.salons - right.salons;
    }
    if (cmp === 0) cmp = salonCollator.compare(left.label, right.label);
    return cmp * direction;
  });
}

function renderShareTable(table, rows, total) {
  const target = mixTargets[table];
  const buttons = mixSortButtons.filter(button => button.dataset.mixTable === table);
  const active = buttons.find(button => button.dataset.mixSort === mixSortState[table].column);
  DashboardRuntime.setTableSort(buttons, active, mixSortState[table].ascending);
  const items = sortMixRows(table, rows).map(row => {
    const item = document.createElement('tr');
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = row.label;
    const count = document.createElement('td');
    count.textContent = integer.format(row.salons);
    const share = document.createElement('td');
    share.textContent = DashboardRuntime.formatShare(row.salons, total);
    item.append(name, count, share);
    return item;
  });
  target.replaceChildren(...items);
}

function renderMix(syncFailed, total) {
  document.getElementById('mix-grid').hidden = total === 0;
  document.getElementById('mix-empty').hidden = total > 0;
  mixSnapshot = {
    total,
    aging: (syncFailed.aging ?? []).map(row => ({
      key: row.bucket, label: agingLabel(row.bucket), salons: row.salons,
    })),
    crm: (syncFailed.crm ?? []).map(row => ({
      key: row.crm, label: row.crm, salons: row.salons,
    })),
    origins: (syncFailed.origins ?? []).map(row => ({
      key: row.origin, label: originLabel(row.origin), salons: row.salons,
    })),
  };
  for (const table of Object.keys(mixTargets)) {
    renderShareTable(table, mixSnapshot[table], total);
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
  renderShareTable(table, mixSnapshot[table] ?? [], mixSnapshot.total);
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
    mid.textContent = '→ sync_failed →';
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
    daysInStatus: salon => salon.daysInStatus,
    enteredFrom: salon => originLabel(salon.enteredFrom),
  }[salonSortColumn];
  const direction = salonSortAscending ? 1 : -1;
  return salons.map(salon => ({ salon, key: value(salon) })).sort((left, right) => {
    if (left.key === right.key) {
      if (salonSortColumn === 'daysInStatus') {
        return salonCollator.compare(left.salon.crm ?? '', right.salon.crm ?? '')
          || salonCollator.compare(salonName(left.salon), salonName(right.salon));
      }
      return 0;
    }
    if (left.key === null || left.key === '') return 1;
    if (right.key === null || right.key === '') return -1;
    const difference = salonSortColumn === 'daysInStatus'
      ? left.key - right.key : salonCollator.compare(left.key, right.key);
    return difference * direction;
  }).map(({ salon }) => salon);
}

function renderSalons() {
  const { salons } = salonSnapshot;
  const { page, start, end } = DashboardRuntime.renderSalonPage(salons.length, salonPage, salonsPerPage);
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
    const days = document.createElement('td');
    days.className = 'num-cell';
    days.textContent = DashboardRuntime.formatCount(salon.daysInStatus);
    const origin = document.createElement('td');
    origin.textContent = originLabel(salon.enteredFrom);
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
    const address = DashboardRuntime.createSalonAddressCell(salon.address);
    const organizationId = document.createElement('td');
    organizationId.className = 'org-id';
    organizationId.textContent = salon.organizationId ?? '—';
    row.append(name, crm, days, origin, contact, phone, address, organizationId);
    rows.append(row);
  }
  salonRows.replaceChildren(rows);
}

function handleSalonSort(event) {
  const column = event.currentTarget.dataset.salonSort;
  salonSortAscending = column === salonSortColumn ? !salonSortAscending : column !== 'daysInStatus';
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
  const { salons, date } = salonSnapshot;
  const headers = [
    'Салон', 'Город', 'CRM', 'CRM id', 'Дней в статусе', 'Откуда вошли',
    'Контактное лицо', 'Телефон', 'Источник телефона', 'Адрес', 'organization_id',
  ];
  const lines = [headers.map(header => csvCell(header)).join(';')];
  for (const salon of sortedSalons(salons)) {
    lines.push([
      csvCell(salonName(salon)), csvCell(salon.city), csvCell(salon.crm), csvCell(salon.crmId, true),
      csvCell(salon.daysInStatus), csvCell(originLabel(salon.enteredFrom)),
      csvCell(salon.contactName), csvCell(formatSalonPhone(salon.phone).label, true),
      csvCell(phoneSources.get(salon.phoneSource)), csvCell(salon.address), csvCell(salon.organizationId),
    ].join(';'));
  }
  DashboardRuntime.downloadCsv(lines, `sync-failed-${exportDate.format(date)}.csv`);
}

function displayReport(data) {
  const { snapshot, summary, syncFailed } = data;
  const date = new Date(snapshot);
  const time = document.getElementById('snapshot');
  time.dateTime = date.toISOString();
  time.textContent = DashboardRuntime.formatDataAsOf(date);
  const total = summary.sync_failed;
  document.getElementById('current-count').textContent = integer.format(total);
  document.getElementById('aged-count').textContent = integer.format(syncFailed.aged8Plus ?? 0);
  document.getElementById('median-days').textContent = formatMedianDays(syncFailed.medianDays);
  report.hidden = false;
  statusTrend.setSnapshot(data);
  journalDays = syncFailed.journalDays ?? [];
  renderFlows();
  renderMix(syncFailed, total);
  renderOutcomes(syncFailed.outcomes);
  salonSnapshot = { salons: syncFailed.salons, date };
  renderSalons();
}

async function refreshReport(useCache = false) {
  refresh.disabled = true;
  refreshStatus.removeAttribute('data-error');
  refreshStatus.textContent = useCache ? 'Загружаю срез…' : 'Запрашиваю данные…';
  try {
    const { data, updated } = await DashboardRuntime.loadSnapshot('sync-failed', { preferCache: useCache });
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
for (const button of mixSortButtons) button.addEventListener('click', handleMixSort);
for (const button of flowSortButtons) button.addEventListener('click', handleFlowSort);
for (const button of transitionSortButtons) button.addEventListener('click', handleTransitionSort);
refreshReport(true);
