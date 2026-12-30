import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchLeaderboard, type LeaderboardPage } from '../../../src/net/leaderboard';

const PAGE_SIZE = 50;
type LeaderboardResult = LeaderboardPage & { totalEntries?: number };
type LeaderboardView = LeaderboardResult & { totalEntries: number };

const emptyPage: LeaderboardView = { entries: [], totalPlayers: 0, totalEntries: 0 };

function mergeEntries(current: LeaderboardPage['entries'], next: LeaderboardPage['entries']) {
  const entries = new Map<string, LeaderboardPage['entries'][number]>();
  for (const entry of [...current, ...next]) {
    entries.set(entry.playerId ?? `${entry.rank}:${entry.name}`, entry);
  }
  return [...entries.values()].sort((a, b) => a.rank - b.rank || (a.playerId ?? '').localeCompare(b.playerId ?? ''));
}

function onlyOnline(entries: LeaderboardPage['entries']) {
  return entries.filter(entry => entry.presence === 'idle' || entry.presence === 'matching' || entry.presence === 'playing');
}

function filteredTotal(result: LeaderboardResult, onlineOnly: boolean) {
  return result.totalEntries ?? (onlineOnly ? onlyOnline(result.entries).length : result.totalPlayers);
}

export function useLeaderboard(serverUrl: string, rank = 1, onlineOnly = false) {
  const initialOffset = onlineOnly ? 0 : Math.max(0, rank - 4);
  const [page, setPage] = useState<LeaderboardView>(emptyPage);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(false);
  const [moreError, setMoreError] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const pageRef = useRef(page);
  const loadingMoreRef = useRef(false);
  const nextOffset = useRef(initialOffset);
  const reachedEnd = useRef(false);
  pageRef.current = page;

  const setMoreBusy = (busy: boolean) => {
    loadingMoreRef.current = busy;
    setLoadingMore(busy);
  };

  const loadInitial = useCallback(async (keepCurrent = false) => {
    pending.current?.abort();
    setMoreBusy(false);
    if (!keepCurrent) {
      nextOffset.current = initialOffset;
      reachedEnd.current = false;
    }
    const controller = new AbortController();
    pending.current = controller;
    if (!keepCurrent) setLoading(true);
    setError(false);
    setMoreError(false);
    try {
      const result = await fetchLeaderboard(serverUrl, initialOffset, controller.signal, onlineOnly) as LeaderboardResult;
      if (controller.signal.aborted) return;
      nextOffset.current = initialOffset + result.entries.length;
      reachedEnd.current = onlineOnly && result.entries.length === 0;
      setPage({ ...result, entries: onlineOnly ? onlyOnline(result.entries) : result.entries, totalEntries: filteredTotal(result, onlineOnly) });
    } catch {
      if (!controller.signal.aborted && (!keepCurrent || pageRef.current.entries.length === 0)) setError(true);
    } finally {
      if (!controller.signal.aborted && !keepCurrent) setLoading(false);
    }
  }, [serverUrl, initialOffset, onlineOnly]);

  useEffect(() => {
    setPage(emptyPage);
    setLoading(true);
    setLoadingMore(false);
    setError(false);
    setMoreError(false);
    nextOffset.current = initialOffset;
    reachedEnd.current = false;
    void loadInitial();
    return () => pending.current?.abort();
  }, [loadInitial]);

  const refresh = useCallback(async () => {
    if (loadingMoreRef.current) return;
    const current = pageRef.current;
    const offsets = onlineOnly
      ? Array.from({ length: Math.max(1, Math.ceil(nextOffset.current / PAGE_SIZE)) }, (_, index) => index * PAGE_SIZE)
      : [initialOffset];
    pending.current?.abort();
    setMoreBusy(false);
    const controller = new AbortController();
    pending.current = controller;
    setError(false);
    setMoreError(false);
    try {
      const pages: LeaderboardResult[] = [];
      for (const offset of offsets) {
        const result = await fetchLeaderboard(serverUrl, offset, controller.signal, onlineOnly) as LeaderboardResult;
        if (controller.signal.aborted) return;
        pages.push(result);
      }
      if (controller.signal.aborted) return;
      const first = pages[0] ?? { entries: [], totalPlayers: 0 };
      const entries = pages.reduce<LeaderboardPage['entries']>((all, value) => [...all, ...value.entries], []);
      const lastOffset = offsets[offsets.length - 1] ?? initialOffset;
      const lastPage = pages[pages.length - 1];
      nextOffset.current = lastOffset + (lastPage?.entries.length ?? 0);
      reachedEnd.current = onlineOnly && (lastPage?.entries.length ?? 0) === 0;
      const visibleEntries = onlineOnly ? onlyOnline(entries) : entries;
      setPage({
        ...first,
        entries: mergeEntries([], visibleEntries),
        totalEntries: filteredTotal({ ...first, entries: visibleEntries }, onlineOnly),
      });
    } catch {
      if (!controller.signal.aborted && current.entries.length === 0) setError(true);
    }
  }, [serverUrl, initialOffset, onlineOnly]);

  const loadMore = useCallback(async () => {
    const current = pageRef.current;
    if (!onlineOnly || loadingMoreRef.current || reachedEnd.current || nextOffset.current >= current.totalEntries) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setMoreBusy(true);
    setMoreError(false);
    try {
      const offset = nextOffset.current;
      const result = await fetchLeaderboard(serverUrl, offset, controller.signal, true) as LeaderboardResult;
      if (controller.signal.aborted) return;
      nextOffset.current = offset + result.entries.length;
      reachedEnd.current = result.entries.length === 0;
      const entries = onlyOnline(result.entries);
      const totalEntries = filteredTotal({ ...result, entries }, true);
      setPage({
        ...result,
        entries: mergeEntries(current.entries, entries),
        totalEntries,
      });
    } catch {
      if (!controller.signal.aborted) setMoreError(true);
    } finally {
      if (!controller.signal.aborted) setMoreBusy(false);
    }
  }, [serverUrl, onlineOnly]);

  const retry = useCallback(() => void loadInitial(), [loadInitial]);
  return {
    ...page,
    loading,
    loadingMore,
    error,
    moreError,
    hasMore: onlineOnly && !reachedEnd.current && nextOffset.current < page.totalEntries,
    retry,
    refresh,
    loadMore,
  };
}
