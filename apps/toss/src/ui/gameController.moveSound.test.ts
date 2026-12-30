import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyMove, DEFAULT_CONFIG, initialState, legalMoves, type GameState, type Move } from '../../../../packages/game-core/src';
import type { OnlineCallbacks } from '../net/online';

const { audio, network } = vi.hoisted(() => ({
  audio: { prepare: vi.fn(), play: vi.fn(), dispose: vi.fn() },
  network: { callbacks: null as OnlineCallbacks | null, sendMove: vi.fn() },
}));
vi.mock('../platform/moveSound', () => ({ MoveSound: class {
  prepare = audio.prepare;
  play = audio.play;
  dispose = audio.dispose;
} }));
vi.mock('../net/online', () => ({
  hasIdentity: () => false, hasTossIdentity: () => false, storedPlayerId: () => null,
  OnlineClient: class {
    connected = false;
    sendMove = network.sendMove;
    disconnect = vi.fn();
    constructor(callbacks: OnlineCallbacks) { network.callbacks = callbacks; }
  },
}));
vi.mock('../net/tossLogin', () => ({ loginWithToss: vi.fn(async () => ({ unavailable: true })) }));
vi.mock('../../../../packages/game-ai/src', () => ({
  chooseMove: vi.fn(() => null),
  getBotBrain: vi.fn(() => ({ hintsFor: () => [], onGameEnd: vi.fn() })),
}));
import { GameController } from './gameController';

type Inputs = {
  onCellClick(r: number, c: number, moves: Map<string, Move>, places: Map<string, Move>): void;
  notify(): void;
};
function click(game: GameController, r: number, c: number, moves: Move[] = []): void {
  const key = (move: Move) => `${move.to.r},${move.to.c}`;
  (game as unknown as Inputs).onCellClick(r, c,
    new Map(moves.filter(m => m.kind === 'MOVE').map(m => [key(m), m])),
    new Map(moves.filter(m => m.kind === 'PLACE').map(m => [key(m), m])));
}
function placement(state: GameState): Move {
  return legalMoves(state, DEFAULT_CONFIG).find(m => m.kind === 'PLACE')!;
}

describe('착수가 확정된 순간의 효과음', () => {
  let game: GameController;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
    game = new GameController();
    game.setMode('local');
    game.init({ fetchProfile: false });
  });
  afterEach(() => { game.destroy(); vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('선택·선택 해제·불법 클릭·렌더링은 무음이고 합법 배치에만 한 번 재생한다', () => {
    click(game, 8, 4);
    click(game, 8, 4);
    click(game, 4, 4);
    (game as unknown as Inputs).notify();
    expect(audio.play).not.toHaveBeenCalled();
    const move = placement(game.getSnapshot().state);
    click(game, move.to.r, move.to.c, [move]);
    expect(game.getSnapshot().state.history).toHaveLength(1);
    expect(audio.play).toHaveBeenCalledTimes(1);
    (game as unknown as Inputs).notify();
    game.undo();
    game.reset();
    expect(audio.play).toHaveBeenCalledTimes(1);
  });

  it('왕 선택은 무음이고 왕의 실제 이동은 한 번 재생한다', () => {
    const move = legalMoves(game.getSnapshot().state, DEFAULT_CONFIG).find(m => m.kind === 'MOVE')!;
    if (move.kind !== 'MOVE') throw new Error('Expected king move');
    click(game, move.from.r, move.from.c);
    expect(audio.play).not.toHaveBeenCalled();
    click(game, move.to.r, move.to.c, [move]);
    expect(audio.play).toHaveBeenCalledTimes(1);
  });

  it('첫 체험의 사람 배치와 AI 응수를 각각 한 번만 재생한다', () => {
    game.startFirstPlay();
    const move = placement(game.getSnapshot().state);
    click(game, move.to.r, move.to.c, [move]);
    expect(audio.play).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(120);
    expect(game.getSnapshot().state.history).toHaveLength(2);
    expect(audio.play).toHaveBeenCalledTimes(2);
  });

  it('튜토리얼 예제 전환은 무음이고 실제로 이동했을 때만 재생한다', () => {
    game.enterTutorial();
    const move = game.getSnapshot().tutorialStep;
    expect(move).toBe(1);
    expect(audio.play).not.toHaveBeenCalled();
    // The first lesson places a guard in front of the king.
    const allowed = (game as unknown as { tutAllowed: Move }).tutAllowed;
    if (allowed.kind === 'MOVE') click(game, allowed.from.r, allowed.from.c);
    expect(audio.play).not.toHaveBeenCalled();
    click(game, allowed.to.r, allowed.to.c);
    expect(audio.play).toHaveBeenCalledTimes(1);
    game.exitTutorial();
    expect(audio.play).toHaveBeenCalledTimes(1);
  });

  it('온라인에서는 전송 시 무음, 서버 확정 시 한 번, 중복 수신 시 무음이다', () => {
    game.setMode('online');
    const callbacks = network.callbacks!;
    callbacks.onJoined('ABCDEF', 'BLACK');
    const state = initialState(DEFAULT_CONFIG);
    callbacks.onState(state);
    const move = placement(state);
    click(game, move.to.r, move.to.c, [move]);
    expect(network.sendMove).toHaveBeenCalledWith(move);
    expect(audio.play).not.toHaveBeenCalled();
    const next = applyMove(state, move);
    callbacks.onState(next);
    expect(audio.play).toHaveBeenCalledTimes(1);
    callbacks.onState(structuredClone(next));
    (game as unknown as Inputs).notify();
    expect(audio.play).toHaveBeenCalledTimes(1);
    const reply = applyMove(next, placement(next));
    callbacks.onState(reply);
    expect(audio.play).toHaveBeenCalledTimes(2);
  });

  it('온라인 첫 국면·다수 착수 복구·다른 기보는 착수음으로 재생하지 않는다', () => {
    game.setMode('online');
    const callbacks = network.callbacks!;
    callbacks.onJoined('ABCDEF', 'BLACK');
    const start = initialState(DEFAULT_CONFIG);
    const first = applyMove(start, placement(start));
    callbacks.onState(first);
    expect(audio.play).not.toHaveBeenCalled();
    const second = applyMove(first, placement(first));
    const third = applyMove(second, placement(second));
    callbacks.onState(third);
    expect(audio.play).not.toHaveBeenCalled();
    const fourth = applyMove(third, placement(third));
    fourth.history[0] = { kind: 'PLACE', to: { r: 1, c: 1 } };
    callbacks.onState(fourth);
    expect(audio.play).not.toHaveBeenCalled();
  });
});
