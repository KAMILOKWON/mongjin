import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { DEFAULT_CONFIG } from '../../../src/core/config';
import { initialState, isGoalCell, legalMoves } from '../../../src/core/rules';
import { getResult } from '../../../src/core/result';
import type { Coord, GameState, Move, Player } from '../../../src/core/types';
import type {
  TournamentConfigView,
  TournamentPublicStatus,
  TournamentStandingView,
} from '../../../src/net/tournamentProtocol';
import { fetchTournamentStatus } from '../src/net/tournament';
import { saveTournamentReminders } from '../src/net/inbox';
import { canOfferTournamentReminders, requestTournamentReminderAgreement } from '../src/platform/notice';
import blackGuard from '../assets/ui/stone-black-guard.png';
import blackKing from '../assets/ui/stone-black-king.png';
import whiteGuard from '../assets/ui/stone-white-guard.png';
import whiteKing from '../assets/ui/stone-white-king.png';
import { AppIcon } from './Brand';
import { SeatRow, GuardTray, TurnRow, MoveClock } from './GamePresentation';
import { SheetDialog } from './SheetDialog';
import { measureBoardFrame } from './BoardPresentation';
import { useCopy } from './copy';
import { useSettings } from './settings';
import { tournamentUiCopy } from './tournamentUiCopy';
import { TournamentSession, type SessionState } from './tournamentSession';
import { acceptTournamentReminders, consentAfterUpdate, type ConsentPrompt } from './registrationConsent';
import {
  canPlayMove,
  clock,
  countdownSeconds,
  describeCover,
  formatDelta,
  formatPoints,
  lobbyActions,
  schedule,
  timeOfDay,
  turnSeconds,
} from './tournamentModel';
import './tournament.css';
import './tournament-unified.css';

const sameCell = (a: Coord | null, b: Coord) => a?.r === b.r && a.c === b.c;
const REMINDER_STORAGE_KEY = 'mongjin.toss.tournament-reminders.v1';
type PendingCommand = NonNullable<SessionState['pending']> | 'ready';
const kstDate = (time: number) => new Date(time).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' });

/** 모집·개최 확정 헤더의 일정: 진행 시간과 신청 마감. 마감이 시작일과 다르면 날짜를 붙인다. */
function recruitingSchedule(config: TournamentConfigView): [string, string] {
  const deadline = kstDate(config.registrationEndsAt) === kstDate(config.startsAt) ? timeOfDay(config.registrationEndsAt) : schedule(config.registrationEndsAt);
  return [`${schedule(config.startsAt)} ~ ${timeOfDay(config.endsAt)}`, `신청 마감 ${deadline}`];
}

export function useTournamentCoverStatus() {
  const [status, setStatus] = useState<TournamentPublicStatus | null>(null);
  const [now, setNow] = useState(Date.now());
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    const refresh = () => { void fetchTournamentStatus(abort.signal).then(value => { setStatus(value); setOffset(value.serverNow - Date.now()); }).catch(() => {}); };
    refresh();
    const timer = window.setInterval(refresh, 30_000);
    const clockTimer = window.setInterval(() => setNow(Date.now()), 1_000);
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { abort.abort(); window.clearInterval(timer); window.clearInterval(clockTimer); document.removeEventListener('visibilitychange', onVisible); };
  }, []);
  return { status, serverNow: now + offset };
}

export function TournamentBoardCover({ dismissedKey, onDismiss, onReopen, onOpen, rowOnly = false, status, serverNow }: {
  dismissedKey: string | null; onDismiss: (key: string) => void; onReopen: () => void;
  /** explicitEntry: 입장처럼 행동이 적힌 표지 버튼을 눌렀는지. 이름만 적힌 목록 행은 false다. */
  onOpen: (tournamentId: string | null, explicitEntry: boolean) => void; rowOnly?: boolean; status: TournamentPublicStatus | null; serverNow: number;
}) {
  const info = describeCover(status);
  const [noEventOpen, setNoEventOpen] = useState(false);
  // Only a live event has a next step (enter or register); other phases show their facts on the card itself.
  const actionable = status?.phase === 'active' || status?.phase === 'recruiting';
  // The mode-list entry exists on every platform, even when no event is scheduled.
  // With no event it opens a short content-sized notice instead of an empty tournament page.
  if (rowOnly && !info) return <>
    <button type="button" className="ait-home-row" onClick={() => setNoEventOpen(true)}>
      <span>천하제일몽진대회</span><AppIcon name="forward" size={20} />
    </button>
    <SheetDialog open={noEventOpen} title="천하제일몽진대회" onClose={() => setNoEventOpen(false)} className="ait-compact-sheet">
      <p>진행 중인 대회가 없어요</p>
    </SheetDialog>
  </>;
  if (!info) return null;
  if (rowOnly) return <button type="button" className="ait-home-row" onClick={actionable && dismissedKey !== info.key ? () => onOpen(info.tournamentId, false) : onReopen}>
    <span>{info.title}</span><AppIcon name="forward" size={20} />
  </button>;
  if (dismissedKey === info.key) return null;
  return <section className={`tournament-cover is-${status?.phase}`} aria-labelledby="tournament-cover-title">
    <div className="tournament-cover-card"><header><h2 id="tournament-cover-title">{info.title}</h2><button type="button" className="ait-icon" onClick={() => onDismiss(info.key)} aria-label="안내 닫기"><AppIcon name="close" /></button></header>
      <div className="opus-meta-group tournament-cover-meta"><span className="tournament-cover-phase">{info.eyebrow}</span>{status?.phase === 'active' && status.config ? <span className="tournament-cover-time">종료까지 {clock(status.config.endsAt - serverNow)}</span> : <span>{info.schedule}</span>}
        {status?.phase === 'recruiting' && <><span>참가 {status.registrationCount}명</span><span>최소 {status.config?.minimumParticipants}명</span></>}</div>
      {status?.phase === 'cancelled' && info.detail && <p>{info.detail}</p>}
      {actionable && <button type="button" className="ait-primary" onClick={() => onOpen(info.tournamentId, true)}>{info.action}</button>}
    </div>
  </section>;
}

function TournamentBoard({ state, side, enabled, onMove }: {
  state: GameState; side: Player; enabled: boolean; onMove: (move: Move) => void;
}) {
  const [selected, setSelected] = useState<Coord | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState<{ cellSize: number; boardWidth: number } | null>(null);
  useLayoutEffect(() => {
    const element = boardRef.current!;
    const measure = () => {
      const next = measureBoardFrame(element, 9);
      setFrame(current => current?.cellSize === next.cellSize && current.boardWidth === next.boardWidth ? current : next);
    };
    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (element.parentElement) observer?.observe(element.parentElement);
    window.addEventListener('resize', measure);
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure); };
  }, []);
  const moves = useMemo(() => enabled && state.turn === side && !getResult(state, DEFAULT_CONFIG)
    ? legalMoves(state, DEFAULT_CONFIG) : [], [state, side, enabled]);
  useEffect(() => setSelected(null), [state, side, enabled]);
  const available = moves.filter(move => selected ? move.kind === 'MOVE' && sameCell(selected, move.from) : move.kind === 'PLACE');
  const choose = (cell: Coord) => {
    const candidate = available.find(move => sameCell(cell, move.to));
    if (candidate) { onMove(candidate); setSelected(null); return; }
    const ownPiece = state.board[cell.r][cell.c]?.player === side;
    if (ownPiece && moves.some(move => move.kind === 'MOVE' && sameCell(cell, move.from))) {
      setSelected(sameCell(selected, cell) ? null : cell);
    } else setSelected(null);
  };
  const last = state.history.at(-1);
  const lastCells = last ? last.kind === 'PLACE' ? [last.to] : [last.from, last.to] : [];
  return <div ref={boardRef} className="tournament-board ait-board" style={frame ? { width: frame.boardWidth, gridTemplateColumns: `repeat(9, ${frame.cellSize}px)` } : undefined} role="group" aria-label="몽진 대국판">
    {Array.from({ length: 81 }, (_, i) => {
      const r = side === 'WHITE' ? 8 - Math.floor(i / 9) : Math.floor(i / 9);
      const c = side === 'WHITE' ? 8 - i % 9 : i % 9;
      const cell = { r, c };
      const piece = state.board[r][c];
      const goal = isGoalCell('BLACK', cell, DEFAULT_CONFIG) ? 'black' : isGoalCell('WHITE', cell, DEFAULT_CONFIG) ? 'white' : '';
      const destination = available.some(move => sameCell(cell, move.to));
      const selectable = piece?.player === side && moves.some(move => move.kind === 'MOVE' && sameCell(cell, move.from));
      const label = `${r + 1}행 ${c + 1}열${piece ? ` ${piece.player === 'BLACK' ? '흑' : '백'} ${piece.type === 'KING' ? '왕' : '호위'}` : ' 빈칸'}${goal ? ' 목적지' : ''}${destination ? ' 착수 가능' : ''}`;
      const src = piece ? piece.player === 'BLACK' ? piece.type === 'KING' ? blackKing : blackGuard : piece.type === 'KING' ? whiteKing : whiteGuard : null;
      return <button key={`${r}-${c}`} type="button" aria-label={label} aria-pressed={sameCell(selected, cell)}
        disabled={!enabled || (!destination && !selectable)} onClick={() => choose(cell)}
        className={`tournament-cell cell${goal ? ` goal-${goal}` : ''}${lastCells.some(lastCell => sameCell(lastCell, cell)) ? ' last-move' : ''}${destination && piece && piece.player !== side ? ' capture' : ''}${sameCell(selected, cell) ? ' selected' : ''}`}>
        {i % 9 === 0 && <span className="coord coord-rank">{9 - r}</span>}{Math.floor(i / 9) === 8 && <span className="coord coord-file">{'abcdefghi'[c]}</span>}
        {src ? <img className={`piece ${piece!.player.toLowerCase()} ${piece!.type.toLowerCase()}`} src={src} alt="" draggable={false} /> : destination ? <span className={selected ? 'dot' : 'place-dot'} /> : null}
      </button>;
    })}
  </div>;
}

function Standings({ rows, minimum, final }: { rows: TournamentStandingView[]; minimum: number; final: boolean }) {
  return <section className="tournament-standings" aria-label={final ? '최종 순위표' : '현재 순위표'}>
    {!rows.length ? <p className="tournament-empty">아직 순위가 없어요</p> :
      <ol>{rows.map(row => <li key={row.entrantKey} className={`${row.isMe ? 'is-me' : ''}${row.championTitle ? ' is-champion' : ''}`}>
        <span className="tournament-rank">{row.rank ?? '—'}{row.rank !== null && <small>위</small>}</span>
        <span className="tournament-standing-name">{row.name}{row.isMe && <small>나</small>}
          {row.championTitle && <small className="tournament-champion">{row.championTitle}</small>}</span>
        <span className="tournament-standing-score"><strong>{formatPoints(row.points)}점</strong>
          <small>{row.wins}승 {row.losses}패</small>{!row.qualified && <small>{Math.max(0, minimum - row.games)}경기 더</small>}</span>
      </li>)}</ol>}
  </section>;
}

function TournamentRules({ config }: { config: TournamentConfigView }) {
  return <dl className="tournament-details">
    <div><dt>진행 시간</dt><dd>{schedule(config.startsAt)} ~ {schedule(config.endsAt)} (한국 시간)</dd></div>
    <div><dt>참가 방식</dt><dd>신청한 뒤 대회 시간 안에 원하는 때 들어와 대회 참가자와 대국해요. 계속 접속해 있지 않아도 돼요.</dd></div>
    <div><dt>점수</dt><dd>대회 점수는 0점에서 시작하고, 공식 대회 결과가 모두 반영돼요. 점수가 낮은 상대에게 지면 더 많이 깎여요. 점수는 마이너스가 될 수 있어요.</dd></div>
    <div><dt>순위</dt><dd>{config.minimumRankedMatches}경기 이상 두면 순위에 올라요. 점수가 같으면 승률, 직접 대결 순으로 가리고 그래도 같으면 공동 순위예요.</dd></div>
    <div><dt>만다꼬 훈련</dt><dd>상대를 기다리는 동안 만다꼬와 훈련할 수 있어요. 훈련은 점수에 반영되지 않고, 대국이 잡히면 멈춰요.</dd></div>
    <div><dt>대국 규칙</dt><dd>시작 카운트다운이 끝나면 한 수에 {config.moveTimeMs / 1000}초예요. 시간이 지나거나 기권하면 패배로 기록돼요. 연결이 끊겨도 {config.reconnectGraceMs / 1000}초 안에 돌아오면 이어서 둘 수 있어요.</dd></div>
    {config.rewardDescription && <div><dt>보상</dt><dd>{config.rewardDescription}</dd></div>}
    <div><dt>쉬기와 종료</dt><dd>대국이 끝나면 다음 대국과 나가기를 직접 골라요. 대회 시간이 끝나도 진행 중인 경기는 마친 뒤 최종 순위를 확정해요.</dd></div>
  </dl>;
}

function ResignDialog({ leaving, connected, onCancel, onConfirm }: {
  leaving: boolean; connected: boolean; onCancel: () => void; onConfirm: () => void;
}) {
  return <SheetDialog open kind="dialog" title={leaving ? '대국을 나갈까요?' : '기권할까요?'} onClose={onCancel}>
    <p>기권패로 기록돼요. 확인하는 동안에도 제한 시간은 흘러요.</p>
    <button type="button" className="ait-primary" onClick={onConfirm} disabled={!connected}>기권하기</button>
    <button type="button" className="ait-text-action" onClick={onCancel}>계속 두기</button>
  </SheetDialog>;
}

const PENDING_LABEL: Record<PendingCommand, string> = {
  register: '신청하는 중…', unregister: '취소하는 중…', join: '입장하는 중…', next: '찾는 중…', pause: '멈추는 중…', ready: '준비하는 중…',
};

export function TournamentScreen({ onBack, session }: {
  onBack: () => void; session: TournamentSession;
}) {
  const copy = useCopy();
  const uiCopy = tournamentUiCopy[useSettings().locale];
  const state = useSyncExternalStore(session.subscribe, session.getState, session.getState);
  const { snapshot, connection, error, pending, pendingMove, practice, practiceSuspended: suspended, practiceSave, practiceError } = state;
  const [ask, setAsk] = useState<{ kind: 'leave' | 'resign'; matchId: string } | null>(null);
  const [dialogView, setDialogView] = useState<'ranks' | 'info' | null>(null);
  const [reminder, setReminder] = useState<'off' | 'saving' | 'on' | 'declined' | 'failed'>(() => {
    try { return localStorage.getItem(REMINDER_STORAGE_KEY) === 'on' ? 'on' : 'off'; } catch { return 'off'; }
  });
  // 참가 신청 버튼을 직접 누른 뒤 서버가 신청을 확인했을 때만 한 번 알림을 묻는다.
  const [consent, setConsent] = useState<ConsentPrompt>('none');
  const finalHeading = useRef<HTMLHeadingElement>(null);
  const leaveAfterResult = useRef(false);
  const homeAfterCancel = useRef(false);
  const sheetMatchId = useRef<string | null>(null);

  const serverNow = session.serverNow();
  const queued = snapshot?.status === 'queued' && snapshot.phase === 'active';
  const match = snapshot?.match ?? null;
  const inMatch = Boolean(match && (snapshot?.status === 'preparing' || snapshot?.status === 'countdown' || snapshot?.status === 'playing'));
  const playing = snapshot?.status === 'playing' && match?.status === 'playing';
  const result = snapshot?.status === 'result' ? match?.result : null;
  const waitingSeconds = countdownSeconds(match, serverNow);
  const clockSeconds = turnSeconds(match, serverNow);
  const movable = canPlayMove(snapshot, serverNow);
  const practiceResult = useMemo(() => practice ? getResult(practice.state, DEFAULT_CONFIG) : null, [practice]);

  useEffect(() => {
    setAsk(previous => previous && match?.id === previous.matchId && match.status !== 'finished' ? previous : null);
  }, [match?.id, match?.status]);
  useEffect(() => {
    if (leaveAfterResult.current && snapshot?.status === 'result') {
      leaveAfterResult.current = false;
      onBack();
    }
  }, [snapshot?.status, onBack]);

  const startPractice = () => session.startPractice();
  const resumePractice = () => session.resumePractice();
  const retrySave = () => session.retrySave();
  const retryPractice = () => session.retryPractice();
  const pause = () => session.pause();
  // Return home only after the server's reply to this pause shows the entrant idle. pause() clears any older error when
  // it sends, so a timeout or rejection seen here is fresh and keeps the screen with its recovery copy.
  const cancelWait = () => { homeAfterCancel.current = pause(); };
  const join = () => session.join();
  const requestRegistration = () => {
    if (!session.register()) return;
    setConsent('awaiting');
    setReminder(current => current === 'declined' || current === 'failed' ? 'off' : current);
  };
  const nextMatch = () => session.next();
  const leave = () => {
    if (inMatch && match) setAsk({ kind: 'leave', matchId: match.id });
    else onBack(); // detach() preserves an active queue and its training board.
  };
  const resign = () => {
    if (!ask || !inMatch || !match || ask.matchId !== match.id || connection !== 'connected') { setAsk(null); return; }
    leaveAfterResult.current = ask.kind === 'leave';
    if (session.resign(match.id)) setAsk(null);
  };
  const move = (value: Move) => { session.playMove(value); };

  const toggleReminder = async () => {
    if (reminder === 'saving') return;
    const enable = reminder !== 'on';
    setReminder('saving');
    try {
      if (enable) {
        const agreement = await requestTournamentReminderAgreement();
        if (agreement === 'rejected') { setReminder('declined'); return; }
        if (agreement !== 'agreed') { setReminder('failed'); return; }
      }
      const saved = await saveTournamentReminders(enable);
      setReminder(saved ? 'on' : 'off');
      try { localStorage.setItem(REMINDER_STORAGE_KEY, saved ? 'on' : 'off'); } catch { /* 저장소가 막혀도 서버 값이 기준이다 */ }
    } catch {
      setReminder('failed');
    }
  };
  const acceptConsent = async () => {
    if (reminder === 'saving') return;
    setReminder('saving');
    const choice = await acceptTournamentReminders();
    setReminder(choice);
    if (choice === 'on' || choice === 'off') {
      try { localStorage.setItem(REMINDER_STORAGE_KEY, choice); } catch { /* 저장소가 막혀도 서버 값이 기준이다 */ }
      setConsent('none');
    }
  };
  useEffect(() => {
    setConsent(stage => consentAfterUpdate(stage, {
      registered: Boolean(snapshot?.registered), pending: pending === 'register', error: Boolean(error),
      canOffer: canOfferTournamentReminders(), remindersOn: reminder === 'on',
    }));
  }, [snapshot?.registered, pending, error, reminder]);

  const ended = snapshot?.phase === 'finished';
  const initialBoard = useMemo(() => initialState(DEFAULT_CONFIG), []);
  const board = (inMatch || result) && match ? match.state : queued && practice ? practice.state : initialBoard;
  const side: Player = match && (inMatch || result) ? match.side : 'BLACK';
  const myTurn = Boolean(board && board.turn === side);
  const title = snapshot?.config?.title ?? '천하제일몽진대회';
  const minimum = snapshot?.config?.minimumRankedMatches ?? 0;
  const actions = snapshot ? lobbyActions(snapshot, serverNow) : { primary: null, canUnregister: false };
  const lobby = !result && !ended && !inMatch && !queued;
  const mainLobby = Boolean(lobby && snapshot?.config && ['scheduled', 'recruiting', 'confirmed', 'active'].includes(snapshot.phase));
  const canRemind = Boolean(snapshot?.registered && (snapshot.phase === 'recruiting' || snapshot.phase === 'confirmed') && canOfferTournamentReminders());
  const liveStatus = playing ? `대국 진행 중 (${myTurn ? '내 차례' : '상대 차례'}${clockSeconds === null ? '' : `, ${clockSeconds}초`})`
    : waitingSeconds !== null ? `${waitingSeconds}초 후 시작`
    : queued ? `상대 찾는 중 (${clock(serverNow - (snapshot?.queuedAt ?? serverNow))})` : '';
  useEffect(() => {
    if (ended) { setDialogView(null); finalHeading.current?.focus(); }
  }, [ended]);
  useLayoutEffect(() => {
    const id = match?.id ?? null;
    const newMatch = id !== null && id !== sheetMatchId.current;
    sheetMatchId.current = id;
    if (newMatch || snapshot?.status === 'preparing' || snapshot?.status === 'countdown' || snapshot?.status === 'result') setDialogView(null);
  }, [snapshot?.status, match?.id]);
  const busy = pending !== null;
  useEffect(() => {
    if (!homeAfterCancel.current || pending === 'pause') return;
    homeAfterCancel.current = false;
    if (!error && snapshot?.status === 'idle') onBack();
  }, [pending, error, snapshot?.status, onBack]);
  const myStanding = snapshot?.myStanding ?? null;
  const champions = snapshot?.standings.filter(row => row.championTitle) ?? [];

  const training = queued && practice !== null;
  const gameActive = (playing && !result) || (training && !practiceResult && !suspended);
  const mine = { name: myStanding?.name ?? '나', rating: inMatch || result ? myStanding?.points : null, me: true };
  const opponent = { name: training ? uiCopy.training : match?.opponentName ?? '상대', rating: null };
  const turnLabel = practiceResult ? uiCopy.trainingFinished : waitingSeconds !== null ? `${waitingSeconds}초 후 시작`
    : snapshot?.status === 'preparing' ? (match?.ready ? uiCopy.opponentTurn : PENDING_LABEL.ready)
    : training && board.turn === 'WHITE' ? uiCopy.computerThinking : myTurn ? uiCopy.myTurn : uiCopy.opponentTurn;
  return <div className={`ait-screen tournament-screen${mainLobby ? ' is-main-lobby' : ''}`}>
    <nav className="tournament-nav" aria-label={uiCopy.nav}>
      <button type="button" className="tournament-back" data-waiting-protected onClick={leave} aria-label={copy.back}><AppIcon name="back" size={22} /></button>
      <div className="tournament-nav-title" data-waiting-protected><h2>{title}</h2>{!mainLobby && snapshot?.config && snapshot.phase === 'active' && <small>{uiCopy.remaining} {clock(snapshot.config.endsAt - serverNow)}</small>}
        {!mainLobby && snapshot?.config && (snapshot.phase === 'recruiting' || snapshot.phase === 'confirmed') && recruitingSchedule(snapshot.config).map(line => <small key={line}>{line}</small>)}</div>
      {/* A finished event keeps its single standings action in the final-results block below. */}
      {snapshot && !ended && !mainLobby && <div className="tournament-nav-actions" data-waiting-protected>{snapshot.config && <button type="button" className="ait-text-action" onClick={() => setDialogView('info')}>{uiCopy.info}</button>}<button type="button" className="ait-text-action" onClick={() => setDialogView('ranks')}>{uiCopy.ranks}</button></div>}
      {queued && <div className="tournament-wait-status"><span className="tournament-wait-token" role="status"><span>{uiCopy.findOpponent}</span><strong>{clock(serverNow - (snapshot?.queuedAt ?? serverNow))}</strong></span>
        <button type="button" className="ait-text-action" disabled={pending === 'pause'} onClick={cancelWait}>{uiCopy.cancelWait}</button></div>}
    </nav>
    <div className="tournament-content">
      {connection !== 'connected' && <div className="tournament-notice" role="status"><span>{connection === 'connecting' ? '대회에 연결하는 중…' : '대회 연결이 끊겼어요'}</span>{connection === 'disconnected' && <button type="button" className="ait-text-action" onClick={() => session.reconnect()}>다시 연결</button>}</div>}
      {error && <div className="tournament-error" role="alert"><span>{error}</span><button type="button" className="ait-text-action" onClick={() => session.clearError()}>{copy.close}</button></div>}
      {(inMatch || training || result) && <SeatRow white={side === 'WHITE' ? mine : opponent} black={side === 'BLACK' ? mine : opponent} turn={board.turn} active={gameActive} />}
      {/* The board appears only with a real match or Mandako training; idle and lobby states have no blank board. */}
      {(inMatch || training || result) && <div className="ait-board-wrap" data-waiting-protected><TournamentBoard key={inMatch || result ? match!.id : `practice-${practice?.id}`} state={board} side={side}
        enabled={connection === 'connected' && !ask && !dialogView && !pendingMove && (inMatch ? movable : training && !suspended) && board.turn === side} onMove={move} /></div>}
      {(inMatch || training || result) && <section className="ait-hud" data-waiting-protected>
        {!result && <TurnRow turn={board.turn} label={turnLabel} />}
        <div className="ait-guard-trays"><GuardTray player="WHITE" count={board.guardsInHand.WHITE} active={gameActive && board.turn === 'WHITE'} /><GuardTray player="BLACK" count={board.guardsInHand.BLACK} active={gameActive && board.turn === 'BLACK'} /></div>
      </section>}
      {playing && match && <div className="ait-actions ait-controls" data-waiting-protected><MoveClock remaining={clockSeconds ?? 0} waiting={!myTurn} /><button type="button" className="ait-text-action" onClick={() => setAsk({ kind: 'resign', matchId: match.id })}>기권</button></div>}
      {queued && practiceError && <div className="tournament-error" role="alert"><span>{practiceError}</span><button type="button" className="ait-text-action" onClick={retryPractice}>{uiCopy.retryMove}</button></div>}
      {training && practiceResult && <div className="opus-meta-group" role="status"><span>{uiCopy.trainingFinished}</span><span>{practiceSave?.status === 'saved' ? uiCopy.recordSaved : practiceSave?.status === 'failed' ? uiCopy.recordFailed : uiCopy.recordSaving}</span>
        {practiceSave?.status === 'failed' ? <button type="button" className="ait-text-action" onClick={retrySave}>{uiCopy.retryRecord}</button> : <button type="button" className="ait-text-action" onClick={startPractice} disabled={practiceSave?.status !== 'saved'}>{uiCopy.newTraining}</button>}
      </div>}
      {queued && practice && suspended && !practiceResult && <button type="button" className="ait-text-action" onClick={resumePractice}>훈련 계속</button>}
      {queued && !practice && <button type="button" className="ait-text-action" onClick={startPractice}>{uiCopy.newTraining}</button>}
      {mainLobby && snapshot?.config && <section className="tournament-main-lobby" aria-label="대회 참가">
        <header className="tournament-lobby-header">
          <p className="tournament-lobby-phase">{snapshot.phase === 'recruiting' ? '참가 신청 중' : snapshot.phase === 'confirmed' ? '개최 확정' : snapshot.phase === 'active' ? '진행 중' : '예정'}</p>
          <div className="tournament-lobby-summary">
            <p className="tournament-lobby-date">{new Date(snapshot.config.startsAt).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', weekday: 'short' })}</p>
            <p className="tournament-lobby-time">{timeOfDay(snapshot.config.startsAt)} – {kstDate(snapshot.config.startsAt) === kstDate(snapshot.config.endsAt) ? timeOfDay(snapshot.config.endsAt) : schedule(snapshot.config.endsAt)}</p>
            <p className="tournament-lobby-deadline">{snapshot.phase === 'active' ? `${uiCopy.remaining} ${clock(snapshot.config.endsAt - serverNow)}` : recruitingSchedule(snapshot.config)[1]}</p>
            <p className="tournament-lobby-count">참가 {snapshot.registrationCount}명 · 최소 {snapshot.config.minimumParticipants}명</p>
          </div>
        </header>
        <dl className="tournament-lobby-rules">
          <div><dt>제한 시간</dt><dd>한 수 {snapshot.config.moveTimeMs / 1000}초</dd></div>
          <div><dt>순위 반영</dt><dd>{snapshot.config.minimumRankedMatches}경기 이상</dd></div>
        </dl>
        <div className="tournament-lobby-links">
          <button type="button" onClick={() => setDialogView('info')}><span>{uiCopy.info}</span><AppIcon name="forward" size={20} /></button>
          <button type="button" onClick={() => setDialogView('ranks')}><span>{uiCopy.ranks}</span><AppIcon name="forward" size={20} /></button>
        </div>
        <div className="tournament-lobby-action">
          {myStanding && snapshot.phase === 'active' && <button type="button" className="ait-row" onClick={() => setDialogView('ranks')}><span>{uiCopy.myRecord}</span><div className="opus-meta-group"><span>{formatPoints(myStanding.points)}점</span><span>{myStanding.games}경기</span></div><AppIcon name="forward" /></button>}
          {actions.primary === 'register' && <button type="button" className="ait-primary" disabled={busy || connection !== 'connected'} onClick={requestRegistration}>{pending === 'register' ? PENDING_LABEL.register : '참가 신청'}</button>}
          {actions.primary === 'join' && <button type="button" className="ait-primary" disabled={busy || connection !== 'connected'} onClick={join}>{pending === 'join' ? PENDING_LABEL.join : uiCopy.entry}</button>}
          {snapshot.registered && (snapshot.phase === 'recruiting' || snapshot.phase === 'confirmed') && <div className="tournament-registration">
            <p role="status">{uiCopy.registered}</p>
            {actions.canUnregister && <button type="button" className="ait-text-action" disabled={busy || connection !== 'connected'} onClick={() => session.unregister()}>{pending === 'unregister' ? PENDING_LABEL.unregister : '참가 취소'}</button>}
          </div>}
          {actions.primary === 'closed' && <p>신청 기간이 끝났어요</p>}{actions.primary === 'unavailable' && <p>지금은 참가할 수 없어요</p>}
          {snapshot.phase === 'scheduled' && <p>{schedule(snapshot.config.registrationStartsAt)}부터 신청할 수 있어요</p>}
        </div>
      </section>}
      {lobby && !mainLobby && snapshot && <>
        {myStanding && <button type="button" className="ait-row" onClick={() => setDialogView('ranks')}><span>{uiCopy.myRecord}</span><div className="opus-meta-group"><span>{formatPoints(myStanding.points)}점</span><span>{myStanding.games}경기</span></div><AppIcon name="forward" /></button>}
        {actions.primary === 'register' && <button type="button" className="ait-primary" disabled={busy || connection !== 'connected'} onClick={requestRegistration}>{pending === 'register' ? PENDING_LABEL.register : '참가 신청'}</button>}
        {actions.primary === 'join' && <button type="button" className="ait-primary" disabled={busy || connection !== 'connected'} onClick={join}>{pending === 'join' ? PENDING_LABEL.join : uiCopy.entry}</button>}
        {snapshot.registered && (snapshot.phase === 'recruiting' || snapshot.phase === 'confirmed') && <div className="tournament-registration">
          <p role="status">{uiCopy.registered}</p>
          {actions.canUnregister && <button type="button" className="ait-text-action" disabled={busy || connection !== 'connected'} onClick={() => session.unregister()}>{pending === 'unregister' ? PENDING_LABEL.unregister : '참가 취소'}</button>}
        </div>}
        {actions.primary === 'closed' && <p>신청 기간이 끝났어요</p>}{actions.primary === 'unavailable' && <p>지금은 참가할 수 없어요</p>}
      </>}
      {!mainLobby && snapshot?.phase === 'scheduled' && snapshot.config && <p>{schedule(snapshot.config.registrationStartsAt)}부터 신청할 수 있어요</p>}
      {snapshot?.phase === 'disabled' && <p>{snapshot.nextTournament ? `다음 대회 ${schedule(snapshot.nextTournament.startsAt)}` : '진행 중인 대회가 없어요'}</p>}
      {snapshot?.phase === 'cancelled' && <p>참가 인원이 부족해 열리지 않아요{snapshot.nextTournament ? `. 다음 대회 ${schedule(snapshot.nextTournament.startsAt)}` : ''}</p>}
      {snapshot?.phase === 'finishing' && <p>마지막 경기가 끝나면 순위가 확정돼요</p>}
      {snapshot && ended && <header className="tournament-final"><h2 ref={finalHeading} tabIndex={-1}>최종 순위</h2><div className="opus-meta-group">{champions.map(row => <span key={row.entrantKey}>{row.name} {row.championTitle}</span>)}</div><button type="button" className="ait-row" onClick={() => setDialogView('ranks')}>{uiCopy.ranks}<AppIcon name="forward" /></button></header>}
    </div>
    {snapshot && <SheetDialog open={dialogView !== null} title={dialogView === 'info' ? uiCopy.info : uiCopy.ranks} onClose={() => setDialogView(null)} className={dialogView === 'ranks' ? 'tournament-ranks-sheet' : undefined}>
      {dialogView === 'info' && <>{snapshot.config && <TournamentRules config={snapshot.config} />}
        {training && !practiceResult && <button type="button" className="ait-row" onClick={() => { session.quitPractice(); setDialogView(null); }}>{uiCopy.quitTraining}<AppIcon name="forward" /></button>}
        {canRemind && <button type="button" className="ait-row" disabled={reminder === 'saving'} onClick={() => { void toggleReminder(); }}>{reminder === 'saving' ? '저장하는 중…' : reminder === 'on' ? '대회 알림 끄기' : '대회 알림 받기'}<AppIcon name="forward" /></button>}
        {reminder === 'declined' && <p role="status">알림에 동의하지 않았어요</p>}{reminder === 'failed' && <p role="alert">알림 설정을 저장하지 못했어요</p>}
      </>}
      {dialogView === 'ranks' && <>{liveStatus && <p>{liveStatus}</p>}<Standings rows={snapshot.standings} minimum={minimum} final={ended} /></>}
    </SheetDialog>}
    {result && match && <SheetDialog open kind="dialog" title={result.outcome === 'win' ? uiCopy.winning : result.outcome === 'loss' ? uiCopy.losing : uiCopy.result} onClose={leave}>
      {((match.countsForScore && result.outcome !== 'abandoned') || myStanding) && <div className="tournament-result-summary">
        {match.countsForScore && result.outcome !== 'abandoned' && <p className="tournament-result-points">{formatDelta(result.pointsAwarded)}점</p>}
        {myStanding && <div className="opus-meta-group tournament-result-meta"><span>{formatPoints(myStanding.points)}점</span><span>{myStanding.games}경기</span></div>}
      </div>}
      {snapshot?.phase === 'active' && <button type="button" className="ait-primary" disabled={busy} onClick={nextMatch}>{pending === 'next' ? PENDING_LABEL.next : uiCopy.continue}</button>}<button type="button" className="ait-text-action" disabled={busy} onClick={leave}>{uiCopy.leave}</button>
    </SheetDialog>}
    {ask && inMatch && match?.id === ask.matchId && <ResignDialog key={ask.matchId} leaving={ask.kind === 'leave'} connected={connection === 'connected'} onCancel={() => setAsk(null)} onConfirm={resign} />}
    {consent === 'open' && <SheetDialog open kind="dialog" title="대회 알림을 받을까요?" onClose={() => setConsent('none')}>
      {reminder === 'declined' && <p role="status">알림에 동의하지 않았어요</p>}{reminder === 'failed' && <p role="alert">알림 설정을 저장하지 못했어요</p>}
      <button type="button" className="ait-primary" disabled={reminder === 'saving'} onClick={() => { void acceptConsent(); }}>{reminder === 'saving' ? '저장하는 중…' : '알림 받기'}</button>
      <button type="button" className="ait-text-action" disabled={reminder === 'saving'} onClick={() => setConsent('none')}>나중에</button>
    </SheetDialog>}
  </div>;
}
