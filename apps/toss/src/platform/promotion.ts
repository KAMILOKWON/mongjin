import { Promotion } from '@apps-in-toss/web-framework';

const RETIRED_DAILY_PLAY_CODE = '01M1ATZT5780P7V9200S2EXZW7';
const DEFAULT_DAILY_FIVE_GAMES_CODE = '01M1B15W0XHRZ7H0YMEX11KKWS';
const DEFAULT_DAILY_FIVE_GAMES_AMOUNT = 10;
const DAILY_FIVE_GAMES_TARGET = 5;
const MAX_DAILY_GAME_IDS = 256;
const CLAIM_MARKER_PREFIX = 'mongjin.ait.promotion-claim.v1';
const DAILY_GAME_PROGRESS_KEY = 'mongjin.ait.daily-game-progress.v1';
const configuredDailyFiveGamesCode = import.meta.env.VITE_TOSS_FIVE_GAME_PROMOTION_CODE?.trim();
const dailyFiveGamesCodeIsRetired = configuredDailyFiveGamesCode === RETIRED_DAILY_PLAY_CODE;

export interface PromotionReward {
  id: 'daily-five-games';
  label: string;
  code: string;
  amount: number;
}

export const dailyFiveGamesPromotion: PromotionReward = {
  id: 'daily-five-games',
  label: '하루 5판',
  code: dailyFiveGamesCodeIsRetired
    ? DEFAULT_DAILY_FIVE_GAMES_CODE
    : configuredDailyFiveGamesCode || DEFAULT_DAILY_FIVE_GAMES_CODE,
  amount: Number(dailyFiveGamesCodeIsRetired
    ? DEFAULT_DAILY_FIVE_GAMES_AMOUNT
    : import.meta.env.VITE_TOSS_FIVE_GAME_PROMOTION_AMOUNT || DEFAULT_DAILY_FIVE_GAMES_AMOUNT),
};

export const promotionTestRewards = [dailyFiveGamesPromotion].filter(
  (reward) => reward.code.startsWith('TEST_'),
);
export const isPromotionTestBuild = promotionTestRewards.length > 0;

export type PromotionClaimResult =
  | { status: 'success'; key: string }
  | { status: 'already-claimed' }
  | { status: 'unsupported' }
  | { status: 'error'; code: string | null; message: string };

export interface CompletedGameEvidence {
  gameId: string;
  reason:
    | 'goal'
    | 'capture'
    | 'surround'
    | 'no-moves'
    | 'forfeit'
    | 'timeout'
    | 'resign'
    | 'disconnect';
  humanMoveCount: number;
  isPractice: boolean;
  confirmed: boolean;
}

interface DailyGameProgress {
  date: string;
  count: number;
  gameIds?: string[];
}

const inFlight = new Map<string, Promise<PromotionClaimResult>>();
const memoryClaims = new Map<string, string>();
let memoryProgress: DailyGameProgress | null = null;

function localDateKey(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function claimMarkerKey(code: string): string {
  return `${CLAIM_MARKER_PREFIX}.${code}`;
}

function claimedToday(reward: PromotionReward): boolean {
  if (memoryClaims.get(reward.code) === localDateKey()) return true;
  try {
    const claimed = localStorage.getItem(claimMarkerKey(reward.code)) === localDateKey();
    if (claimed) memoryClaims.set(reward.code, localDateKey());
    return claimed;
  } catch {
    return false;
  }
}

function markClaimedToday(reward: PromotionReward): void {
  memoryClaims.set(reward.code, localDateKey());
  try {
    localStorage.setItem(claimMarkerKey(reward.code), localDateKey());
  } catch {
    // 저장소가 막혀도 토스의 사용자별 일일 지급 한도가 최종 방어선으로 남는다.
  }
}

function readDailyGameProgress(): DailyGameProgress {
  const today = localDateKey();
  try {
    const stored = JSON.parse(localStorage.getItem(DAILY_GAME_PROGRESS_KEY) || 'null') as
      | DailyGameProgress
      | null;
    if (stored?.date === today && Number.isInteger(stored.count) && stored.count >= 0) {
      const progress = {
        date: today,
        count: stored.count,
        gameIds: Array.isArray(stored.gameIds)
          ? stored.gameIds.filter((id): id is string => typeof id === 'string').slice(-MAX_DAILY_GAME_IDS)
          : [],
      };
      // A failed write can leave localStorage behind the current session's progress.
      if (memoryProgress?.date === today && memoryProgress.count >= progress.count) {
        return memoryProgress;
      }
      memoryProgress = progress;
      return progress;
    }
  } catch {
    if (memoryProgress?.date === today) return memoryProgress;
  }
  if (memoryProgress?.date === today) return memoryProgress;
  return { date: today, count: 0, gameIds: [] };
}

function recordCompletedGame(gameId: string): number | null {
  const current = readDailyGameProgress();
  if (current.gameIds?.includes(gameId)) return null;
  const next = {
    date: current.date,
    count: Math.min(current.count + 1, DAILY_FIVE_GAMES_TARGET),
    gameIds: [...(current.gameIds ?? []), gameId].slice(-MAX_DAILY_GAME_IDS),
  };
  memoryProgress = next;
  try {
    localStorage.setItem(DAILY_GAME_PROGRESS_KEY, JSON.stringify(next));
  } catch {
    // 저장소를 쓸 수 없는 세션에서도 메모리 기준으로 5판을 셀 수 있다.
  }
  return next.count;
}

function isEligibleCompletedGame(evidence: CompletedGameEvidence): boolean {
  return (
    typeof evidence?.gameId === 'string' &&
    evidence.gameId.trim().length > 0 &&
    evidence.confirmed === true &&
    evidence.isPractice === false &&
    Number.isInteger(evidence.humanMoveCount) &&
    evidence.humanMoveCount >= 1 &&
    (evidence.reason === 'goal' ||
      evidence.reason === 'capture' ||
      evidence.reason === 'surround' ||
      evidence.reason === 'no-moves')
  );
}

function toPromotionError(error: unknown): PromotionClaimResult {
  const candidate = error as { code?: unknown; message?: unknown } | null;
  return {
    status: 'error',
    code: typeof candidate?.code === 'string' ? candidate.code : null,
    message:
      typeof candidate?.message === 'string'
        ? candidate.message
        : '토스 포인트 지급 요청에 실패했어요.',
  };
}

/** 성공한 프로모션은 해당 기기에서 같은 날 다시 요청하지 않는다. */
export function claimPromotionReward(reward: PromotionReward): Promise<PromotionClaimResult> {
  if (reward.code === RETIRED_DAILY_PLAY_CODE) {
    return Promise.resolve({
      status: 'error',
      code: 'PROMOTION_DISABLED',
      message: '종료된 프로모션 코드는 사용할 수 없어요.',
    });
  }
  if (claimedToday(reward)) return Promise.resolve({ status: 'already-claimed' });
  const pending = inFlight.get(reward.code);
  if (pending) return pending;
  if (!Promotion.grantReward.isSupported()) {
    return Promise.resolve({ status: 'unsupported' });
  }

  const request = Promotion.grantReward({
    promotionCode: reward.code,
    amount: reward.amount,
  })
    .then((result) => {
      markClaimedToday(reward);
      return { status: 'success', key: result.key } as const;
    })
    .catch(toPromotionError)
    .finally(() => {
      inFlight.delete(reward.code);
    });

  inFlight.set(reward.code, request);
  return request;
}

/**
 * 클라이언트의 대국 완료 증거로 하루 단위 진행 상황을 누적한다.
 * 서버의 부정 지급 방지 검증을 대신하지 않는다.
 * 다섯 번째 서로 다른 유효 대국에서 하루 한 번 프로모션을 요청한다.
 */
export function recordCompletedGameForPromotions(
  evidence: CompletedGameEvidence,
): Promise<PromotionClaimResult[]> {
  if (!isEligibleCompletedGame(evidence)) return Promise.resolve([]);
  const completedGames = recordCompletedGame(evidence.gameId);
  if (completedGames === null) return Promise.resolve([]);
  const claims: Promise<PromotionClaimResult>[] = [];
  if (completedGames >= DAILY_FIVE_GAMES_TARGET) {
    claims.push(claimPromotionReward(dailyFiveGamesPromotion));
  }
  return Promise.all(claims);
}
