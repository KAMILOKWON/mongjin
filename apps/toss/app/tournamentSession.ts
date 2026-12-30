import { DEFAULT_CONFIG } from '../../../src/core/config';
import { initialState, legalMoves } from '../../../src/core/rules';
import { applyMove } from '../../../src/core/apply';
import { getResult } from '../../../src/core/result';
import type { GameState, Move } from '../../../src/core/types';
import type { PracticeReceipt } from '../../../src/net/inboxProtocol';
import type { TournamentClientMessage, TournamentSnapshot } from '../../../src/net/tournamentProtocol';
import {
  recordPractice,
  reportTournamentEvent,
  TournamentConnection,
  type PracticeRecordReason,
  type TournamentAnalyticsKind,
} from '../src/net/tournament';
import { canPlayMove, isWaitingStatus, practiceRecordKey } from './tournamentModel';

/**
 * 앱 셸 뿌리에 한 번만 만들어 두는 대회 세션. 대회 화면이 사라져도 연결·대기·훈련판을 유지한다.
 * 화면은 이 세션의 상태를 구독해 그리기만 한다.
 */
export interface PracticeGame { id: string; state: GameState }
export type PracticeSave = { id: string; status: 'saving' | 'saved' | 'failed'; completedCount?: number } | null;
export type PendingCommand = 'register' | 'unregister' | 'join' | 'next' | 'pause';
/** 화면 진입 의도. 참가 신청은 진입 의도가 될 수 없고 사용자가 버튼을 눌러야만 보낸다. */
export type TournamentEntryIntent = 'view' | 'join';
export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

export interface ConnectionLike {
  connect(): void;
  close(): void;
  reconnect(): void;
  send(message: TournamentClientMessage): boolean;
  selectTournament(tournamentId: string | null): boolean;
  practiceMove(practiceId: string, moves: Move[], signal?: AbortSignal): Promise<Move>;
  sendPresence?(state?: 'foreground' | 'background'): boolean;
}

export interface SessionCallbacks {
  onSnapshot: (snapshot: TournamentSnapshot) => void;
  onStatus: (status: ConnectionStatus) => void;
  onError: (message: string) => void;
}

export interface SessionDeps {
  createConnection: (callbacks: SessionCallbacks, tournamentId: string | null) => ConnectionLike;
  record: (practiceId: string, moves: Move[], reason: PracticeRecordReason, options?: { keepalive?: boolean }) => Promise<PracticeReceipt>;
  report: (tournamentId: string, kind: TournamentAnalyticsKind) => Promise<boolean>;
  createId: () => string;
  now: () => number;
}

export interface SessionState {
  connection: ConnectionStatus;
  snapshot: TournamentSnapshot | null;
  /** 서버 시각 - 기기 시각. serverNow = Date.now() + offsetMs */
  offsetMs: number;
  error: string;
  pending: PendingCommand | null;
  pendingMove: boolean;
  practice: PracticeGame | null;
  /** 훈련판은 남아 있지만 지금은 두지 않는 상태(화면을 떠났거나 공식 대국 중). */
  practiceSuspended: boolean;
  practiceSave: PracticeSave;
  practiceError: string;
  /** 대회 상세 화면이 열려 있는지 */
  detailOpen: boolean;
  /** 문서가 화면에 보이는지 */
  visible: boolean;
}

const PENDING_TIMEOUT_MS = 8_000;

function defaultId(): string {
  const api = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (api?.randomUUID) return api.randomUUID();
  const bytes = Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const defaultDeps: SessionDeps = {
  createConnection: (callbacks, tournamentId) => new TournamentConnection(callbacks, tournamentId),
  record: recordPractice,
  report: (tournamentId, kind) => reportTournamentEvent(tournamentId, kind),
  createId: defaultId,
  now: () => Date.now(),
};

export function isPracticeOver(game: PracticeGame | null): boolean {
  return Boolean(game && getResult(game.state, DEFAULT_CONFIG));
}

export class TournamentSession {
  private s: SessionState = {
    connection: 'disconnected', snapshot: null, offsetMs: 0, error: '', pending: null, pendingMove: false,
    practice: null, practiceSuspended: false, practiceSave: null, practiceError: '',
    detailOpen: false,
    visible: typeof document === 'undefined' ? true : document.visibilityState !== 'hidden',
  };
  private readonly listeners = new Set<() => void>();
  private readonly deps: SessionDeps;
  private client: ConnectionLike | null = null;
  private requestedId: string | null = null;
  private inference: AbortController | null = null;
  private inferKey: string | null = null;
  private readonly recorded = new Set<string>();
  private readonly viewed = new Set<string>();
  private pendingTimer: ReturnType<typeof setTimeout> | null = null;
  private readySent: string | null = null;
  private sentMove: { matchId: string; ply: number } | null = null;
  private connectionGeneration = 0;
  private selectingId: string | null = null;
  private snapshotCurrent = false;
  private joinAfterRegister = false;
  private joinIntent = false;
  private entryHandled: string | null = null;
  private presenceKey: string | null = null;
  private unbind: (() => void) | null = null;

  constructor(deps: Partial<SessionDeps> = {}) {
    this.deps = { ...defaultDeps, ...deps };
  }

  getState = (): SessionState => this.s;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  serverNow(): number {
    return this.deps.now() + this.s.offsetMs;
  }

  /** 앱 셸이 시계 표시를 다시 그릴 때 사용한다. */
  tick() { this.set({}); }

  private set(patch: Partial<SessionState>) {
    this.s = { ...this.s, ...patch };
    this.listeners.forEach((listener) => listener());
  }

  /* ─── 화면 연결 ─────────────────────────────────────────── */

  /**
   * 대회 상세 화면이 열렸다. 연결이 없으면 만들고, 있으면 그대로 이어 쓴다.
   * 진입만으로는 신청하지 않는다. 신청은 화면의 참가 신청 버튼(register)만 보낸다.
   */
  attach(tournamentId: string | null = null, intent: TournamentEntryIntent = 'view') {
    const changed = tournamentId && tournamentId !== this.requestedId;
    if (changed) {
      this.suspendPractice();
      this.abortInference();
      this.entryHandled = null;
      this.set({ practice: null, practiceSuspended: false, practiceSave: null, practiceError: '' });
    }
    if (tournamentId) this.requestedId = tournamentId;
    this.joinIntent = intent === 'join';
    this.set({ detailOpen: true, error: '' });
    if (!this.client) this.startConnection();
    else if (changed && tournamentId && this.s.snapshot?.config?.id !== tournamentId) {
      this.suspendPractice();
      this.selectingId = tournamentId;
      this.snapshotCurrent = false;
      this.readySent = null;
      this.entryHandled = null;
      this.joinAfterRegister = false;
      this.set({ snapshot: null });
      this.client.selectTournament(tournamentId);
    }
    else if (this.joinIntent) this.client.selectTournament(this.requestedId);
    this.reconcile();
  }

  /** 대회 상세 화면이 닫혔다. 대기 중이면 연결과 대기를 유지하고 훈련은 멈춰 저장한다. */
  detach() {
    if (!this.s.detailOpen) return;
    this.joinIntent = false;
    this.joinAfterRegister = false;
    this.set({ detailOpen: false });
    this.reconcile();
    const snapshot = this.s.snapshot;
    if (this.client && (!snapshot || snapshot.status === 'idle' || snapshot.status === 'result')) this.closeConnection();
  }

  dispose() {
    this.unbind?.();
    this.unbind = null;
    const snapshot = this.s.snapshot;
    if (this.client && snapshot && isWaitingStatus(snapshot.status)) this.client.sendPresence?.('background');
    const game = this.s.practice;
    if (game && !isPracticeOver(game)) this.savePractice(game, 'interrupted', true);
    this.closeConnection(true);
    this.listeners.clear();
  }

  /** Document visibility changes presence; the server owns the queue. */
  bindDocument(doc: Document = document, win: Window = window) {
    this.unbind?.();
    const change = () => this.setVisible(doc.visibilityState !== 'hidden');
    const hide = () => this.setVisible(false);
    const show = () => this.setVisible(true);
    doc.addEventListener('visibilitychange', change);
    win.addEventListener('pagehide', hide);
    win.addEventListener('pageshow', show);
    this.unbind = () => {
      doc.removeEventListener('visibilitychange', change);
      win.removeEventListener('pagehide', hide);
      win.removeEventListener('pageshow', show);
    };
    this.setVisible(doc.visibilityState !== 'hidden');
  }

  setVisible(visible: boolean) {
    if (visible === this.s.visible) return;
    if (!visible) {
      const status = this.s.snapshot?.status;
      if (isWaitingStatus(status)) this.client?.sendPresence?.('background');
      this.joinAfterRegister = false;
      this.joinIntent = false;
      this.set({ visible: false });
    } else {
      this.set({ visible: true });
      this.client?.reconnect();
    }
    this.reconcile();
  }

  private startConnection() {
    const generation = ++this.connectionGeneration;
    this.client = this.deps.createConnection({
      onSnapshot: (snapshot) => { if (generation === this.connectionGeneration) this.onSnapshot(snapshot); },
      onStatus: (status) => { if (generation === this.connectionGeneration) this.onStatus(status); },
      onError: (message) => { if (generation === this.connectionGeneration) this.onError(message); },
    }, this.requestedId);
    this.set({ connection: 'connecting' });
    this.client.connect();
  }

  /** 연결 수명과 훈련판 수명은 다르다. 일반 화면 이동에서는 판과 저장 영수증을 보존한다. */
  private closeConnection(releasePractice = false) {
    ++this.connectionGeneration;
    this.client?.close();
    this.client = null;
    this.abortInference();
    this.clearPending();
    this.readySent = null;
    this.sentMove = null;
    this.selectingId = null;
    this.snapshotCurrent = false;
    this.joinAfterRegister = false;
    this.joinIntent = false;
    if (releasePractice) this.entryHandled = null;
    this.presenceKey = null;
    this.set({
      connection: 'disconnected', snapshot: null, pendingMove: false,
      practiceSuspended: Boolean(this.s.practice),
      ...(releasePractice ? { practice: null, practiceSuspended: false, practiceSave: null, practiceError: '' } : {}),
    });
  }

  reconnect() {
    this.client?.reconnect();
  }

  /* ─── 연결 콜백 ─────────────────────────────────────────── */

  private onStatus(status: ConnectionStatus) {
    if (status !== 'connected') { this.readySent = null; this.presenceKey = null; this.snapshotCurrent = false; }
    if (status === 'disconnected') { this.joinIntent = false; this.joinAfterRegister = false; }
    this.set({ connection: status });
    this.reconcile();
  }

  private onError(message: string) {
    this.clearPending();
    this.sentMove = null;
    this.joinAfterRegister = false;
    this.joinIntent = false;
    this.set({ error: message, pendingMove: false });
  }

  private onSnapshot(value: TournamentSnapshot) {
    if (this.selectingId && value.config?.id !== this.selectingId) return;
    this.selectingId = null;
    this.snapshotCurrent = this.s.connection === 'connected';
    // 기본 대회로 들어온 경우도 실제 ID를 보관해 같은 대회 복귀와 명시적 전환을 구분한다.
    if (value.config) this.requestedId = value.config.id;
    const previous = this.s.snapshot;
    const queueEnded = value.phase === 'finished' || value.pausedReason === 'background_expired' || value.pausedReason === 'ended';
    if (queueEnded) this.joinAfterRegister = false;
    // 대기를 벗어나거나 새 대기가 시작되면 훈련 상대의 늦은 응답은 버린다.
    if (value.status !== 'queued' || value.phase !== 'active' || value.queuedAt !== previous?.queuedAt) this.abortInference();
    this.clearPending();
    let pendingMove = this.s.pendingMove;
    if (!this.sentMove || value.match?.id !== this.sentMove.matchId ||
      value.match.status !== 'playing' || value.match.state.history.length > this.sentMove.ply) {
      this.sentMove = null;
      pendingMove = false;
    }
    this.set({ snapshot: value, offsetMs: value.serverNow - this.deps.now(), pendingMove });
    if (value.config && !this.viewed.has(value.config.id)) {
      this.viewed.add(value.config.id);
      void this.deps.report(value.config.id, 'view');
    }
    this.reconcile();
    if (this.joinAfterRegister && this.isActive() && value.registered && value.phase === 'active' && value.status === 'idle') {
      this.joinAfterRegister = false;
      this.command('join', { type: 'TOURNAMENT_JOIN' });
    }
    if (this.joinIntent) {
      this.joinIntent = false;
      if (this.isActive() && value.phase === 'active' && (value.status === 'idle' || value.status === 'result') && value.eligible) this.join();
    }
    if (!this.s.detailOpen && this.client && value.status === 'idle') this.closeConnection();
  }

  /* ─── 명령 ──────────────────────────────────────────────── */

  private clearPending() {
    if (this.pendingTimer !== null) clearTimeout(this.pendingTimer);
    this.pendingTimer = null;
    if (this.s.pending !== null) this.set({ pending: null });
  }

  /** 명령을 보내고 서버가 응답할 때까지 진행 상태를 보여준다. */
  private command(kind: PendingCommand, message: TournamentClientMessage): boolean {
    if (!this.client?.send(message)) {
      this.set({ error: '대회 연결을 확인해 주세요' });
      return false;
    }
    if (this.pendingTimer !== null) clearTimeout(this.pendingTimer);
    this.set({ error: '', pending: kind });
    this.pendingTimer = setTimeout(() => {
      this.pendingTimer = null;
      this.set({ pending: null, error: '서버 응답이 늦어요. 다시 시도해 주세요' });
    }, PENDING_TIMEOUT_MS);
    return true;
  }

  register() { return this.command('register', { type: 'TOURNAMENT_REGISTER' }); }
  registerAndJoin() { this.joinAfterRegister = true; if (!this.command('register', { type: 'TOURNAMENT_REGISTER' })) this.joinAfterRegister = false; }
  unregister() { this.joinIntent = false; this.joinAfterRegister = false; return this.command('unregister', { type: 'TOURNAMENT_UNREGISTER' }); }
  join() { return this.command('join', { type: 'TOURNAMENT_JOIN' }); }
  next() { return this.command('next', { type: 'TOURNAMENT_NEXT' }); }
  pause() { this.joinIntent = false; this.joinAfterRegister = false; return this.command('pause', { type: 'TOURNAMENT_PAUSE' }); }
  /** 결과 화면이나 대기 화면에서 응답을 기다리지 않고 멈춘다. */
  stopQuietly() {
    this.joinIntent = false;
    this.joinAfterRegister = false;
    this.client?.send({ type: 'TOURNAMENT_PAUSE' });
  }
  resign(matchId: string) {
    this.joinAfterRegister = false;
    return Boolean(this.client?.send({ type: 'TOURNAMENT_RESIGN', matchId }));
  }
  clearError() { this.set({ error: '' }); }
  setError(message: string) { this.set({ error: message }); }

  /** 공식 대국이나 훈련판에 수를 둔다. 서버 카운트다운이 끝나기 전에는 둘 수 없다. */
  playMove(move: Move): boolean {
    const snapshot = this.s.snapshot;
    const match = snapshot?.match;
    if (snapshot && match && (snapshot.status === 'preparing' || snapshot.status === 'countdown' || snapshot.status === 'playing')) {
      if (!this.isActive() || this.s.pendingMove || !canPlayMove(snapshot, this.serverNow())) return false;
      this.sentMove = { matchId: match.id, ply: match.state.history.length };
      if (!this.client?.send({ type: 'TOURNAMENT_MOVE', matchId: match.id, ply: match.state.history.length, move })) {
        this.sentMove = null;
        this.set({ error: '대회 연결을 확인해 주세요' });
        return false;
      }
      this.set({ pendingMove: true, error: '' });
      return true;
    }
    const game = this.s.practice;
    if (!game || this.s.practiceSuspended || !this.isQueued() || !this.isActive() || game.state.turn !== 'BLACK' || isPracticeOver(game)) return false;
    if (!legalMoves(game.state, DEFAULT_CONFIG).some((candidate) => JSON.stringify(candidate) === JSON.stringify(move))) return false;
    this.setPractice({ id: game.id, state: applyMove(game.state, move) });
    this.reconcile();
    return true;
  }

  /* ─── 훈련 ──────────────────────────────────────────────── */

  private isQueued(): boolean {
    const snapshot = this.s.snapshot;
    return Boolean(snapshot && snapshot.status === 'queued' && snapshot.phase === 'active');
  }

  private isActive(): boolean {
    return this.s.detailOpen && this.s.visible && this.s.connection === 'connected' && this.snapshotCurrent;
  }

  private abortInference() {
    this.inference?.abort();
    this.inference = null;
    this.inferKey = null;
  }

  private setPractice(game: PracticeGame | null) {
    this.set({ practice: game });
    if (game && isPracticeOver(game)) this.savePractice(game, 'completed');
  }

  private savePractice(game: PracticeGame, reason: PracticeRecordReason, keepalive = false) {
    if (game.state.history.length === 0) return;
    const key = practiceRecordKey(game.id, reason, game.state.history.length);
    if (this.recorded.has(key)) return;
    this.recorded.add(key);
    if (reason === 'completed') this.set({ practiceSave: { id: game.id, status: 'saving' } });
    void this.deps.record(game.id, game.state.history, reason, { keepalive }).then((receipt) => {
      if (reason === 'completed' && this.s.practice?.id === game.id) {
        this.set({ practiceSave: { id: game.id, status: 'saved', completedCount: receipt.completedCount } });
        this.reconcile();
      }
    }).catch(() => {
      this.recorded.delete(key);
      if (reason === 'completed' && this.s.practice?.id === game.id) this.set({ practiceSave: { id: game.id, status: 'failed' } });
    });
  }

  /** 새 훈련판을 시작한다. 자동 시작은 대기 진입마다 한 번만 일어난다. */
  startPractice() {
    if (!this.isQueued() || !this.isActive()) return;
    const previous = this.s.practice;
    if (previous && isPracticeOver(previous) && (this.s.practiceSave?.id !== previous.id || this.s.practiceSave.status !== 'saved')) return;
    if (previous && !isPracticeOver(previous)) this.savePractice(previous, 'interrupted');
    this.abortInference();
    const game = { id: this.deps.createId(), state: initialState(DEFAULT_CONFIG) };
    this.set({ practice: game, practiceSuspended: false, practiceSave: null, practiceError: '' });
    const id = this.s.snapshot?.config?.id;
    if (id) void this.deps.report(id, 'practice_start');
  }

  /** 훈련을 그만둔다. 같은 대기에서는 자동으로 다시 시작하지 않는다. */
  quitPractice() {
    const game = this.s.practice;
    if (!game) return;
    this.abortInference();
    this.savePractice(game, isPracticeOver(game) ? 'completed' : 'resign');
    this.set({ practice: null, practiceSuspended: false, practiceError: '' });
  }

  retrySave() {
    const game = this.s.practice;
    if (!game) return;
    this.recorded.delete(practiceRecordKey(game.id, 'completed', game.state.history.length));
    this.savePractice(game, 'completed');
  }

  retryPractice() {
    this.inferKey = null;
    this.set({ practiceError: '' });
    this.reconcile();
  }

  resumePractice() {
    if (!this.s.practice || !this.isQueued() || !this.isActive()) return;
    this.set({ practiceSuspended: false, practiceError: '' });
    this.reconcile();
  }

  /** 화면을 떠나거나 공식 대국이 잡히면 훈련판을 보관한다. 지금까지의 수는 중단 기록으로 남긴다. */
  private suspendPractice() {
    const game = this.s.practice;
    if (!game || this.s.practiceSuspended || isPracticeOver(game)) return;
    this.abortInference();
    this.savePractice(game, 'interrupted');
    this.set({ practiceSuspended: true, practiceError: '' });
  }

  private maybeInfer() {
    const game = this.s.practice;
    if (!game || this.s.practiceSuspended || !this.isQueued() || !this.isActive() || game.state.turn !== 'WHITE' || isPracticeOver(game)) return;
    const key = game.id + ':' + String(game.state.history.length);
    if (this.inferKey === key || !this.client) return;
    this.inferKey = key;
    const abort = new AbortController();
    this.inference = abort;
    this.set({ practiceError: '' });
    void this.client.practiceMove(game.id, game.state.history, abort.signal).then((move) => {
      const latest = this.s.practice;
      if (abort.signal.aborted || this.s.practiceSuspended || !latest || latest.id !== game.id || latest.state !== game.state) return;
      const legal = legalMoves(game.state, DEFAULT_CONFIG).find((candidate) => JSON.stringify(candidate) === JSON.stringify(move));
      if (!legal) { this.set({ practiceError: '훈련 수를 확인하지 못했어요' }); return; }
      this.setPractice({ id: game.id, state: applyMove(game.state, legal) });
      this.reconcile();
    }).catch((reason: unknown) => {
      if (abort.signal.aborted) return;
      this.set({ practiceError: reason instanceof Error ? reason.message : '훈련 연결을 확인해 주세요' });
    });
  }

  /* ─── 상태 맞추기 ───────────────────────────────────────── */

  private syncPresence() {
    const { snapshot, connection, visible, detailOpen } = this.s;
    if (!snapshot || !isWaitingStatus(snapshot.status) || connection !== 'connected' || !visible) {
      this.presenceKey = null;
      return;
    }
    const destination = detailOpen ? 'tournament' : 'app';
    const key = String(snapshot.queuedAt) + ':' + (snapshot.match?.id ?? '') + ':' + destination;
    if (this.presenceKey === key) return;
    if (this.client?.sendPresence?.()) this.presenceKey = key;
  }

  /** 스냅샷·화면·가시성이 바뀔 때마다 대기 복귀, 준비 완료, 훈련 자동 시작·재개를 한 곳에서 판단한다. */
  private reconcile() {
    const s = this.s;
    const snapshot = s.snapshot;
    const connected = s.connection === 'connected';

    this.syncPresence();

    // 준비 완료는 문서가 보이고 대회 상세가 열려 있을 때만 보낸다.
    const match = snapshot?.match;
    if (snapshot && match && snapshot.status === 'preparing' && match.status === 'preparing' && !match.ready &&
      s.detailOpen && s.visible && connected && this.snapshotCurrent && this.readySent !== match.id) {
      if (this.client?.send({ type: 'TOURNAMENT_READY', matchId: match.id })) this.readySent = match.id;
    }

    const queued = this.isQueued();
    if (!queued || !this.isActive()) {
      this.suspendPractice();
      return;
    }
    const game = this.s.practice;
    if (game && this.s.practiceSuspended && !isPracticeOver(game)) this.set({ practiceSuspended: false, practiceError: '' });
    const entry = String(snapshot!.queuedAt);
    if (this.entryHandled !== entry) {
      const current = this.s.practice;
      if (current && isPracticeOver(current) && (this.s.practiceSave?.id !== current.id || this.s.practiceSave.status !== 'saved')) return;
      this.entryHandled = entry;
      if (!current || isPracticeOver(current)) this.startPractice();
    }
    this.maybeInfer();
  }
}
