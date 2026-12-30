import type {
  InboxMessage,
  InboxResponse,
  NotificationPreferences,
  PlayerAchievement,
} from '../../../../src/net/inboxProtocol';
import { storedCredentials } from './online';
import { resolveHttpUrl } from './wsUrl';

export const INBOX_PATH = '/inbox';
export const INBOX_READ_PATH = '/inbox/read';
export const ACHIEVEMENTS_PATH = '/achievements';
export const NOTIFICATION_PREFERENCES_PATH = '/notifications/preferences';

const REQUEST_TIMEOUT_MS = 15_000;

export type InboxFailure = 'no-identity' | 'auth' | 'network' | 'timeout' | 'server' | 'invalid-response';

export class InboxRequestError extends Error {
  constructor(readonly kind: InboxFailure, readonly status?: number) {
    super(kind);
    this.name = 'InboxRequestError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isMessage(value: unknown): value is InboxMessage {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    (value.kind === 'notice' || value.kind === 'tournament' || value.kind === 'achievement') &&
    typeof value.title === 'string' &&
    typeof value.body === 'string' &&
    typeof value.createdAt === 'string' &&
    (value.readAt === null || typeof value.readAt === 'string') &&
    (value.tournamentId === null || typeof value.tournamentId === 'string')
  );
}

export function isInboxResponse(value: unknown): value is InboxResponse {
  return (
    isRecord(value) &&
    Array.isArray(value.messages) &&
    value.messages.every(isMessage) &&
    typeof value.unreadCount === 'number' &&
    Number.isFinite(value.unreadCount)
  );
}

function isAchievement(value: unknown): value is PlayerAchievement {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.title === 'string' &&
    typeof value.tournamentId === 'string' &&
    typeof value.earnedAt === 'string'
  );
}

export function isAchievementsResponse(value: unknown): value is { achievements: PlayerAchievement[] } {
  return isRecord(value) && Array.isArray(value.achievements) && value.achievements.every(isAchievement);
}

export function isNotificationPreferences(value: unknown): value is NotificationPreferences {
  return isRecord(value) && typeof value.tournamentReminders === 'boolean';
}

interface PostOptions {
  fetcher?: typeof fetch;
  timeoutMs?: number;
  signal?: AbortSignal;
  baseUrl?: string;
}

/** 저장된 신원으로 인증하는 JSON POST. 토큰은 본문에만 담고 오류 문구에 싣지 않는다. */
export async function postAuthed<T>(
  path: string,
  extra: Record<string, unknown>,
  guard: (value: unknown) => value is T,
  options: PostOptions = {},
): Promise<T> {
  const credentials = storedCredentials();
  if (!credentials) throw new InboxRequestError('no-identity');
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? REQUEST_TIMEOUT_MS);
  const fetcher = options.fetcher ?? fetch;
  try {
    const response = await fetcher((options.baseUrl ?? resolveHttpUrl()) + path, {
      method: 'POST',
      cache: 'no-store',
      signal: controller.signal,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId: credentials.playerId, token: credentials.token, ...extra }),
    });
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    if (response.status === 401 || response.status === 403) throw new InboxRequestError('auth', response.status);
    if (!response.ok) throw new InboxRequestError('server', response.status);
    if (!guard(body)) throw new InboxRequestError('invalid-response');
    return body;
  } catch (error) {
    if (error instanceof InboxRequestError) throw error;
    if (options.signal?.aborted) throw error;
    if (controller.signal.aborted) throw new InboxRequestError('timeout');
    throw new InboxRequestError('network');
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }
}

export function fetchInbox(options?: PostOptions): Promise<InboxResponse> {
  return postAuthed(INBOX_PATH, {}, isInboxResponse, options);
}

export function markInboxRead(id: string, options?: PostOptions): Promise<InboxResponse> {
  return postAuthed(INBOX_READ_PATH, { id }, isInboxResponse, options);
}

export async function fetchAchievements(options?: PostOptions): Promise<PlayerAchievement[]> {
  return (await postAuthed(ACHIEVEMENTS_PATH, {}, isAchievementsResponse, options)).achievements;
}

export async function saveTournamentReminders(enabled: boolean, options?: PostOptions): Promise<boolean> {
  const saved = await postAuthed(
    NOTIFICATION_PREFERENCES_PATH,
    { tournamentReminders: enabled },
    isNotificationPreferences,
    options,
  );
  return saved.tournamentReminders;
}
