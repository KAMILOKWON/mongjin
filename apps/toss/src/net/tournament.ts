import type { Move } from '../../../../src/core/types';
import {
  TOURNAMENT_PRACTICE_MOVE_PATH,
  TOURNAMENT_PRACTICE_RECORD_PATH,
  TOURNAMENT_PROTOCOL_VERSION,
  TOURNAMENT_STATUS_PATH,
  type TournamentClientMessage,
  type TournamentPublicStatus,
  type TournamentSnapshot,
} from '../../../../src/net/tournamentProtocol';
import type { PracticeReceipt } from '../../../../src/net/inboxProtocol';
import { clearIdentity, saveIdentity, storedCredentials } from './online';
import { resolveHttpUrl, resolveWsUrl } from './wsUrl';

const OPEN_TIMEOUT_MS = 45_000;
const AUTH_TIMEOUT_MS = 15_000;
const MAX_ATTEMPTS = 3;
const RETRY_BASE_MS = 1_500;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isCoord(value: unknown): value is { r: number; c: number } {
  return isRecord(value) && Number.isInteger(value.r) && Number.isInteger(value.c);
}

function isMove(value: unknown): value is Move {
  if (!isRecord(value)) return false;
  if (value.kind === 'PLACE') return isCoord(value.to);
  if (value.kind === 'MOVE') return isCoord(value.from) && isCoord(value.to);
  return false;
}

function isPublicStatus(value: unknown): value is TournamentPublicStatus {
  return (
    isRecord(value) &&
    value.protocolVersion === TOURNAMENT_PROTOCOL_VERSION &&
    typeof value.phase === 'string' &&
    typeof value.serverNow === 'number' &&
    typeof value.entrantCount === 'number' &&
    (value.config === null || isRecord(value.config))
  );
}

function isSnapshot(value: unknown): value is TournamentSnapshot {
  return (
    isRecord(value) &&
    value.protocolVersion === TOURNAMENT_PROTOCOL_VERSION &&
    typeof value.phase === 'string' &&
    typeof value.serverNow === 'number' &&
    typeof value.eligible === 'boolean' &&
    typeof value.registered === 'boolean' &&
    typeof value.joined === 'boolean' &&
    typeof value.status === 'string' &&
    Array.isArray(value.standings)
  );
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function safeServerText(message: unknown, fallback: string): string {
  if (typeof message !== 'string') return fallback;
  const trimmed = message.trim();
  if (!trimmed) return fallback;
  const token = storedCredentials()?.token;
  if (token && trimmed.includes(token)) return fallback;
  return trimmed;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    const text = await response.text();
    if (!text) return null;
    return JSON.parse(text) as unknown;
  } catch (error) {
    if (isAbortError(error)) throw error;
    return null;
  }
}

export async function fetchTournamentStatus(signal?: AbortSignal, tournamentId?: string | null): Promise<TournamentPublicStatus> {
  let response: Response;
  try {
    const query = tournamentId ? `?tournamentId=${encodeURIComponent(tournamentId)}` : '';
    response = await fetch(resolveHttpUrl() + TOURNAMENT_STATUS_PATH + query, {
      method: 'GET',
      signal,
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
  } catch (error) {
    if (isAbortError(error) || signal?.aborted) throw error;
    throw new Error('대회 상태를 불러오지 못했어요');
  }
  if (signal?.aborted) throw new DOMException('The operation was aborted.', 'AbortError');
  if (!response.ok) throw new Error('대회 상태를 불러오지 못했어요');
  const body = await readJson(response);
  if (!isPublicStatus(body)) throw new Error('대회 상태를 확인할 수 없어요');
  return body;
}

function practiceFailureMessage(status: number, code: unknown): string {
  switch (code) {
    case 'NOT_QUEUED':
      return '연습은 대회 대기 중에만 할 수 있어요';
    case 'NO_LONGER_QUEUED':
      return '공식 경기가 시작되어 연습을 멈췄어요';
    case 'INVALID_PRACTICE':
    case 'INVALID_REQUEST':
      return '연습 대국을 진행할 수 없어요';
    case 'PRACTICE_BUSY':
      return '연습 요청이 몰려 있어요. 잠시 후 다시 시도해 주세요';
    case 'PRACTICE_UNAVAILABLE':
      return '연습 상대를 불러오지 못했어요';
    case 'BODY_TOO_LARGE':
      return '연습 요청이 너무 커요';
    case 'METHOD_NOT_ALLOWED':
      return '연습 요청을 보내지 못했어요';
    default:
      break;
  }
  if (status === 401) return '연습은 대회 대기 중에만 할 수 있어요';
  if (status === 409) return '공식 경기가 시작되어 연습을 멈췄어요';
  if (status === 429) return '연습 요청이 몰려 있어요. 잠시 후 다시 시도해 주세요';
  if (status === 503) return '연습 상대를 불러오지 못했어요';
  return '연습 수를 받지 못했어요';
}

/** 연습 수는 HTTP로만 받고, 대회 소켓이나 공식 기록에 넣지 않는다. practiceId는 판마다 하나로 고정한다. */
async function requestPracticeMove(practiceId: string, moves: Move[], signal?: AbortSignal): Promise<Move> {
  const identity = storedCredentials();
  if (!identity) throw new Error('프로필 연결을 먼저 완료해 주세요');
  let response: Response;
  try {
    response = await fetch(resolveHttpUrl() + TOURNAMENT_PRACTICE_MOVE_PATH, {
      method: 'POST',
      signal,
      cache: 'no-store',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId: identity.playerId, token: identity.token, practiceId, moves }),
    });
  } catch (error) {
    if (isAbortError(error) || signal?.aborted) throw error;
    throw new Error('연습 대국에 연결하지 못했어요');
  }
  if (signal?.aborted) throw new DOMException('The operation was aborted.', 'AbortError');
  const body = await readJson(response);
  const payload = isRecord(body) ? body : null;
  const move = payload?.move;
  if (!response.ok || payload?.model !== 'Mandako' || !isMove(move)) {
    throw new Error(practiceFailureMessage(response.status, payload?.error));
  }
  return move;
}

export type PracticeRecordReason = 'completed' | 'interrupted' | 'resign';

export const TOURNAMENT_ANALYTICS_PATH = '/tournament/analytics';
export type TournamentAnalyticsKind = 'view' | 'invite' | 'practice_start';

/**
 * 대회 이용 통계. 실패해도 화면과 대국에는 영향이 없도록 오류를 삼키고 성공 여부만 돌려준다.
 * 서버가 대회 ID를 tournamentId와 eventId 두 곳에서 받으므로 같은 값을 보낸다.
 */
export async function reportTournamentEvent(
  tournamentId: string,
  kind: TournamentAnalyticsKind,
  fetcher: typeof fetch = fetch,
): Promise<boolean> {
  const identity = storedCredentials();
  if (!identity || !tournamentId) return false;
  try {
    const response = await fetcher(resolveHttpUrl() + TOURNAMENT_ANALYTICS_PATH, {
      method: 'POST',
      cache: 'no-store',
      keepalive: true,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId: identity.playerId, token: identity.token, tournamentId, eventId: tournamentId, kind }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export function isPracticeReceipt(value: unknown): value is PracticeReceipt {
  return (
    isRecord(value) &&
    value.saved === true &&
    typeof value.completed === 'boolean' &&
    typeof value.completedCount === 'number' &&
    Number.isFinite(value.completedCount)
  );
}

/**
 * 연습 기록 저장. 영수증(saved:true)을 받은 경우에만 성공으로 돌려준다.
 * 화면을 떠나는 중에도 보낼 수 있도록 keepalive를 켤 수 있다.
 */
export async function recordPractice(
  practiceId: string,
  moves: Move[],
  reason: PracticeRecordReason,
  options: { keepalive?: boolean; signal?: AbortSignal } = {},
): Promise<PracticeReceipt> {
  const identity = storedCredentials();
  if (!identity) throw new Error('프로필 연결을 먼저 완료해 주세요');
  let response: Response;
  try {
    response = await fetch(resolveHttpUrl() + TOURNAMENT_PRACTICE_RECORD_PATH, {
      method: 'POST',
      signal: options.signal,
      cache: 'no-store',
      keepalive: options.keepalive === true,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId: identity.playerId, token: identity.token, practiceId, moves, reason }),
    });
  } catch (error) {
    if (isAbortError(error) || options.signal?.aborted) throw error;
    throw new Error('훈련 기록을 저장하지 못했어요');
  }
  const body = await readJson(response);
  if (!response.ok || !isPracticeReceipt(body)) throw new Error('훈련 기록을 저장하지 못했어요');
  return body;
}

export class TournamentConnection {
  private ws: WebSocket | null = null;
  private generation = 0;
  private settledGeneration = -1;
  private active = false;
  private authenticated = false;
  private failures = 0;
  private status: 'connecting' | 'connected' | 'disconnected' = 'disconnected';
  private retryTimer: number | null = null;
  private authTimer: number | null = null;
  private openTimer: number | null = null;
  private presenceSentAt = 0;
  private presenceDisabled = false;
  /** 마지막으로 확인한 대회. 이후 모든 명령이 이 대회를 가리킨다. */
  private eventId: string | null;

  constructor(
    private callbacks: {
      onSnapshot: (s: TournamentSnapshot) => void;
      onStatus: (status: 'connecting' | 'connected' | 'disconnected') => void;
      onError: (message: string) => void;
    },
    requestedTournamentId: string | null = null,
  ) {
    this.eventId = requestedTournamentId;
  }

  /**
   * 서버가 지원할 때만 쓰는 선택 기능. 토스 웹뷰에는 앱 밖에서 대기를 이어 가는 운영체제 기능이 없어
   * background 상태는 보내지 않는다. 서버가 모르는 명령이라 거절하면 이 연결에서는 더 보내지 않는다.
   */
  sendPresence(state: 'foreground' | 'background' = 'foreground'): boolean {
    if (this.presenceDisabled) return false;
    const sent = this.send({ type: 'TOURNAMENT_PRESENCE', state });
    if (sent) this.presenceSentAt = Date.now();
    return sent;
  }

  /** 공유 링크나 우편함에서 고른 대회로 바꾼다. 새 상태를 먼저 요청한다. */
  selectTournament(tournamentId: string | null): boolean {
    this.eventId = tournamentId;
    return this.send({ type: 'TOURNAMENT_STATUS' });
  }

  connect(): void {
    if (this.active) return;
    this.active = true;
    this.failures = 0;
    this.openAttempt();
  }

  practiceMove(practiceId: string, moves: Move[], signal?: AbortSignal): Promise<Move> {
    if (!this.authenticated) return Promise.reject(new Error('프로필 연결을 먼저 완료해 주세요'));
    return requestPracticeMove(practiceId, moves, signal);
  }

  /** 모든 명령에 v2 protocolVersion을 붙인다. 보내지 못하면 false. */
  send(message: TournamentClientMessage): boolean {
    if (!this.authenticated || this.ws?.readyState !== WebSocket.OPEN) return false;
    try {
      const tournamentId = message.tournamentId ?? this.eventId;
      this.ws.send(JSON.stringify({
        ...message,
        protocolVersion: TOURNAMENT_PROTOCOL_VERSION,
        ...(tournamentId ? { tournamentId } : {}),
      }));
      return true;
    } catch {
      return false;
    }
  }

  /** 끊어졌거나 재시도를 포기한 연결을 처음부터 다시 연다. 연결 중이면 그대로 둔다. */
  reconnect(): void {
    if (this.status === 'connected' || this.status === 'connecting') return;
    this.active = true;
    this.failures = 0;
    this.clearTimers();
    this.openAttempt();
  }

  close(): void {
    this.active = false;
    this.authenticated = false;
    this.generation += 1;
    this.clearTimers();
    this.detachSocket();
    this.setStatus('disconnected');
  }

  private openAttempt(): void {
    if (!this.active) return;
    this.clearSocketTimers();
    this.detachSocket();
    this.generation += 1;
    const generation = this.generation;
    this.authenticated = false;
    this.setStatus('connecting');

    let ws: WebSocket;
    try {
      ws = new WebSocket(resolveWsUrl());
    } catch {
      this.handleUnexpectedClose(generation);
      return;
    }
    this.ws = ws;
    let opened = false;

    this.openTimer = window.setTimeout(() => {
      this.openTimer = null;
      if (generation !== this.generation || this.ws !== ws || opened) return;
      this.closeSocket(ws, generation);
    }, OPEN_TIMEOUT_MS);

    ws.onopen = () => {
      if (generation !== this.generation || this.ws !== ws) return;
      opened = true;
      this.clearOpenTimer();
      const credentials = storedCredentials();
      const hello = credentials
        ? { type: 'HELLO' as const, playerId: credentials.playerId, token: credentials.token }
        : { type: 'HELLO' as const };
      try {
        ws.send(JSON.stringify(hello));
      } catch {
        this.closeSocket(ws, generation);
        return;
      }
      this.authTimer = window.setTimeout(() => {
        this.authTimer = null;
        if (generation !== this.generation || this.ws !== ws || this.authenticated) return;
        this.closeSocket(ws, generation);
      }, AUTH_TIMEOUT_MS);
    };

    ws.onmessage = (event) => {
      if (generation !== this.generation || this.ws !== ws) return;
      this.handleMessage(generation, ws, event.data);
    };

    ws.onclose = () => {
      if (generation !== this.generation || this.ws !== ws) return;
      this.ws = null;
      this.authenticated = false;
      this.clearSocketTimers();
      this.handleUnexpectedClose(generation);
    };
  }

  private closeSocket(ws: WebSocket, generation: number): void {
    try {
      ws.close();
    } catch {
      this.handleUnexpectedClose(generation);
    }
  }

  private handleUnexpectedClose(generation: number): void {
    if (generation !== this.generation || this.settledGeneration === generation) return;
    this.settledGeneration = generation;
    if (!this.active) {
      this.setStatus('disconnected');
      return;
    }
    this.failures += 1;
    if (this.failures >= MAX_ATTEMPTS) {
      this.active = false;
      this.authenticated = false;
      this.clearTimers();
      this.setStatus('disconnected');
      this.callbacks.onError('대회 서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.');
      return;
    }
    this.setStatus('connecting');
    this.clearRetryTimer();
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      if (!this.active || generation !== this.generation) return;
      this.openAttempt();
    }, RETRY_BASE_MS * this.failures);
  }

  private handleMessage(generation: number, ws: WebSocket, data: unknown): void {
    if (generation !== this.generation || this.ws !== ws) return;
    let message: unknown;
    try {
      message = JSON.parse(String(data));
    } catch {
      this.callbacks.onError('서버 응답을 읽을 수 없습니다');
      return;
    }
    if (!isRecord(message) || typeof message.type !== 'string') {
      this.callbacks.onError('서버 응답을 읽을 수 없습니다');
      return;
    }

    switch (message.type) {
      case 'IDENTITY': {
        if (
          typeof message.playerId !== 'string' ||
          message.playerId.length === 0 ||
          typeof message.token !== 'string' ||
          message.token.length === 0
        ) {
          this.closeSocket(ws, generation);
          return;
        }
        saveIdentity({ playerId: message.playerId, token: message.token });
        this.authenticated = true;
        this.failures = 0;
        this.clearSocketTimers();
        try {
          ws.send(JSON.stringify({
            type: 'TOURNAMENT_STATUS',
            protocolVersion: TOURNAMENT_PROTOCOL_VERSION,
            ...(this.eventId ? { tournamentId: this.eventId } : {}),
          }));
        } catch {
          this.closeSocket(ws, generation);
          return;
        }
        this.setStatus('connected');
        return;
      }
      case 'PROFILE':
      case 'CREATED':
      case 'JOINED':
      case 'MATCH_FOUND':
      case 'MATCH_RESULT':
      case 'QUEUE_LEFT':
      case 'STATE':
      case 'OPPONENT_LEFT':
        return;
      case 'TOURNAMENT_SNAPSHOT':
        if (!isSnapshot(message.snapshot)) {
          this.callbacks.onError('대회 상태를 읽을 수 없습니다');
          return;
        }
        this.eventId = message.snapshot.config?.id ?? this.eventId;
        this.callbacks.onSnapshot(message.snapshot);
        return;
      case 'TOURNAMENT_ERROR':
        if (message.code === 'INVALID_MESSAGE' && Date.now() - this.presenceSentAt < 3_000) {
          this.presenceDisabled = true;
          return;
        }
        if (message.code === 'SUPERSEDED') {
          this.stopWithError(safeServerText(message.message, '다른 화면에서 대회에 접속했어요'));
          return;
        }
        if (message.code === 'UPDATE_REQUIRED') {
          this.stopWithError(safeServerText(message.message, '최신 버전이 필요해요. 앱을 다시 열어 주세요'));
          return;
        }
        this.callbacks.onError(safeServerText(message.message, '대회 요청을 처리하지 못했어요'));
        return;
      case 'UNLINKED':
      case 'LOGGED_OUT': {
        const fallback = message.type === 'UNLINKED'
          ? '토스 연결이 해제되어 다시 로그인해야 해요'
          : '로그아웃되었어요';
        const text = safeServerText(message.message, fallback);
        clearIdentity();
        this.stopWithError(text);
        return;
      }
      case 'ERROR':
        this.callbacks.onError(safeServerText(message.message, '서버 요청을 처리하지 못했어요'));
        return;
      default:
        return;
    }
  }

  private stopWithError(message: string): void {
    this.active = false;
    this.authenticated = false;
    this.generation += 1;
    this.clearTimers();
    this.detachSocket();
    this.setStatus('disconnected');
    this.callbacks.onError(message);
  }

  private setStatus(status: 'connecting' | 'connected' | 'disconnected'): void {
    if (this.status === status) return;
    this.status = status;
    this.callbacks.onStatus(status);
  }

  private detachSocket(): void {
    const ws = this.ws;
    this.ws = null;
    if (!ws) return;
    ws.onopen = null;
    ws.onmessage = null;
    ws.onerror = null;
    ws.onclose = null;
    try {
      ws.close();
    } catch {
      // 이미 닫힌 소켓은 무시한다.
    }
  }

  private clearOpenTimer(): void {
    if (this.openTimer !== null) window.clearTimeout(this.openTimer);
    this.openTimer = null;
  }

  private clearAuthTimer(): void {
    if (this.authTimer !== null) window.clearTimeout(this.authTimer);
    this.authTimer = null;
  }

  private clearRetryTimer(): void {
    if (this.retryTimer !== null) window.clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  private clearSocketTimers(): void {
    this.clearOpenTimer();
    this.clearAuthTimer();
  }

  private clearTimers(): void {
    this.clearSocketTimers();
    this.clearRetryTimer();
  }
}
