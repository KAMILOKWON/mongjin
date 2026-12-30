import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompletedGameEvidence } from './promotion';

const { grantReward, storage, storageFails } = vi.hoisted(() => ({
  grantReward: Object.assign(
    vi.fn(async ({ promotionCode }: { promotionCode: string }) => ({ key: promotionCode })),
    { isSupported: vi.fn(() => true) },
  ),
  storage: new Map<string, string>(),
  storageFails: { read: false, write: false },
}));

vi.mock('@apps-in-toss/web-framework', () => ({
  Promotion: { grantReward },
}));

const progressKey = 'mongjin.ait.daily-game-progress.v1';
const retiredPromotionCode = '01M1ATZT5780P7V9200S2EXZW7';
const naturalGame = (gameId: string, overrides: Partial<CompletedGameEvidence> = {}): CompletedGameEvidence => ({
  gameId,
  reason: 'goal',
  humanMoveCount: 1,
  isPractice: false,
  confirmed: true,
  ...overrides,
});

type PromotionModule = typeof import('./promotion');
let promotion: PromotionModule;

describe('Apps-in-Toss 일일 플레이 프로모션', () => {
  beforeEach(async () => {
    vi.resetModules();
    storage.clear();
    storageFails.read = false;
    storageFails.write = false;
    grantReward.mockClear();
    grantReward.isSupported.mockReturnValue(true);
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => {
        if (storageFails.read) throw new Error('read blocked');
        return storage.get(key) ?? null;
      },
      setItem: (key: string, value: string) => {
        if (storageFails.write) throw new Error('write blocked');
        storage.set(key, value);
      },
    });
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 7, 31, 12));
    promotion = await import('./promotion');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('다섯 번째 서로 다른 유효 대국에서 별도 프로모션 10원을 하루 한 번 요청한다', async () => {
    for (let game = 1; game <= 7; game += 1) {
      await promotion.recordCompletedGameForPromotions(naturalGame('game-' + game));
    }

    expect(grantReward).toHaveBeenCalledTimes(1);
    expect(grantReward).toHaveBeenCalledWith({
      promotionCode: promotion.dailyFiveGamesPromotion.code,
      amount: 10,
    });
    expect(JSON.parse(storage.get(progressKey)!)).toMatchObject({ count: 5 });
  });

  it('종료된 코드는 구형 및 남은 프로모션 환경변수로 재활성화되지 않는다', async () => {
    vi.stubEnv('VITE_TOSS_PROMOTION_CODE', retiredPromotionCode);
    vi.stubEnv('VITE_TOSS_PROMOTION_AMOUNT', '100');
    vi.stubEnv('VITE_TOSS_FIVE_GAME_PROMOTION_CODE', retiredPromotionCode);
    vi.stubEnv('VITE_TOSS_FIVE_GAME_PROMOTION_AMOUNT', '100');
    vi.resetModules();
    promotion = await import('./promotion');

    expect(promotion.dailyFiveGamesPromotion.code).not.toBe(retiredPromotionCode);
    expect(promotion.dailyFiveGamesPromotion.amount).toBe(10);
    expect(promotion.promotionTestRewards).toEqual([]);

    for (let game = 1; game <= 5; game += 1) {
      await promotion.recordCompletedGameForPromotions(naturalGame('override-' + game));
    }
    expect(grantReward).toHaveBeenCalledTimes(1);
    expect(grantReward).toHaveBeenCalledWith({
      promotionCode: promotion.dailyFiveGamesPromotion.code,
      amount: 10,
    });
    expect(grantReward.mock.calls.every(([request]) => request.promotionCode !== retiredPromotionCode)).toBe(true);

    await expect(promotion.claimPromotionReward({
      id: 'daily-five-games',
      label: '하루 5판',
      code: retiredPromotionCode,
      amount: 10,
    })).resolves.toMatchObject({ status: 'error', code: 'PROMOTION_DISABLED' });
    expect(grantReward).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['zero move', { humanMoveCount: 0 }],
    ['negative move', { humanMoveCount: -1 }],
    ['fractional move', { humanMoveCount: 1.5 }],
    ['resign', { reason: 'resign' }],
    ['disconnect', { reason: 'disconnect' }],
    ['timeout', { reason: 'timeout' }],
    ['forfeit', { reason: 'forfeit' }],
    ['practice', { isPractice: true }],
    ['unconfirmed', { confirmed: false }],
    ['empty ID', { gameId: '  ' }],
  ] as const)('%s 종료는 진행 수나 지급을 바꾸지 않는다', async (_name, overrides) => {
    expect(await promotion.recordCompletedGameForPromotions(naturalGame('game-1', overrides))).toEqual([]);
    expect(storage.has(progressKey)).toBe(false);
    expect(grantReward).not.toHaveBeenCalled();
  });

  it.each(['goal', 'capture', 'surround', 'no-moves'] as const)(
    '%s 규칙 종료는 승패와 관계없이 증거가 맞으면 인정한다',
    async (reason) => {
      await promotion.recordCompletedGameForPromotions(naturalGame('human-loss', { reason }));
      expect(grantReward).not.toHaveBeenCalled();
      expect(JSON.parse(storage.get(progressKey)!)).toMatchObject({ count: 1, gameIds: ['human-loss'] });
    },
  );

  it('같은 ID의 재호출은 지급 요청도 대국 수 증가도 하지 않는다', async () => {
    await promotion.recordCompletedGameForPromotions(naturalGame('same'));
    expect(await promotion.recordCompletedGameForPromotions(naturalGame('same'))).toEqual([]);
    for (let game = 2; game <= 4; game += 1) {
      await promotion.recordCompletedGameForPromotions(naturalGame('game-' + game));
    }
    expect(grantReward).not.toHaveBeenCalled();
    expect(JSON.parse(storage.get(progressKey)!)).toMatchObject({ count: 4 });
  });

  it('재로드 후에도 ID 중복을 막고 기존 ID 없는 진행 수를 이어받는다', async () => {
    storage.set(progressKey, JSON.stringify({ date: '2026-08-31', count: 3 }));
    await promotion.recordCompletedGameForPromotions(naturalGame('fourth'));
    vi.resetModules();
    promotion = await import('./promotion');
    expect(await promotion.recordCompletedGameForPromotions(naturalGame('fourth'))).toEqual([]);
    await promotion.recordCompletedGameForPromotions(naturalGame('fifth'));
    expect(grantReward).toHaveBeenCalledTimes(1);
    expect(JSON.parse(storage.get(progressKey)!)).toMatchObject({
      count: 5,
      gameIds: ['fourth', 'fifth'],
    });
  });

  it('날짜가 바뀌면 대국 수와 일일 지급 제한을 초기화한다', async () => {
    for (let game = 1; game <= 5; game += 1) {
      await promotion.recordCompletedGameForPromotions(naturalGame('game-' + game));
    }

    vi.setSystemTime(new Date(2026, 8, 1, 12));
    for (let game = 1; game <= 5; game += 1) {
      await promotion.recordCompletedGameForPromotions(naturalGame('game-' + game));
    }

    expect(grantReward).toHaveBeenCalledTimes(2);
    expect(JSON.parse(storage.get(progressKey)!)).toMatchObject({ date: '2026-09-01', count: 5 });
  });

  it('저장소 쓰기가 막혀도 세션 내 중복 ID와 대국 수를 유지한다', async () => {
    storageFails.write = true;
    await promotion.recordCompletedGameForPromotions(naturalGame('first'));
    expect(await promotion.recordCompletedGameForPromotions(naturalGame('first'))).toEqual([]);
    for (let game = 2; game <= 5; game += 1) {
      await promotion.recordCompletedGameForPromotions(naturalGame('game-' + game));
    }
    expect(grantReward).toHaveBeenCalledTimes(1);
    expect(storage.has(progressKey)).toBe(false);
  });

  it('저장소 읽기가 막힌 세션에서도 중복 ID를 다시 세지 않는다', async () => {
    storageFails.read = true;
    await promotion.recordCompletedGameForPromotions(naturalGame('first'));
    expect(await promotion.recordCompletedGameForPromotions(naturalGame('first'))).toEqual([]);
    expect(grantReward).not.toHaveBeenCalled();
    expect(JSON.parse(storage.get(progressKey)!)).toMatchObject({ count: 1, gameIds: ['first'] });
  });

  it('저장된 ID 목록은 유한한 길이로 제한한다', async () => {
    for (let game = 1; game <= 300; game += 1) {
      await promotion.recordCompletedGameForPromotions(naturalGame('game-' + game));
    }
    expect(grantReward).toHaveBeenCalledTimes(1);
    expect(JSON.parse(storage.get(progressKey)!)).toMatchObject({ count: 5 });
    expect(JSON.parse(storage.get(progressKey)!).gameIds).toHaveLength(256);
  });
});
