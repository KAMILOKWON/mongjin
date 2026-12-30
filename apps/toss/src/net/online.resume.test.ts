import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, initialState } from '../../../../packages/game-core/src';
import { INVITATION_FEATURE } from '../../../../src/net/invitationProtocol';
import { OnlineClient, type OnlineCallbacks } from './online';
import { getGameUserHash } from '../platform/gameUserKey';

vi.mock('../platform/gameUserKey', () => ({ getGameUserHash: vi.fn() }));

/** 서버 대신 메시지를 기록하고, 테스트가 서버 메시지와 연결 종료를 주입하는 가짜 소켓 */
class FakeSocket {
  static readonly OPEN = 1;
  static readonly CLOSED = 3;
  static instances: FakeSocket[] = [];
  readyState = 0;
  sent: Array<Record<string, unknown>> = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  constructor(readonly url: string) { FakeSocket.instances.push(this); }
  open() { this.readyState = FakeSocket.OPEN; this.onopen?.(); }
  send(raw: string) { this.sent.push(JSON.parse(raw)); }
  receive(message: object) { this.onmessage?.({ data: JSON.stringify(message) }); }
  close() { if (this.readyState === FakeSocket.CLOSED) return; this.readyState = FakeSocket.CLOSED; this.onclose?.(); }
}

function callbacks() {
  return {
    onState: vi.fn(), onJoined: vi.fn(), onMatchFound: vi.fn(), onMatchResult: vi.fn(), onProfile: vi.fn(),
    onOpponentLeft: vi.fn(), onMatchmakingTimeout: vi.fn(), onError: vi.fn(), onStatus: vi.fn(),
    onConnectionLost: vi.fn(), onResumed: vi.fn(), onResumeFailed: vi.fn(),
    onOpponentDisconnected: vi.fn(), onOpponentReconnected: vi.fn(),
  } satisfies OnlineCallbacks;
}

async function inGame() {
  const events = callbacks();
  const client = new OnlineClient(events, 'wss://test.invalid');
  const connecting = client.connect();
  FakeSocket.instances.at(-1)!.open();
  await connecting;
  const socket = FakeSocket.instances.at(-1)!;
  socket.receive({ type: 'MATCH_FOUND', roomId: 'ABC123', side: 'BLACK', state: initialState(DEFAULT_CONFIG), opponent: { name: 'op', rating: 1200 }, turnTimeLeftMs: 60_000 });
  return { client, events, socket };
}

beforeEach(() => {
  FakeSocket.instances = [];
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('WebSocket', FakeSocket);
  const store = new Map([['mongjin.online.identity.v1', JSON.stringify({ playerId: 'p1', token: 't1' })]]);
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
});

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('토스 온라인 재접속', () => {
  it('저장된 세션이 없어도 첫 연결에서 프로필 복구 식별값과 지원 기능을 함께 보낸다', async () => {
    localStorage.removeItem('mongjin.online.identity.v1');
    vi.mocked(getGameUserHash).mockReturnValueOnce('test-game-user-hash');
    const { client, socket } = await inGame();
    expect(socket.sent[0]).toEqual({
      type: 'HELLO', gameUserHash: 'test-game-user-hash', features: ['resume', 'server-clock', INVITATION_FEATURE],
    });
    client.disconnect();
  });

  it('기능을 알리고, 예상치 못한 끊김 뒤 같은 방으로 돌아간다', async () => {
    const { events, socket } = await inGame();
    expect(socket.sent[0]).not.toHaveProperty('gameUserHash');
    expect(socket.sent[0]).toMatchObject({ type: 'HELLO', playerId: 'p1', token: 't1', features: ['resume', 'server-clock', INVITATION_FEATURE] });
    expect(events.onState).toHaveBeenCalledWith(expect.anything(), 60_000);

    socket.close();
    expect(events.onConnectionLost).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(FakeSocket.instances).toHaveLength(2));
    const next = FakeSocket.instances[1]!;
    next.open();
    await vi.waitFor(() => expect(next.sent.map((m) => m.type)).toEqual(['HELLO', 'RESUME']));
    expect(next.sent[1]).toEqual({ type: 'RESUME', roomId: 'ABC123' });
    next.receive({ type: 'RESUMED', roomId: 'ABC123', side: 'BLACK', matchKind: 'random', state: initialState(DEFAULT_CONFIG), opponent: { name: 'op', rating: 1200 }, turnTimeLeftMs: 42_000 });
    expect(events.onResumed).toHaveBeenCalledWith(expect.objectContaining({ roomId: 'ABC123', side: 'BLACK', turnTimeLeftMs: 42_000 }));
    expect(events.onError).not.toHaveBeenCalled();
  });

  it('직접 나가거나 결과가 난 뒤의 끊김은 재접속하지 않는다', async () => {
    const first = await inGame();
    first.client.disconnect();
    expect(first.events.onConnectionLost).not.toHaveBeenCalled();

    const second = await inGame();
    second.socket.receive({ type: 'MATCH_RESULT', winner: 'WHITE', reason: 'timeout', profile: { playerId: 'p1' } });
    expect(second.events.onMatchResult).toHaveBeenCalledWith('WHITE', 'timeout');
    second.socket.close();
    expect(second.events.onConnectionLost).not.toHaveBeenCalled();
  });

  it('화면 복귀 시 응답 없는 소켓은 새 연결로 바꾼다', async () => {
    const { client, events, socket } = await inGame();
    vi.useFakeTimers();
    const check = client.checkConnection();
    expect(socket.sent.at(-1)).toEqual({ type: 'GET_PROFILE' });
    await vi.advanceTimersByTimeAsync(3_100);
    await check;
    expect(events.onConnectionLost).toHaveBeenCalledTimes(1);
    expect(FakeSocket.instances).toHaveLength(2);
  });

  it('비운 사이 끝난 대국은 그 결과를 알려 준다', async () => {
    const { events, socket } = await inGame();
    socket.close();
    await vi.waitFor(() => expect(FakeSocket.instances).toHaveLength(2));
    const next = FakeSocket.instances[1]!;
    next.open();
    await vi.waitFor(() => expect(next.sent.some((m) => m.type === 'RESUME')).toBe(true));
    next.receive({ type: 'RESUME_FAILED', roomId: 'ABC123', result: { roomId: 'ABC123', winner: 'WHITE', reason: 'forfeit' }, profile: { playerId: 'p1' } });
    expect(events.onResumeFailed).toHaveBeenCalledWith({ winner: 'WHITE', reason: 'forfeit' });
  });
});
