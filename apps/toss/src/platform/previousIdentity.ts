import { Migration } from '@apps-in-toss/web-framework';

const IDENTITY_STORAGE_KEY = 'mongjin.online.identity.v1';
const CHECKED_MARKER_KEY = 'mongjin.ait.previous-identity-checked.v1';

export interface PreviousIdentity {
  playerId: string;
  token: string;
}

let cachedPreviousIdentity: PreviousIdentity | undefined;

function parseIdentity(raw: string | null | undefined): PreviousIdentity | undefined {
  if (!raw) return undefined;
  try {
    const value = JSON.parse(raw) as Partial<PreviousIdentity> | null;
    if (
      value &&
      typeof value.playerId === 'string' &&
      typeof value.token === 'string' &&
      value.playerId.length > 0 &&
      value.playerId.length <= 128 &&
      value.token.length > 0 &&
      value.token.length <= 256
    ) {
      return { playerId: value.playerId, token: value.token };
    }
  } catch {
    // 깨진 값은 증명 자료로 쓰지 않는다.
  }
  return undefined;
}

/**
 * SDK 3.x 이전 Origin에 남은 옛 온라인 신분을 읽어 둔다.
 * 새 Origin에 빈 새 프로필이 먼저 생긴 기기는 이전 저장소 복사(migrateSdk3Storage)가 건너뛰어지므로,
 * 옛 신분을 HELLO에 따로 실어 서버가 토큰을 확인한 뒤 기존 프로필을 되찾게 한다.
 * 서버 응답을 한 번 받으면 다시 보내지 않는다.
 */
export async function loadPreviousIdentity(): Promise<void> {
  try {
    if (localStorage.getItem(CHECKED_MARKER_KEY) === 'done') return;

    const { previous } = await Migration.getOriginStorage();
    if (previous.errors.length > 0) return;

    const claim = parseIdentity(previous.localStorage[IDENTITY_STORAGE_KEY]);
    const current = parseIdentity(localStorage.getItem(IDENTITY_STORAGE_KEY));
    if (!claim || claim.playerId === current?.playerId) {
      localStorage.setItem(CHECKED_MARKER_KEY, 'done');
      return;
    }
    cachedPreviousIdentity = claim;
  } catch (error) {
    // 일반 브라우저나 지원하지 않는 토스 앱에서는 현재 저장소 신분으로만 계속한다.
    console.warn('[mongjin:previous-identity] 이전 저장소 신분 확인을 건너뜁니다.', error);
  }
}

export function getPreviousIdentity(): PreviousIdentity | undefined {
  return cachedPreviousIdentity;
}

/** 서버가 옛 신분을 확인(되찾기 또는 거절)한 뒤에는 다시 보내지 않는다. */
export function markPreviousIdentityChecked(): void {
  cachedPreviousIdentity = undefined;
  try {
    localStorage.setItem(CHECKED_MARKER_KEY, 'done');
  } catch {
    // 저장소를 쓸 수 없으면 다음 실행에서 한 번 더 보낸다. 서버가 같은 판단을 반복할 뿐이다.
  }
}
