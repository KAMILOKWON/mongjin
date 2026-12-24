import { getUserKeyForGame } from '@apps-in-toss/web-framework';

let cachedHash: string | undefined;

/**
 * 앱인토스 게임 로그인 식별값을 한 번 받아 둔다.
 * 같은 토스 유저는 앱을 지우거나 기기를 바꿔도 같은 hash를 받으므로, 서버가 이 값으로 기존 프로필을 찾는다.
 * 토스 외부·구버전·비게임 카테고리에서는 값 없이 기존 기기 저장소 방식으로 계속한다.
 */
export async function loadGameUserHash(): Promise<void> {
  try {
    const result = await getUserKeyForGame();
    if (result && typeof result === 'object' && result.type === 'HASH' && typeof result.hash === 'string') {
      cachedHash = result.hash;
    } else if (result !== undefined) {
      console.warn('[mongjin:game-user-key] 게임 로그인 식별값을 받지 못했습니다.', result);
    }
  } catch (error) {
    console.warn('[mongjin:game-user-key] 게임 로그인 식별값을 건너뜁니다.', error);
  }
}

export function getGameUserHash(): string | undefined {
  return cachedHash;
}
