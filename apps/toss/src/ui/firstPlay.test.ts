import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyMove, DEFAULT_CONFIG, initialState, legalMoves } from '../../../../packages/game-core/src';
import { FirstMoveProgress, firstPlayGuide, humanMoveCount, shouldOfferFirstPlay } from './firstPlay';

const storage = new Map<string, string>();
beforeEach(() => {
  storage.clear();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
});

describe('처음 두는 이용자 판정', () => {
  it('신규 이용자와 서버가 미착수를 확인한 기존 이용자에게 안내한다', () => {
    expect(shouldOfferFirstPlay(null, false, false)).toBe(true);
    expect(shouldOfferFirstPlay({ hasPlayedMove: false }, true, false)).toBe(true);
  });
  it('서버 또는 기기의 실제 착수 증거가 있으면 기존 흐름을 유지한다', () => {
    expect(shouldOfferFirstPlay({ hasPlayedMove: true }, true, false)).toBe(false);
    expect(shouldOfferFirstPlay({ hasPlayedMove: false }, true, true)).toBe(false);
  });
  it('기존 프로필을 아직 불러오지 못했거나 구형 서버이면 미착수로 단정하지 않는다', () => {
    expect(shouldOfferFirstPlay(null, true, false)).toBe(false);
    expect(shouldOfferFirstPlay({}, true, false)).toBe(false);
  });
  it('봇이 먼저 둔 한 수는 백 이용자의 착수로 인정하지 않는다', () => {
    expect(humanMoveCount(1, 'WHITE')).toBe(0);
    expect(humanMoveCount(2, 'WHITE')).toBe(1);
    expect(humanMoveCount(1, 'BLACK')).toBe(1);
  });
  it('한 수 전에 닫으면 다음 방문에도 안내하고 한 수를 두면 재방문에 유지된다', () => {
    expect(new FirstMoveProgress('p1').hasPlayedMove).toBe(false);
    const progress = new FirstMoveProgress('p1');
    progress.recordMove();
    expect(new FirstMoveProgress('p1').hasPlayedMove).toBe(true);
    progress.syncProfile('p1', false);
    expect(progress.hasPlayedMove).toBe(true);
  });
  it('계정이 바뀌면 다른 계정의 착수 기록을 가져오지 않는다', () => {
    const progress = new FirstMoveProgress('p1');
    progress.recordMove();
    progress.syncProfile('p2', false);
    expect(progress.hasPlayedMove).toBe(false);
    progress.syncProfile('p1', false);
    expect(progress.hasPlayedMove).toBe(true);
  });
  it('오프라인에서 둔 첫 수는 인증된 프로필에 이어 붙이고 서버 기록도 캐시한다', () => {
    const progress = new FirstMoveProgress(null);
    progress.recordMove();
    progress.syncProfile('p1', false);
    expect(new FirstMoveProgress('p1').hasPlayedMove).toBe(true);
    progress.syncProfile('p2', true);
    expect(new FirstMoveProgress('p2').hasPlayedMove).toBe(true);
  });
  it('저장소가 차단되어도 현재 세션에서는 안내를 반복하지 않는다', () => {
    vi.stubGlobal('localStorage', { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } });
    const progress = new FirstMoveProgress('p1');
    progress.recordMove();
    progress.syncProfile('p1', false);
    expect(progress.hasPlayedMove).toBe(true);
  });
});

describe('첫 세 수의 실제 규칙 안내', () => {
  it('호위 배치, 왕 이동, 호위 이동을 합법적인 연속 국면으로 안내한다', () => {
    let state = initialState(DEFAULT_CONFIG);
    const guideMoves = [];
    for (let turn = 0; turn < 3; turn++) {
      const guide = firstPlayGuide(state, DEFAULT_CONFIG, turn, null);
      expect(guide.move).not.toBeNull();
      expect(legalMoves(state, DEFAULT_CONFIG)).toContainEqual(guide.move);
      guideMoves.push(guide.move);
      if (guide.move?.kind === 'MOVE') {
        expect(firstPlayGuide(state, DEFAULT_CONFIG, turn, guide.move.from).hint).toContain('옮기세요');
      }
      state = applyMove(state, guide.move!);
      if (turn < 2) {
        expect(firstPlayGuide(state, DEFAULT_CONFIG, turn + 1, null).move).toBeNull();
        state = applyMove(state, legalMoves(state, DEFAULT_CONFIG)[0]!);
      }
    }
    expect(guideMoves.map(m => m!.kind)).toEqual(['PLACE', 'MOVE', 'MOVE']);
    expect(humanMoveCount(state.history.length, 'BLACK')).toBe(3);
    expect(firstPlayGuide(state, DEFAULT_CONFIG, 3, null).move).toBeNull();
  });
  it('추천과 다른 합법 수를 선택해도 다음 추천을 실제 국면에서 고른다', () => {
    let state = initialState(DEFAULT_CONFIG);
    state = applyMove(state, legalMoves(state, DEFAULT_CONFIG).find(m => m.kind === 'MOVE')!);
    state = applyMove(state, legalMoves(state, DEFAULT_CONFIG)[0]!);
    const guide = firstPlayGuide(state, DEFAULT_CONFIG, 1, null);
    expect(legalMoves(state, DEFAULT_CONFIG)).toContainEqual(guide.move);
  });
});
