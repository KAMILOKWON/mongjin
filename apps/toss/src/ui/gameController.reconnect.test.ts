import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, initialState, legalMoves, type GameState, type Move } from '../../../../packages/game-core/src';
import type { OnlineCallbacks } from '../net/online';

const { network } = vi.hoisted(() => ({
  network: { callbacks: null as OnlineCallbacks | null, sendMove: vi.fn(), startMatchmaking: vi.fn(async () => undefined), requestRematch: vi.fn(() => true) },
}));
vi.mock('../platform/moveSound', () => ({ MoveSound: class { prepare = vi.fn(); play = vi.fn(); dispose = vi.fn(); } }));
vi.mock('../net/online', () => ({
  hasIdentity: () => false, hasTossIdentity: () => false, storedPlayerId: () => null,
  OnlineClient: class {
    connected = true;
    currentRoomId = 'ABC123';
    sendMove = network.sendMove;
    startMatchmaking = network.startMatchmaking;
    requestRematch = network.requestRematch;
    createRoom = vi.fn(async () => undefined);
    disconnect = vi.fn();
    checkConnection = vi.fn(async () => undefined);
    constructor(callbacks: OnlineCallbacks) { network.callbacks = callbacks; }
  },
}));
vi.mock('../net/tossLogin', () => ({ loginWithToss: vi.fn(async () => ({ unavailable: true })) }));
vi.mock('../../../../packages/game-ai/src', () => ({
  chooseMove: vi.fn(() => null),
  getBotBrain: vi.fn(() => ({ hintsFor: () => [], onGameEnd: vi.fn() })),
}));
import { GameController } from './gameController';

type Inputs = { onCellClick(r: number, c: number, moves: Map<string, Move>, places: Map<string, Move>): void };
function place(game: GameController, state: GameState): Move {
  const move = legalMoves(state, DEFAULT_CONFIG).find((m) => m.kind === 'PLACE')!;
  (game as unknown as Inputs).onCellClick(move.to.r, move.to.c, new Map(), new Map([[`${move.to.r},${move.to.c}`, move]]));
  return move;
}

describe('토스 대국 화면의 재접속·서버 시계', () => {
  let game: GameController;
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
    game = new GameController();
    game.setMode('online');
    await game.startRandomMatch();
    network.callbacks!.onMatchFound('ABC123', 'BLACK', { name: 'op', rating: 1200 });
  });
  afterEach(() => { game.destroy(); vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('서버가 준 남은 시간을 표시하고 시간패 판정은 서버에 맡긴다', () => {
    network.callbacks!.onState(initialState(DEFAULT_CONFIG), 30_000);
    expect(game.getSnapshot().moveDeadline! - Date.now()).toBe(30_000);
    vi.advanceTimersByTime(120_000);
    expect(game.getSnapshot().resultTitle).toBeNull();
    network.callbacks!.onMatchResult('WHITE', 'timeout');
    expect(game.getSnapshot().resultTitle).not.toBeNull();
    expect(game.getSnapshot().onlineStatus).toContain('시간 초과');
  });

  it('시계를 보내지 않는 구버전 서버에서는 기존처럼 60초 뒤 시간패로 끝낸다', () => {
    network.callbacks!.onState(initialState(DEFAULT_CONFIG));
    vi.advanceTimersByTime(61_000);
    expect(game.getSnapshot().resultTitle).not.toBeNull();
  });

  it('다시 연결하는 동안에는 착수를 막고, 돌아오면 서버 국면으로 이어 둔다', () => {
    const state = initialState(DEFAULT_CONFIG);
    network.callbacks!.onState(state, 60_000);
    network.callbacks!.onConnectionLost!();
    expect(game.getSnapshot().onlineReconnecting).toBe(true);
    place(game, state);
    expect(network.sendMove).not.toHaveBeenCalled();

    network.callbacks!.onResumed!({ roomId: 'ABC123', side: 'BLACK', matchKind: 'random', state, opponent: { name: 'op', rating: 1200 }, turnTimeLeftMs: 20_000 });
    expect(game.getSnapshot().onlineReconnecting).toBe(false);
    expect(game.getSnapshot().moveDeadline! - Date.now()).toBe(20_000);
    const move = place(game, state);
    expect(network.sendMove).toHaveBeenCalledWith(move);
  });

  it('상대 재접속 대기 시각을 보여 주고, 돌아오면 지운다', () => {
    network.callbacks!.onState(initialState(DEFAULT_CONFIG), 60_000);
    network.callbacks!.onOpponentDisconnected!(60_000);
    expect(game.getSnapshot().opponentAwayUntil! - Date.now()).toBe(60_000);
    network.callbacks!.onOpponentReconnected!();
    expect(game.getSnapshot().opponentAwayUntil).toBeNull();
  });

  it('비운 사이 끝난 대국은 서버가 알려 준 결과로 끝낸다', () => {
    network.callbacks!.onState(initialState(DEFAULT_CONFIG), 60_000);
    network.callbacks!.onConnectionLost!();
    network.callbacks!.onResumeFailed!({ winner: 'WHITE', reason: 'forfeit' });
    expect(game.getSnapshot().resultTitle).not.toBeNull();
    expect(game.getSnapshot().onlineReconnecting).toBe(false);
  });

  it('빠른 대전 결과에 이번 판의 점수 변화를 보여 준다', async () => {
    network.callbacks!.onProfile({ playerId: 'p1', name: 'me', wins: 0, losses: 0, winRate: 0, rating: 1200, rank: 1, totalPlayers: 1 });
    await game.startRandomMatch();
    network.callbacks!.onMatchFound('ROOM02', 'BLACK', { name: 'op', rating: 1200 }, 'random');
    network.callbacks!.onState(initialState(DEFAULT_CONFIG), 60_000);
    expect(game.getSnapshot().resultRatingDelta).toBeNull();
    network.callbacks!.onProfile({ playerId: 'p1', name: 'me', wins: 1, losses: 0, winRate: 100, rating: 1212, rank: 1, totalPlayers: 1 });
    network.callbacks!.onMatchResult('BLACK', 'goal');
    expect(game.getSnapshot().resultRatingDelta).toBe(12);
  });
});

describe('토스 친구 대전 재대결', () => {
  let game: GameController;
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
    game = new GameController();
    game.setMode('online');
    await game.createRoom();
    network.callbacks!.onJoined('ROOM01', 'BLACK');
    network.callbacks!.onMatchFound('ROOM01', 'BLACK', { name: 'friend', rating: 1200 }, 'friend');
    network.callbacks!.onState(initialState(DEFAULT_CONFIG));
    network.callbacks!.onMatchResult('WHITE', 'forfeit');
  });
  afterEach(() => { game.destroy(); vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('재대결을 요청하고, 친구가 먼저 누르면 수락으로 바뀌며, 새 판은 흑백을 바꿔 처음부터 시작한다', () => {
    expect(game.getSnapshot().resultTitle).not.toBeNull();
    expect(game.getSnapshot().resultRatingDelta).toBeNull();
    network.callbacks!.onRematchRequested!();
    expect(game.getSnapshot().rematch).toBe('requested');
    game.requestRematch();
    expect(network.requestRematch).toHaveBeenCalledTimes(1);
    expect(game.getSnapshot().rematch).toBe('waiting');

    network.callbacks!.onMatchFound('ROOM02', 'WHITE', { name: 'friend', rating: 1200 }, 'friend');
    network.callbacks!.onState(initialState(DEFAULT_CONFIG));
    const snap = game.getSnapshot();
    expect(snap.resultTitle).toBeNull();
    expect(snap.onlineSide).toBe('WHITE');
    expect(snap.state.history).toHaveLength(0);
    expect(snap.rematch).toBe('idle');
  });

  it('친구가 나가면 재대결 버튼을 거둔다', () => {
    network.callbacks!.onRematchUnavailable!();
    expect(game.getSnapshot().rematch).toBe('unavailable');
    expect(game.getSnapshot().toast).toContain('재대결');
  });
});
