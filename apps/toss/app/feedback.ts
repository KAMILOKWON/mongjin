import { getPlatformOS, getTossAppVersion } from '@apps-in-toss/web-framework';
import { storedPlayerId } from '../src/net/online';
import { resolveHttpUrl } from '../src/net/wsUrl';
import appPackage from '../package.json';

/** 모바일 앱과 같은 문의 API 계약(POST /feedback). React Native 코드는 가져오지 않는다. */
export const FEEDBACK_MAX_CHARS = 3000;
export const FEEDBACK_TIMEOUT_MS = 15_000;

export interface FeedbackContext {
  appVersion: string;
  platform: string;
  osVersion: string;
  language: string;
  playerId?: string;
  screen?: string;
}

export interface FeedbackPayload {
  requestId: string;
  message: string;
  replyEmail?: string;
  context: FeedbackContext;
}

export type FeedbackValidationIssue = 'message-short' | 'message-long' | 'email-invalid';
export type FeedbackRequestFailure = 'http' | 'timeout' | 'network' | 'invalid-response';

export class FeedbackRequestError extends Error {
  constructor(readonly kind: FeedbackRequestFailure, readonly status?: number) {
    super(kind);
    this.name = 'FeedbackRequestError';
  }
}

export function feedbackMessageLength(message: string): number {
  return Array.from(message).length;
}

export function limitFeedbackMessage(message: string): string {
  const points = Array.from(message);
  return points.length > FEEDBACK_MAX_CHARS ? points.slice(0, FEEDBACK_MAX_CHARS).join('') : message;
}

export function validateFeedbackDraft(draft: { message: string; replyEmail: string }): FeedbackValidationIssue | null {
  const length = feedbackMessageLength(draft.message.trim());
  if (length < 1) return 'message-short';
  if (length > FEEDBACK_MAX_CHARS) return 'message-long';
  if (/[\r\n]/.test(draft.replyEmail)) return 'email-invalid';
  const email = draft.replyEmail.trim();
  if (email) {
    const [local, domain, ...extra] = email.split('@');
    const localParts = local?.split('.') ?? [];
    const labels = domain?.split('.') ?? [];
    const localOk = Boolean(local) && local!.length <= 64
      && localParts.every((part) => /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+$/.test(part));
    const domainOk = labels.length >= 2
      && labels.every((label) => label.length <= 63 && /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label));
    if (email.length > 254 || extra.length > 0 || !localOk || !domainOk) return 'email-invalid';
  }
  return null;
}

export function createRequestId(): string {
  const api = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (api?.randomUUID) return api.randomUUID();
  const bytes = Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** 같은 초안은 같은 requestId로 다시 보내 서버가 중복 접수를 막게 한다. */
export function createRequestIdManager(createId: () => string = createRequestId) {
  let key: string | null = null;
  let id: string | null = null;
  return {
    forDraft(draft: { message: string; replyEmail: string; context: FeedbackContext }): string {
      const next = JSON.stringify(draft);
      if (next !== key || id === null) {
        key = next;
        id = createId();
      }
      return id;
    },
    reset() {
      key = null;
      id = null;
    },
  };
}

export function feedbackContext(language: string, playerId: string | null): FeedbackContext {
  let os = 'unknown';
  let tossVersion = 'unknown';
  try { os = getPlatformOS(); } catch { /* 토스 앱 밖에서는 알 수 없다 */ }
  try { tossVersion = getTossAppVersion(); } catch { /* 토스 앱 밖에서는 알 수 없다 */ }
  return {
    appVersion: appPackage.version,
    platform: 'toss',
    osVersion: `${os} · Toss ${tossVersion}`.slice(0, 128),
    language,
    ...(playerId ? { playerId } : {}),
    screen: 'profile',
  };
}

export function buildPayload(input: {
  requestId: string;
  message: string;
  replyEmail: string;
  context: FeedbackContext;
}): FeedbackPayload {
  const issue = validateFeedbackDraft(input);
  if (issue) throw new Error(issue);
  const replyEmail = input.replyEmail.trim();
  return {
    requestId: input.requestId,
    message: input.message.trim(),
    ...(replyEmail ? { replyEmail } : {}),
    context: input.context,
  };
}

export async function submitFeedback(
  payload: FeedbackPayload,
  options: { fetcher?: typeof fetch; timeoutMs?: number; baseUrl?: string } = {},
): Promise<{ receiptId: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? FEEDBACK_TIMEOUT_MS);
  const fetcher = options.fetcher ?? fetch;
  try {
    const response = await fetcher((options.baseUrl ?? resolveHttpUrl()) + '/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    let body: unknown = null;
    try { body = await response.json(); } catch { body = null; }
    if (controller.signal.aborted) throw new FeedbackRequestError('timeout');
    if (response.status !== 200 && response.status !== 201) throw new FeedbackRequestError('http', response.status);
    const receipt = (body as { receiptId?: unknown } | null)?.receiptId;
    if (typeof receipt !== 'string' || !receipt.trim() || receipt.length > 200 || /[\u0000-\u001f\u007f]/.test(receipt)) {
      throw new FeedbackRequestError('invalid-response');
    }
    return { receiptId: receipt.trim() };
  } catch (error) {
    if (error instanceof FeedbackRequestError) throw error;
    if (controller.signal.aborted) throw new FeedbackRequestError('timeout');
    throw new FeedbackRequestError('network');
  } finally {
    clearTimeout(timer);
  }
}

export function currentPlayerId(): string | null {
  return storedPlayerId();
}
