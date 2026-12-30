import { useEffect, useState } from 'react';
import { useLeaderboard } from './useLeaderboard';
import { resolveHttpUrl } from '../src/net/wsUrl';
import { scoreLabel, uxCopy } from '../../../src/ui/uxCopy';
import { fill, useCopy } from './copy';
import { rankingWindow, type RankingProfile } from '../../../src/net/leaderboard';
import { canInvitePresence, PRESENCE_REFRESH_MS } from '../../../src/net/invitationProtocol';
import { invitationCopy } from '../../../src/ui/invitationCopy';
import { AppIcon, BrandTitle } from './Brand';
import { SheetDialog } from './SheetDialog';
import { useSettings, type AppLocale } from './settings';
import type { GameSnapshot } from '@shared/ui/gameController';

const RECORD_LABELS: Record<AppLocale, { wins: string; losses: string; rate: string }> = {
  ko: { wins: '승', losses: '패', rate: '승률' },
  en: { wins: 'Wins', losses: 'Losses', rate: 'Win rate' },
  ja: { wins: '勝', losses: '敗', rate: '勝率' },
  zh: { wins: '胜', losses: '负', rate: '胜率' },
  'zh-Hant': { wins: '勝', losses: '敗', rate: '勝率' },
};

export function RankingScreen({ onBack, me, myPlayerId, snap, onInvite }: {
  onBack: () => void;
  me: RankingProfile | null;
  myPlayerId: string | null;
  snap: GameSnapshot;
  onInvite: (playerId: string) => void;
}) {
  const [filter, setFilter] = useState<'nearby' | 'top' | 'online'>('nearby');
  const [selected, setSelected] = useState<RankingProfile | null>(null);
  const settings = useSettings();
  const copy = uxCopy(settings.locale);
  const appCopy = useCopy();
  const inviteCopy = invitationCopy[settings.locale];
  const onlineOnly = filter === 'online';
  const board = useLeaderboard(resolveHttpUrl(), filter === 'top' ? 1 : me?.rank ?? 1, onlineOnly);
  const rows = rankingWindow(board.entries, me, filter === 'top' || (!me && filter === 'nearby'), onlineOnly);
  const recordLabels = RECORD_LABELS[settings.locale];

  useEffect(() => {
    if (!selected?.playerId || board.loading || board.error) return;
    const latest = board.entries.find((entry) => entry.playerId === selected.playerId);
    if (latest && latest !== selected) setSelected(latest);
    else if (onlineOnly && !latest) setSelected(null);
  }, [board.entries, board.loading, board.error, selected, onlineOnly]);

  useEffect(() => {
    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') board.refresh();
    };
    const timer = window.setInterval(refreshIfVisible, PRESENCE_REFRESH_MS);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [board.refresh]);

  const selectedIsSelf = Boolean(selected && (
    selected.playerId && myPlayerId
      ? selected.playerId === myPlayerId
      : me && selected.name === me.name && selected.rating === me.rating
  ));
  const selectedPresence = selected?.presence ?? 'offline';
  const inviteable = Boolean(selected?.playerId && !selectedIsSelf
    && canInvitePresence(selectedPresence));
  const canSend = inviteable && !snap.pendingInvitation && !snap.invitationActionPending;
  const profileStats = selected ? [
    { label: recordLabels.wins, value: selected.wins },
    { label: recordLabels.losses, value: selected.losses },
    { label: recordLabels.rate, value: selected.winRate === undefined ? undefined : `${selected.winRate}%` },
  ] : [];

  return <div className="ait-screen ait-ranking">
    <nav className="ait-nav"><button type="button" className="ait-nav-back" aria-label="뒤로" onClick={onBack}><AppIcon name="back" /></button><h2><BrandTitle title="랭킹" /></h2></nav>
    <div className="ait-main-tabs" role="tablist" aria-label="메인 메뉴"><button role="tab" aria-selected="false" onClick={onBack}>대국</button><button role="tab" aria-selected="true">랭킹</button></div>
    <div className="ait-ranking-body">
      <section className="ait-rank-card" aria-label="내 순위">
        <div className="ait-rank-position"><span>{copy.myRank}</span><strong>{me ? `#${me.rank}` : '—'}</strong></div>
        <div className="ait-rank-profile"><span>{me?.name}</span><small>{me ? scoreLabel(me.rating, settings.locale) : copy.unranked}</small></div>
      </section>
      <div className="ait-ranking-switch" role="group" aria-label="순위 범위">
        <button aria-pressed={filter === 'nearby' && Boolean(me)} disabled={!me} onClick={() => setFilter('nearby')}>{copy.nearby}</button>
        <button aria-pressed={filter === 'top' || (!me && filter === 'nearby')} onClick={() => setFilter('top')}>{copy.top}</button>
        <button aria-pressed={onlineOnly} onClick={() => setFilter('online')}>{inviteCopy.onlineFilter}</button>
      </div>
      {!board.loading && !board.error ? <ol className="ait-ranking-list" aria-label={onlineOnly ? inviteCopy.onlineFilter : filter === 'top' || !me ? '상위 순위' : '내 주변 순위'}>
        {rows.map(({ entry, mine, faded }, index) => <li key={entry.playerId ?? `${entry.rank}-${entry.name}-${index}`} className={`${mine ? 'is-mine' : ''} ${faded ? 'is-faded' : ''}`} aria-hidden={faded || undefined}>
          <button type="button" aria-label={`${entry.rank}위 ${entry.name} ${scoreLabel(entry.rating, settings.locale)}, ${inviteCopy.presence[entry.presence ?? 'offline']}`} onClick={() => setSelected(entry)}>
            <strong aria-label={`${entry.rank}위`}>#{entry.rank}</strong><span className="ait-ranking-name">{entry.name}{mine ? <em>나</em> : null}{entry.presence && entry.presence !== 'offline' ? <small className={`ait-ranking-row-presence is-${entry.presence}`}>{inviteCopy.presence[entry.presence]}</small> : null}</span><b>{scoreLabel(entry.rating, settings.locale)}</b>
          </button>
        </li>)}
      </ol> : null}
      {board.loading ? <p role="status">{copy.loading}</p> : null}
      {!board.loading && !board.error && rows.length === 0 ? <p>{onlineOnly ? inviteCopy.onlineEmpty : copy.empty}</p> : null}
      {board.error ? <div role="alert"><p>{copy.error}</p><button className="ait-home-start" onClick={board.retry}>{copy.retry}</button></div> : null}
      {onlineOnly && board.moreError && <div role="alert"><p>{copy.error}</p><button type="button" className="ait-text-action" onClick={() => void board.loadMore()}>{copy.retry}</button></div>}
      {onlineOnly && board.hasMore && <button type="button" className="ait-text-action ait-ranking-load-more" disabled={board.loadingMore} aria-busy={board.loadingMore} onClick={() => void board.loadMore()}>
        {board.loadingMore ? copy.loading : inviteCopy.loadMore}
      </button>}
    </div>

    <SheetDialog open={selected !== null && !snap.pendingInvitation} title={inviteCopy.profile} onClose={() => setSelected(null)} className="ait-compact-sheet ait-ranking-profile-sheet">
      {selected && <>
        <section className="ait-ranking-profile-summary" aria-label={inviteCopy.profile}>
          <div className="ait-ranking-profile-overview">
          <div className="ait-ranking-profile-identity">
            <strong>{selected.name}</strong>
            <span className={`ait-ranking-presence is-${selectedPresence}`} role="status">{inviteCopy.presence[selectedPresence]}</span>
          </div>
          <div className="ait-ranking-profile-meta">
            <span>{scoreLabel(selected.rating, settings.locale)}</span>
            <span>{fill(appCopy.rankLine, { rank: selected.rank })}</span>
          </div>
          </div>
          <dl className="ait-ranking-profile-record">
            {profileStats.map(stat => <div key={stat.label}><dt>{stat.label}</dt><dd>{stat.value ?? '—'}</dd></div>)}
          </dl>
        </section>
        {snap.invitationError && <p className="ait-invitation-error" role="alert">{inviteCopy.error[snap.invitationError]}</p>}
        <button type="button" className="ait-primary" disabled={!canSend} onClick={() => { if (selected.playerId) onInvite(selected.playerId); }}>
          {inviteCopy.invite}
        </button>
      </>}
    </SheetDialog>
  </div>;
}
