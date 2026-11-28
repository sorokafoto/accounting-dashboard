'use strict';

/**
 * Deep-link selection for /disabled queue.
 * organization_id is UUID string; large sets go through sessionStorage.
 */
(function (global) {
  const STORAGE_KEY = 'disabled-queue-orgs';
  const QUERY_ORG_LIMIT = 200;

  function normalizeOrgId(value) {
    if (value == null) return null;
    const id = String(value).trim();
    return id || null;
  }

  function uniqueOrgIds(values) {
    const seen = new Set();
    const ids = [];
    for (const value of values ?? []) {
      const id = normalizeOrgId(value);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
    return ids;
  }

  function storageKey(selection) {
    return selection === 'session' ? STORAGE_KEY : `${STORAGE_KEY}:${selection}`;
  }

  function readStoredOrgIds(selection = 'session') {
    try {
      const raw = sessionStorage.getItem(storageKey(selection));
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return null;
      const ids = uniqueOrgIds(parsed);
      return ids.length ? ids : null;
    } catch {
      return null;
    }
  }

  function clearStoredOrgIds(selection = 'session') {
    try {
      sessionStorage.removeItem(storageKey(selection));
    } catch {
      /* ignore */
    }
  }

  /**
   * Build /disabled URL for a set of organization ids.
   * Empty ids → null (caller should not open the full queue silently).
   */
  function buildDisabledQueueHref(orgIds, extraParams = {}) {
    const ids = uniqueOrgIds(orgIds);
    if (!ids.length) return null;

    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(extraParams)) {
      if (value == null || value === '') continue;
      params.set(key, String(value));
    }

    if (ids.length > QUERY_ORG_LIMIT) {
      const selection = crypto.randomUUID();
      sessionStorage.setItem(storageKey(selection), JSON.stringify(ids));
      params.set('selection', selection);
    } else {
      params.set('orgIds', ids.join(','));
    }

    const query = params.toString();
    const queue = global.DashboardRuntime?.isStatic() ? './disabled.html' : '/disabled';
    return `${queue}?${query}`;
  }

  /**
   * Resolve org id filter from current URL + sessionStorage.
   * Returns { ids: Set|null, source: 'orgIds'|'session'|null, count: number }.
   */
  function resolveOrgIdFilter(searchParams = new URLSearchParams(location.search)) {
    const selection = searchParams.get('selection');
    if (selection === 'session' || /^[0-9a-f-]{36}$/i.test(selection ?? '')) {
      const stored = readStoredOrgIds(selection);
      if (stored?.length) {
        return { ids: new Set(stored), source: 'session', count: stored.length };
      }
      return { ids: new Set(), source: 'session', count: 0 };
    }

    const raw = searchParams.get('orgIds');
    if (raw) {
      const ids = uniqueOrgIds(raw.split(','));
      return { ids: new Set(ids), source: 'orgIds', count: ids.length };
    }

    return { ids: null, source: null, count: 0 };
  }

  function clearSelectionFromUrl() {
    const url = new URL(location.href);
    const selection = url.searchParams.get('selection');
    if (selection) clearStoredOrgIds(selection);
    url.searchParams.delete('orgIds');
    url.searchParams.delete('selection');
    url.searchParams.delete('selectionFrom');
    url.searchParams.delete('selectionLabel');
    url.searchParams.delete('reason');
    history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  }

  global.AccountingQueueSelection = {
    STORAGE_KEY,
    QUERY_ORG_LIMIT,
    normalizeOrgId,
    uniqueOrgIds,
    buildDisabledQueueHref,
    resolveOrgIdFilter,
    clearStoredOrgIds,
    clearSelectionFromUrl,
    readStoredOrgIds,
  };
})(typeof window !== 'undefined' ? window : globalThis);
