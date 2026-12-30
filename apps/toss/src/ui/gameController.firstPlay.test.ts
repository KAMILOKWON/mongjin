import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyMove, DEFAULT_CONFIG, getResult, initialState, legalMoves, type GameState, type Move } from '../../../../packages/game-core/src';
import type { OnlineCallbacks, PlayerProfile } from '../net/online';

interface MockClient {
  callbacks: OnlineCallbacks;
  connected: boolean;
  connect: ReturnType<typeof vi.fn>;
  getProfile: ReturnType<typeof vi.fn>;
  reportFirstMovePlayed: ReturnType<typeof vi.fn>;
  createRoom: ReturnType<typeof vi.fn>;
  startMatchmaking: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

const { harness, loginWithToss } = vi.hoisted(() => ({
  harness: { clients: [] as MockClient[], playerId: null as string | null },
  loginWithToss: vi.fn(),
}));

vi.mock('../net/online', () => ({
  hasIdentity: () => harness.playerId !== null,
  hasTossIdentity: () => harness.playerId !== null,
  storedPlayerId: () => harness.playerId,
  OnlineClient: class {
    callbacks: OnlineCallbacks;
    connected = false;
    connect = vi.fn(async () => { this.connected = true; });
    getProfile = vi.fn(async () => { await this.connect(); });
    reportFirstMovePlayed = vi.fn(() => this.connected);
    createRoom = vi.fn(async () => { await this.connect(); });
    startMatchmaking = vi.fn(async () => { await this.connect(); });
    disconnect = vi.fn(() => { this.connected = false; });
    constructor(callbacks: OnlineCallbacks) {
      this.callbacks = callbacks;
      harness.clients.push(this);
    }
  },
}));
vi.mock('../net/tossLogin', () => ({ loginWithToss }));
vi.mock('../../../../packages/game-ai/src', () => ({
  chooseMove: vi.fn(() => null),
  getBotBrain: vi.fn(() => ({ hintsFor: () => [], onGameEnd: vi.fn() })),
}));

import { GameController } from './gameController';

const profile = (hasPlayedMove: boolean): PlayerProfile => ({
  playerId: 'toss-player',
  name: '테스터',
  wins: 0,
  losses: 0,
  winRate: 0,
  rating: 1200,
  rank: 1,
  totalPlayers: 1,
  legacyMigrationComplete: true,
  hasPlayedMove,
});

function client(): MockClient {
  return harness.clients.at(-1)!;
}

/** Use the controller's real input path with a legal placement. */
function placeFirstGuard(game: GameController): void {
  const state = game.getSnapshot().state;
  const placement = legalMoves(state, DEFAULT_CONFIG).find((move): move is Extract<Move, { kind: 'PLACE' }> => move.kind === 'PLACE');
  expect(placement).toBeDefined();
  const move = placement!;
  const key = move.to.r + ',' + move.to.c;
  const input = game as unknown as {
    onCellClick: (r: number, c: number, moves: Map<string, Move>, places: Map<string, Move>) => void;
  };
  input.onCellClick(move.to.r, move.to.c, new Map(), new Map([[key, move]]));
  expect(game.getSnapshot().state.history).toHaveLength(1);
}

/** A terminal board delivered by the server after a real opening placement. */
function goalState(): GameState {
  const opening = legalMoves(initialState(DEFAULT_CONFIG), DEFAULT_CONFIG).find((move) => move.kind === 'PLACE')!;
  const state = applyMove(initialState(DEFAULT_CONFIG), opening);
  const king = state.board[8][4]!;
  state.board[8][4] = null;
  state.board[0][3] = king;
  expect(getResult(state, DEFAULT_CONFIG)).toEqual({ winner: 'BLACK', reason: 'goal' });
  return state;
}

describe('첫 대국 컨트롤러 회귀', () => {
  const storage = new Map<string, string>();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => { storage.set(key, value); },
      removeItem: (key: string) => { storage.delete(key); },
    });
    storage.clear();
    harness.clients.length = 0;
    harness.playerId = null;
    loginWithToss.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('로그인 중 실제 첫 배치를 둬도 게스트 연결 없이 인증 프로필에 첫 수를 신고한다', async () => {
    let finishLogin!: () => void;
    const loginGate = new Promise<void>((resolve) => { finishLogin = resolve; });
    loginWithToss.mockImplementation(async () => {
      await loginGate;
      harness.playerId = 'toss-player';
      return { ok: true };
    });
    const game = new GameController();
    game.init({ fetchProfile: true });
    const disconnectsBeforePractice = client().disconnect.mock.calls.length;
    game.startFirstPlay();
    expect(client().disconnect).toHaveBeenCalledTimes(disconnectsBeforePractice);
    placeFirstGuard(game);

    expect(client().connect).not.toHaveBeenCalled();
    expect(client().reportFirstMovePlayed).not.toHaveBeenCalled();
    expect(game.getSnapshot().needsFirstPlay).toBe(false);

    finishLogin();
    await (game as unknown as { initialSession: Promise<void> }).initialSession;
    expect(client().connect).toHaveBeenCalledTimes(1);
    expect(client().reportFirstMovePlayed).not.toHaveBeenCalled();
    client().callbacks.onProfile(profile(false));
    expect(client().reportFirstMovePlayed).toHaveBeenCalledTimes(1);
    expect(storage.get('mongjin.ait.first-move.v1.toss-player')).toBe('1');
    game.destroy();
  });

  it('전송 뒤 원격 false가 다시 오면 재신고하고 true를 받으면 멈춘다', async () => {
    const game = new GameController();
    game.startFirstPlay();
    await client().connect();
    placeFirstGuard(game);
    client().callbacks.onProfile(profile(false));
    expect(client().reportFirstMovePlayed).toHaveBeenCalledTimes(1);
    client().callbacks.onProfile(profile(false));
    expect(client().reportFirstMovePlayed).toHaveBeenCalledTimes(2);
    client().callbacks.onProfile(profile(true));
    client().callbacks.onProfile(profile(true));
    expect(client().reportFirstMovePlayed).toHaveBeenCalledTimes(2);
    game.destroy();
  });

  it('첫 대국을 계속 두어 자연 종료해도 연습 증거를 유지한다', async () => {
    const game = new GameController();
    game.startFirstPlay();
    placeFirstGuard(game);
    game.continueFirstPlay();
    const internal = game as unknown as { states: GameState[]; notify: () => void };
    internal.states = [goalState()];
    internal.notify();
    expect(game.getSnapshot().isFirstPlayPractice).toBe(true);
    expect(game.getSnapshot().promotionEvidence).toMatchObject({
      reason: 'goal',
      humanMoveCount: 1,
      isPractice: true,
      confirmed: true,
    });
    game.destroy();
  });

  it('친구 대국은 서버의 자연 종료 STATE만으로 확정 증거가 된다', async () => {
    const game = new GameController();
    game.setMode('online');
    await game.createRoom();
    client().callbacks.onJoined('ABCDEF', 'BLACK');
    client().callbacks.onState(goalState());
    expect(game.getSnapshot().promotionEvidence).toMatchObject({
      reason: 'goal',
      humanMoveCount: 1,
      isPractice: false,
      confirmed: true,
    });
    game.destroy();
  });

  it('서버 봇 대국은 자연 종료 STATE 뒤 MATCH_RESULT를 받아야 확정된다', async () => {
    const game = new GameController();
    await game.startRandomMatch();
    client().callbacks.onMatchFound('ABCDEF', 'BLACK', { name: '공식 봇', rating: 1200, isBot: true });
    client().callbacks.onState(goalState());
    expect(game.getSnapshot().promotionEvidence).toMatchObject({
      reason: 'goal',
      humanMoveCount: 1,
      isPractice: false,
      confirmed: false,
    });
    client().callbacks.onMatchResult('BLACK', 'goal');
    expect(game.getSnapshot().promotionEvidence).toMatchObject({ reason: 'goal', confirmed: true });
    game.destroy();
  });
});
