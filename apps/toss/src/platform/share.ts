import { Share, getSchemeUri } from '@apps-in-toss/web-framework';

export const TOSS_APP_NAME = 'mongjin';
const TOURNAMENT_PARAM = 'tournament';
/** 서버가 받는 대회 ID 형식과 같다. */
const TOURNAMENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** 대회 공유 링크의 앱 내 경로. 대회 ID를 쿼리로 싣는다. */
export function tournamentDeepLink(tournamentId: string): string {
  return `intoss://${TOSS_APP_NAME}?${TOURNAMENT_PARAM}=${encodeURIComponent(tournamentId)}`;
}

/** 실행 주소나 스킴 주소에서 대회 ID를 꺼낸다. 형식이 맞지 않으면 null. */
export function parseTournamentLaunch(...sources: Array<string | null | undefined>): string | null {
  for (const source of sources) {
    if (!source) continue;
    const match = new RegExp(`[?&]${TOURNAMENT_PARAM}=([^&#]+)`).exec(source);
    if (!match) continue;
    try {
      const id = decodeURIComponent(match[1]!);
      if (TOURNAMENT_ID_PATTERN.test(id)) return id;
    } catch {
      // 잘못된 인코딩은 무시한다.
    }
  }
  return null;
}

export function launchTournamentId(): string | null {
  let scheme: string | null = null;
  try {
    scheme = getSchemeUri();
  } catch {
    scheme = null;
  }
  return parseTournamentLaunch(scheme, typeof location === 'undefined' ? null : location.search);
}

interface ShareApi {
  createLink: (params: { path: string }) => Promise<string>;
  sendMessage: (message: { message: string }) => Promise<void>;
}

export type ShareResult = { ok: true; url: string } | { ok: false };

/**
 * 사용자가 공유 버튼을 눌렀을 때만 호출한다. 실제 공유 링크를 만들어 시스템 공유 시트를 연다.
 * 자동 전송은 하지 않는다.
 */
export async function shareTournament(
  event: { id: string; title: string },
  api: ShareApi = Share as unknown as ShareApi,
): Promise<ShareResult> {
  try {
    const url = await api.createLink({ path: tournamentDeepLink(event.id) });
    if (!url) return { ok: false };
    await api.sendMessage({ message: `${event.title}\n${url}` });
    return { ok: true, url };
  } catch {
    return { ok: false };
  }
}
