import type { GameState, Move, Player } from '../../../../packages/game-core/src';
import {
  INVITATION_FEATURE,
  type InvitationClientMessage,
  type InvitationServerMessage,
  type MatchInvitation,
  type ClientPresence,
  type InvitationCloseReason,
  type InvitationErrorCode,
} from '../../../../src/net/invitationProtocol';
import { resolveWsUrl } from './wsUrl';
import { getGameUserHash } from '../platform/gameUserKey';
import { getPreviousIdentity, markPreviousIdentityChecked } from '../platform/previousIdentity';

export type OnlineSide = Player;

export interface PlayerProfile {
  playerId: string;
  name: string;
  wins: number;
  losses: number;
  winRate: number;
  rating: number;
  rank: number;
  totalPlayers: number;
  legacyMigrationComplete?: boolean;
  hasPlayedMove?: boolean;
  showOnline?: boolean;
}

export interface LegacyProfileClaim {
  name: string;
  wins: number;
  losses: number;
  rating: number;
}

export interface OpponentProfile {
  name: string;
  rating: number;
  /** 서버가 Elo 기반으로 매칭한 AI 상대이면 true */
  isBot?: boolean;
}

export type OnlineMatchReason = 'goal' | 'capture' | 'surround' | 'no-moves' | 'forfeit' | 'timeout';

type ClientFeature = 'resume' | 'server-clock' | typeof INVITATION_FEATURE;
const CLIENT_FEATURES: ClientFeature[] = ['resume', 'server-clock', INVITATION_FEATURE];

export interface ResumedMatch {
  roomId: string;
  side: OnlineSide;
  matchKind: 'random' | 'bot' | 'friend';
  state: GameState;
  opponent: OpponentProfile | null;
  turnTimeLeftMs: number | null;
}

type StoredIdentity = { playerId: string; token: string; source?: 'toss' };

export type ServerMessage =
  | InvitationServerMessage
  | { type: 'IDENTITY'; playerId: string; token: string; profile: PlayerProfile }
  | { type: 'PROFILE'; profile: PlayerProfile }
  | { type: 'CREATED'; roomId: string; side: OnlineSide; state: GameState }
  | { type: 'JOINED'; roomId: string; side: OnlineSide; state: GameState }
  | {
      type: 'MATCH_FOUND';
      roomId: string;
      side: OnlineSide;
      state: GameState;
      opponent: OpponentProfile;
      turnTimeLeftMs?: number | null;
      matchKind?: 'random' | 'friend';
    }
  | { type: 'REMATCH_REQUESTED'; roomId: string }
  | { type: 'REMATCH_UNAVAILABLE'; roomId: string }
  | {
      type: 'MATCH_RESULT';
      winner: OnlineSide;
      reason: OnlineMatchReason;
      profile: PlayerProfile;
    }
  | { type: 'QUEUE_LEFT' }
  | { type: 'STATE'; state: GameState; turnTimeLeftMs?: number | null }
  | { type: 'OPPONENT_LEFT' }
  | { type: 'OPPONENT_DISCONNECTED'; graceMs: number }
  | { type: 'OPPONENT_RECONNECTED'; turnTimeLeftMs?: number | null }
  | ({ type: 'RESUMED' } & ResumedMatch)
  | {
      type: 'RESUME_FAILED';
      roomId: string | null;
      result: { roomId: string; winner: OnlineSide; reason: OnlineMatchReason } | null;
      profile: PlayerProfile;
    }
  | { type: 'LOGGED_OUT'; message?: string }
  | { type: 'UNLINKED'; message?: string }
  | { type: 'ERROR'; message: string };

export type ClientMessage =
  | InvitationClientMessage
  | {
      type: 'HELLO';
      playerId?: string;
      token?: string;
      gameUserHash?: string;
      previousIdentity?: { playerId: string; token: string };
      features: ClientFeature[];
    }
  | { type: 'RESUME'; roomId?: string }
  | { type: 'REMATCH'; roomId: string }
  | { type: 'GET_PROFILE' }
  | { type: 'FIRST_MOVE_PLAYED' }
  | { type: 'UPDATE_PROFILE'; name: string }
  | { type: 'MIGRATE_LEGACY_PROFILE'; legacyProfile: LegacyProfileClaim }
  | { type: 'MATCHMAKE' }
  | { type: 'MATCHMAKE_BOT' }
  | { type: 'CANCEL_MATCHMAKING' }
  | { type: 'CREATE' }
  | { type: 'JOIN'; roomId: string }
  | { type: 'MOVE'; move: Move }
  | { type: 'RESIGN' };

export interface OnlineCallbacks {
  /** turnTimeLeftMs가 있으면 서버가 시계를 관리한다(구버전 서버는 보내지 않는다). */
  onState: (state: GameState, turnTimeLeftMs?: number | null) => void;
  onJoined: (roomId: string, side: OnlineSide) => void;
  onMatchFound: (roomId: string, side: OnlineSide, opponent: OpponentProfile, matchKind?: 'random' | 'friend') => void;
  /** 끝난 친구 대전의 상대가 재대결을 눌렀다. */
  onRematchRequested?: () => void;
  /** 상대가 나가 재대결할 수 없다. */
  onRematchUnavailable?: () => void;
  onMatchResult: (winner: OnlineSide, reason: OnlineMatchReason) => void;
  onProfile: (profile: PlayerProfile) => void;
  onOpponentLeft: () => void;
  onMatchmakingTimeout: () => void;
  onError: (message: string) => void;
  onStatus: (message: string) => void;
  /** 토스 연결 해제 등으로 서버가 세션을 무효화했을 때. identity는 이미 삭제된 상태다. */
  onLoggedOut?: (message: string) => void;
  /** 대국 중 연결이 끊겨 자동 재접속을 시작했다. */
  onConnectionLost?: () => void;
  onResumed?: (match: ResumedMatch) => void;
  /** 돌아갈 대국이 없다. 끝난 결과를 알면 함께 준다. 재접속 시간을 넘기면 result 없이 온다. */
  onResumeFailed?: (result: { winner: OnlineSide; reason: OnlineMatchReason } | null) => void;
  onOpponentDisconnected?: (graceMs: number) => void;
  onOpponentReconnected?: () => void;
  onInvitation?: (invitation: MatchInvitation, direction: 'incoming' | 'outgoing') => void;
  onInvitationClosed?: (invitationId: string, reason: InvitationCloseReason) => void;
  onInvitationError?: (code: InvitationErrorCode, invitationId?: string) => void;
  onOnlineVisibility?: (showOnline: boolean) => void;
  onDisconnected?: () => void;
}

/** 서버가 끊긴 이용자의 자리를 지켜 주는 시간(서버 기본값과 같다). 이 뒤에는 재접속을 멈춘다. */
export const RESUME_WINDOW_MS = 60_000;
const RESUME_RETRY_MS = [500, 1_000, 2_000, 3_000, 5_000];
/** 화면이 다시 보일 때 예전 연결이 살아 있는지 확인하는 대기 시간 */
const PROBE_TIMEOUT_MS = 3_000;

const CONNECT_TIMEOUT_MS = 45_000;
const CONNECT_RETRIES = 3;
export const MATCHMAKING_TIMEOUT_MS = 5_000;
const IDENTITY_STORAGE_KEY = 'mongjin.online.identity.v1';

function loadIdentity(): StoredIdentity | null {
  try {
    const value = JSON.parse(localStorage.getItem(IDENTITY_STORAGE_KEY) ?? 'null') as StoredIdentity | null;
    return value?.playerId && value?.token ? value : null;
  } catch {
    return null;
  }
}

export function saveIdentity(identity: StoredIdentity) {
  try {
    const existing = loadIdentity();
    const next: StoredIdentity = {
      playerId: identity.playerId,
      token: identity.token,
      source:
        identity.source ??
        (existing?.playerId === identity.playerId ? existing.source : undefined),
    };
    localStorage.setItem(IDENTITY_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // 저장소를 쓸 수 없는 WebView에서도 현재 세션 플레이는 허용한다.
  }
}

/** 로컬에 저장된 온라인 identity가 있는지 */
export function hasIdentity(): boolean {
  return loadIdentity() !== null;
}

export function storedPlayerId(): string | null {
  return loadIdentity()?.playerId ?? null;
}

/** 대회 소켓 HELLO와 연습 요청이 일반 대국과 같은 저장 신원을 쓰게 한다. */
export function storedCredentials(): { playerId: string; token: string } | null {
  const identity = loadIdentity();
  return identity ? { playerId: identity.playerId, token: identity.token } : null;
}

/** 앱인토스 미니앱에서 토스 로그인으로 발급된 세션인지 */
export function hasTossIdentity(): boolean {
  return loadIdentity()?.source === 'toss';
}

export function clearIdentity() {
  try {
    localStorage.removeItem(IDENTITY_STORAGE_KEY);
  } catch {
    // 저장소 접근 실패는 무시한다.
  }
}

export class OnlineClient {
  private ws: WebSocket | null = null;
  private connecting: Promise<void> | null = null;
  private connectionVersion = 0;
  private roomId: string | null = null;
  private side: OnlineSide | null = null;
  private queued = false;
  private matchmakingTimer: number | null = null;
  private authenticated = false;
  /** 이번 연결의 HELLO에 이전 저장소 신분을 실었는지 */
  private sentPreviousIdentity = false;
  /** 서버에서 진행 중인 대국. 연결이 끊기면 이 방으로 돌아간다. */
  private activeRoomId: string | null = null;
  /** 마지막으로 끝난 대국의 방. 친구 대전 재대결에 쓴다. */
  private finishedRoomId: string | null = null;
  private resumeStartedAt: number | null = null;
  private resumeTimer: number | null = null;
  private resumeAttempt = 0;
  /** 받은 메시지 수. 연결 확인 요청 뒤 늘었는지로 소켓이 살아 있는지 판단한다. */
  private receivedCount = 0;
  private presence: ClientPresence = 'idle';
  private awaitingInvitationMatch = false;
  private pendingInvitationId: string | null = null;
  private matchedInvitationId: string | null = null;
  private documentVisible = typeof document === 'undefined' || document.visibilityState === 'visible';
  private visibilityRequest: {
    showOnline: boolean;
    timer: number;
    resolve: () => void;
    reject: (error: Error) => void;
  } | null = null;

  constructor(
    private callbacks: OnlineCallbacks,
    private url = resolveWsUrl(),
  ) {}

  get connected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  get currentRoomId(): string | null {
    return this.roomId;
  }

  get mySide(): OnlineSide | null {
    return this.side;
  }

  get isQueued(): boolean {
    return this.queued;
  }

  connect(): Promise<void> {
    if (this.connected) return Promise.resolve();
    if (this.connecting) return this.connecting;

    const version = this.connectionVersion;
    let lastError: Error | null = null;
    const attempt = (n: number): Promise<void> =>
      new Promise((resolve, reject) => {
        if (!this.resuming) this.callbacks.onStatus(n > 1 ? `서버 연결 재시도 (${n}/${CONNECT_RETRIES})…` : '서버 연결 중…');
        const ws = new WebSocket(this.url);
        this.ws = ws;
        let settled = false;
        const timer = window.setTimeout(() => {
          if (settled) return;
          settled = true;
          ws.close();
          reject(new Error('connect timeout'));
        }, CONNECT_TIMEOUT_MS);

        ws.onopen = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          const identity = loadIdentity();
          const gameUserHash = getGameUserHash();
          this.authenticated = false;
          const previousIdentity = getPreviousIdentity();
          this.sentPreviousIdentity = previousIdentity !== undefined;
          this.send({
            type: 'HELLO',
            ...identity,
            ...(gameUserHash ? { gameUserHash } : {}),
            ...(previousIdentity ? { previousIdentity } : {}),
            features: CLIENT_FEATURES,
          });
          if (!this.resuming) this.callbacks.onStatus('서버에 연결됨');
          resolve();
        };

        ws.onerror = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          reject(new Error('ws connect failed'));
        };

        ws.onclose = () => {
          if (!settled) {
            settled = true;
            window.clearTimeout(timer);
            reject(new Error('ws closed before open'));
          } else if (this.ws === ws) {
            this.authenticated = false;
            const wasQueued = this.queued;
            this.roomId = null;
            this.side = null;
            this.queued = false;
            this.awaitingInvitationMatch = false;
            this.pendingInvitationId = null;
            this.matchedInvitationId = null;
            this.clearMatchmakingTimer();
            this.ws = null;
            this.rejectVisibilityRequest(new Error('connection closed'));
            this.callbacks.onDisconnected?.();
            // 내부 연결 상태를 사용자에게 노출하지 않는다. 매칭 중 끊겼다면
            // 기다리게 두지 않고 기록된 상대와 즉시 자연스럽게 이어간다.
            if (!this.resuming) this.callbacks.onStatus('');
            if (wasQueued) this.callbacks.onMatchmakingTimeout();
            // 대국 중 예상치 못한 종료는 같은 방으로 자동 재접속한다.
            if (this.activeRoomId && this.documentVisible) this.beginResume();
          }
        };

        ws.onmessage = (ev) => {
          if (this.ws !== ws) return;
          this.receivedCount += 1;
          try {
            this.handleMessage(JSON.parse(String(ev.data)) as ServerMessage);
          } catch {
            this.callbacks.onError('서버 응답을 읽을 수 없습니다');
          }
        };
      });

    const run = async (): Promise<void> => {
      for (let i = 1; i <= CONNECT_RETRIES; i++) {
        try {
          await attempt(i);
          return;
        } catch (err) {
          lastError = err instanceof Error ? err : new Error('connect failed');
          this.ws = null;
          if (version !== this.connectionVersion) throw lastError;
          if (i < CONNECT_RETRIES) await new Promise((r) => window.setTimeout(r, 1500 * i));
        }
      }
      if (!this.resuming) this.callbacks.onError('온라인 서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.');
      throw lastError ?? new Error('connect failed');
    };

    this.connecting = run().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  disconnect() {
    this.authenticated = false;
    this.connectionVersion += 1;
    this.stopResume();
    this.activeRoomId = null;
    this.finishedRoomId = null;
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onclose = null;
      ws.onmessage = null;
      ws.close();
    }
    this.roomId = null;
    this.side = null;
    this.queued = false;
    this.clearMatchmakingTimer();
    this.awaitingInvitationMatch = false;
    this.pendingInvitationId = null;
    this.matchedInvitationId = null;
    this.rejectVisibilityRequest(new Error('connection closed'));
    this.callbacks.onDisconnected?.();
  }

  updatePresence(state: ClientPresence) {
    this.presence = state;
    if (this.connected) this.send({ type: 'UPDATE_PRESENCE', state });
  }

  setDocumentVisible(visible: boolean) {
    if (this.documentVisible === visible) return;
    this.documentVisible = visible;
    if (!visible) {
      this.stopResume();
      return;
    }
    if (this.activeRoomId && this.roomId !== this.activeRoomId) this.beginResume();
  }

  async setOnlineVisibility(showOnline: boolean): Promise<void> {
    await this.connect();
    this.rejectVisibilityRequest(new Error('visibility request replaced'));
    return new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        if (this.visibilityRequest?.timer !== timer) return;
        this.visibilityRequest = null;
        reject(new Error('visibility update timed out'));
      }, 10_000);
      this.visibilityRequest = { showOnline, timer, resolve, reject };
      if (!this.send({ type: 'SET_ONLINE_VISIBILITY', showOnline })) {
        window.clearTimeout(timer);
        this.visibilityRequest = null;
        reject(new Error('connection closed'));
      }
    });
  }

  async sendInvitation(playerId: string) {
    await this.connect();
    this.send({ type: 'SEND_INVITATION', playerId });
  }

  async respondInvitation(invitationId: string, accept: boolean) {
    await this.connect();
    if (accept) this.awaitingInvitationMatch = true;
    this.send({ type: 'RESPOND_INVITATION', invitationId, accept });
  }

  async cancelInvitation(invitationId: string) {
    await this.connect();
    this.send({ type: 'CANCEL_INVITATION', invitationId });
  }

  /** Acceptance atomically clears the server queue; stop local fallback without sending a competing cancel. */
  prepareAcceptedInvitationMatch() {
    this.clearMatchmakingTimer();
    this.queued = false;
    this.awaitingInvitationMatch = true;
  }

  async getProfile() {
    await this.connect();
    this.send({ type: 'GET_PROFILE' });
  }

  async updateProfile(name: string) {
    await this.connect();
    this.send({ type: 'UPDATE_PROFILE', name });
  }

  async migrateLegacyProfile(legacyProfile: LegacyProfileClaim) {
    await this.connect();
    this.send({ type: 'MIGRATE_LEGACY_PROFILE', legacyProfile });
  }

  async startMatchmaking() {
    await this.connect();
    this.clearMatchmakingTimer();
    this.queued = true;
    this.callbacks.onStatus('랜덤 상대를 찾는 중…');
    this.send({ type: 'MATCHMAKE' });
    this.matchmakingTimer = window.setTimeout(() => {
      if (!this.queued) return;
      this.cancelMatchmaking();
      this.callbacks.onMatchmakingTimeout();
    }, MATCHMAKING_TIMEOUT_MS);
  }

  async startBotMatch() {
    await this.connect();
    this.clearMatchmakingTimer();
    this.queued = false;
    this.callbacks.onStatus('상대를 연결하는 중…');
    this.send({ type: 'MATCHMAKE_BOT' });
  }

  cancelMatchmaking() {
    this.clearMatchmakingTimer();
    if (this.connected) this.send({ type: 'CANCEL_MATCHMAKING' });
    this.queued = false;
  }

  async createRoom() {
    await this.connect();
    this.send({ type: 'CREATE' });
  }

  async joinRoom(roomId: string) {
    await this.connect();
    this.send({ type: 'JOIN', roomId: roomId.trim().toUpperCase() });
  }

  private get resuming(): boolean {
    return this.resumeStartedAt !== null;
  }

  /**
   * 화면이 다시 보일 때 부른다. 잠든 사이 끊긴 소켓이 OPEN으로 남는 WebView가 있어
   * 짧게 응답을 확인하고, 응답이 없으면 새 연결로 자리를 되찾는다.
   */
  async checkConnection(): Promise<void> {
    if (!this.documentVisible) return;
    if (!this.activeRoomId) return;
    if (!this.connected) { this.beginResume(); return; }
    const before = this.receivedCount;
    const ws = this.ws;
    this.send({ type: 'GET_PROFILE' });
    await new Promise((resolve) => window.setTimeout(resolve, PROBE_TIMEOUT_MS));
    if (!this.documentVisible || !this.activeRoomId || this.ws !== ws || this.receivedCount > before) return;
    this.ws = null;
    if (ws) {
      ws.onclose = null;
      ws.onmessage = null;
      ws.close();
    }
    this.beginResume();
  }

  private beginResume() {
    if (!this.activeRoomId || this.resumeTimer !== null) return;
    if (this.resumeStartedAt === null) {
      this.resumeStartedAt = Date.now();
      this.resumeAttempt = 0;
      this.callbacks.onConnectionLost?.();
    }
    this.scheduleResume(0);
  }

  private scheduleResume(delayMs: number) {
    this.resumeTimer = window.setTimeout(() => {
      this.resumeTimer = null;
      void this.tryResume();
    }, delayMs);
  }

  private async tryResume() {
    const roomId = this.activeRoomId;
    if (!this.documentVisible || !roomId || this.resumeStartedAt === null) return;
    if (Date.now() - this.resumeStartedAt > RESUME_WINDOW_MS) {
      this.activeRoomId = null;
      this.stopResume();
      this.callbacks.onResumeFailed?.(null);
      return;
    }
    try {
      await this.connect();
      if (!this.documentVisible || this.resumeStartedAt === null || this.activeRoomId !== roomId) return;
      this.send({ type: 'RESUME', roomId });
    } catch {
      if (!this.documentVisible || this.resumeStartedAt === null) return;
      const delay = RESUME_RETRY_MS[Math.min(this.resumeAttempt, RESUME_RETRY_MS.length - 1)]!;
      this.resumeAttempt += 1;
      if (this.activeRoomId === roomId) this.scheduleResume(delay);
    }
  }

  private stopResume() {
    if (this.resumeTimer !== null) window.clearTimeout(this.resumeTimer);
    this.resumeTimer = null;
    this.resumeStartedAt = null;
    this.resumeAttempt = 0;
  }

  /** 끝난 친구 대전을 같은 친구와 다시 둔다. 두 사람이 모두 요청하면 서버가 새 판을 연다. */
  requestRematch(): boolean {
    if (!this.finishedRoomId || !this.connected) return false;
    this.send({ type: 'REMATCH', roomId: this.finishedRoomId });
    return true;
  }

  sendMove(move: Move) {
    this.send({ type: 'MOVE', move });
  }

  /** 서버에 항복을 알려 상대에게 패배로 기록한다 */
  sendResign() {
    this.send({ type: 'RESIGN' });
  }

  /** Onboarding metadata only. Sent after an authenticated PROFILE, never used for rewards. */
  reportFirstMovePlayed() {
    if (!this.authenticated || !this.connected) return false;
    this.send({ type: 'FIRST_MOVE_PLAYED' });
    return true;
  }

  private send(msg: ClientMessage): boolean {
    if (!this.connected) {
      this.callbacks.onError('서버에 연결되어 있지 않습니다');
      return false;
    }
    this.ws!.send(JSON.stringify(msg));
    return true;
  }

  private clearMatchmakingTimer() {
    if (this.matchmakingTimer !== null) window.clearTimeout(this.matchmakingTimer);
    this.matchmakingTimer = null;
  }

  private rejectVisibilityRequest(error: Error) {
    const request = this.visibilityRequest;
    if (!request) return;
    window.clearTimeout(request.timer);
    this.visibilityRequest = null;
    request.reject(error);
  }

  private handleMessage(msg: ServerMessage) {
    switch (msg.type) {
      case 'IDENTITY':
        this.authenticated = true;
        saveIdentity({ playerId: msg.playerId, token: msg.token });
        if (this.sentPreviousIdentity) {
          this.sentPreviousIdentity = false;
          markPreviousIdentityChecked();
        }
        // The server sends IDENTITY only after resolving or creating the durable identity.
        // Sending presence here avoids unauthenticated updates racing HELLO persistence.
        this.send({ type: 'UPDATE_PRESENCE', state: this.presence });
        this.callbacks.onProfile(msg.profile);
        break;
      case 'PROFILE':
        this.callbacks.onProfile(msg.profile);
        break;
      case 'INVITATION':
        this.pendingInvitationId = msg.invitation.id;
        this.callbacks.onInvitation?.(msg.invitation, msg.direction);
        break;
      case 'INVITATION_CLOSED':
        {
          const matchAlreadyStarted = this.matchedInvitationId === msg.invitationId;
          if (this.pendingInvitationId === msg.invitationId) this.pendingInvitationId = null;
          if (this.matchedInvitationId === msg.invitationId) this.matchedInvitationId = null;
          if (msg.reason === 'accepted' && !matchAlreadyStarted) this.prepareAcceptedInvitationMatch();
          else if (msg.reason !== 'accepted') this.awaitingInvitationMatch = false;
        }
        this.callbacks.onInvitationClosed?.(msg.invitationId, msg.reason);
        break;
      case 'INVITATION_ERROR':
        if (msg.code === 'SAVE_FAILED' && this.visibilityRequest && msg.invitationId === undefined) {
          this.rejectVisibilityRequest(new Error(msg.code));
        }
        if (msg.invitationId === undefined || this.awaitingInvitationMatch) this.awaitingInvitationMatch = false;
        this.callbacks.onInvitationError?.(msg.code, msg.invitationId);
        break;
      case 'ONLINE_VISIBILITY': {
        const request = this.visibilityRequest;
        if (request && request.showOnline === msg.showOnline) {
          window.clearTimeout(request.timer);
          this.visibilityRequest = null;
          request.resolve();
        }
        this.callbacks.onOnlineVisibility?.(msg.showOnline);
        break;
      }
      case 'CREATED':
      case 'JOINED':
        this.clearMatchmakingTimer();
        this.queued = false;
        this.roomId = msg.roomId;
        this.side = msg.side;
        this.callbacks.onJoined(msg.roomId, msg.side);
        this.callbacks.onState(msg.state);
        this.callbacks.onStatus(
          msg.type === 'CREATED'
            ? '상대를 기다리는 중'
            : `입장 코드: ${msg.roomId}`,
        );
        break;
      case 'MATCH_FOUND':
        // A delayed random/bot match must not overtake an invitation the server accepted.
        if (this.awaitingInvitationMatch && msg.matchKind !== 'friend') break;
        if (msg.matchKind === 'friend') {
          if (this.pendingInvitationId) this.matchedInvitationId = this.pendingInvitationId;
          this.awaitingInvitationMatch = false;
        }
        this.clearMatchmakingTimer();
        this.queued = false;
        this.roomId = msg.roomId;
        this.side = msg.side;
        this.activeRoomId = msg.roomId;
        this.finishedRoomId = null;
        this.callbacks.onMatchFound(msg.roomId, msg.side, msg.opponent, msg.matchKind);
        this.callbacks.onState(msg.state, msg.turnTimeLeftMs);
        this.callbacks.onStatus(
          `대국 상대: ${msg.opponent.name}`,
        );
        break;
      case 'MATCH_RESULT':
        this.finishedRoomId = this.activeRoomId ?? this.roomId;
        this.activeRoomId = null;
        this.stopResume();
        this.callbacks.onProfile(msg.profile);
        this.callbacks.onMatchResult(msg.winner, msg.reason);
        break;
      case 'QUEUE_LEFT':
        this.clearMatchmakingTimer();
        this.queued = false;
        // Queue cleanup can precede a new match; keep the current connection status.
        break;
      case 'STATE':
        this.callbacks.onState(msg.state, msg.turnTimeLeftMs);
        break;
      case 'OPPONENT_LEFT':
        this.activeRoomId = null;
        this.callbacks.onOpponentLeft();
        break;
      case 'REMATCH_REQUESTED':
        if (msg.roomId === this.finishedRoomId) this.callbacks.onRematchRequested?.();
        break;
      case 'REMATCH_UNAVAILABLE':
        if (msg.roomId === this.finishedRoomId) {
          this.finishedRoomId = null;
          this.callbacks.onRematchUnavailable?.();
        }
        break;
      case 'OPPONENT_DISCONNECTED':
        this.callbacks.onOpponentDisconnected?.(msg.graceMs);
        break;
      case 'OPPONENT_RECONNECTED':
        this.callbacks.onOpponentReconnected?.();
        break;
      case 'RESUMED': {
        this.stopResume();
        this.roomId = msg.roomId;
        this.side = msg.side;
        this.activeRoomId = msg.roomId;
        const { type: _type, ...match } = msg;
        this.callbacks.onResumed?.(match);
        break;
      }
      case 'RESUME_FAILED':
        if (msg.roomId && msg.roomId !== this.activeRoomId) break;
        this.activeRoomId = null;
        this.stopResume();
        this.callbacks.onProfile(msg.profile);
        this.callbacks.onResumeFailed?.(msg.result ? { winner: msg.result.winner, reason: msg.result.reason } : null);
        break;
      case 'LOGGED_OUT':
      case 'UNLINKED': {
        this.authenticated = false;
        this.clearMatchmakingTimer();
        clearIdentity();
        this.activeRoomId = null;
        this.stopResume();
        this.roomId = null;
        this.side = null;
        this.queued = false;
        const message =
          msg.message ??
          (msg.type === 'UNLINKED'
            ? '토스 연결이 해제되어 다시 로그인해야 해요'
            : '로그아웃되었어요');
        if (this.callbacks.onLoggedOut) this.callbacks.onLoggedOut(message);
        else this.callbacks.onError(message);
        break;
      }
      case 'ERROR':
        this.clearMatchmakingTimer();
        this.queued = false;
        this.callbacks.onError(msg.message);
        break;
    }
  }
}
