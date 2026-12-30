import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OnlineClient, type OnlineCallbacks } from './online';
import { getPreviousIdentity, markPreviousIdentityChecked } from '../platform/previousIdentity';

vi.mock('../platform/gameUserKey', () => ({ getGameUserHash: vi.fn() }));
vi.mock('../platform/previousIdentity', () => ({
  getPreviousIdentity: vi.fn(),
  markPreviousIdentityChecked: vi.fn(),
}));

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

async function connected() {
  const client = new OnlineClient(callbacks(), 'wss://test.invalid');
  const connecting = client.connect();
  FakeSocket.instances.at(-1)!.open();
  await connecting;
  return { client, socket: FakeSocket.instances.at(-1)! };
}

let store: Map<string, string>;

beforeEach(() => {
  FakeSocket.instances = [];
  vi.mocked(getPreviousIdentity).mockReset();
  vi.mocked(markPreviousIdentityChecked).mockReset();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('WebSocket', FakeSocket);
  store = new Map([['mongjin.online.identity.v1', JSON.stringify({ playerId: 'new-empty', token: 'new-token' })]]);
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
});

afterEach(() => { vi.unstubAllGlobals(); });

describe('이전 저장소 옛 신분으로 프로필 되찾기', () => {
  it('옛 신분을 HELLO에 함께 보내고, 서버가 돌려준 신분을 저장한 뒤 다시 보내지 않는다', async () => {
    vi.mocked(getPreviousIdentity).mockReturnValue({ playerId: 'old-player', token: 'old-token' });
    const { client, socket } = await connected();
    expect(socket.sent[0]).toMatchObject({
      type: 'HELLO',
      playerId: 'new-empty',
      token: 'new-token',
      previousIdentity: { playerId: 'old-player', token: 'old-token' },
    });

    socket.receive({ type: 'IDENTITY', playerId: 'old-player', token: 'old-token', profile: { name: '옛 이름', rating: 1400 } });
    expect(JSON.parse(store.get('mongjin.online.identity.v1')!)).toMatchObject({ playerId: 'old-player', token: 'old-token' });
    expect(markPreviousIdentityChecked).toHaveBeenCalledTimes(1);
    client.disconnect();
  });

  it('옛 신분이 없으면 HELLO에 싣지 않고 확인 표시도 남기지 않는다', async () => {
    vi.mocked(getPreviousIdentity).mockReturnValue(undefined);
    const { client, socket } = await connected();
    expect(socket.sent[0]).not.toHaveProperty('previousIdentity');
    socket.receive({ type: 'IDENTITY', playerId: 'new-empty', token: 'new-token', profile: { name: 'n', rating: 1200 } });
    expect(markPreviousIdentityChecked).not.toHaveBeenCalled();
    client.disconnect();
  });
});
