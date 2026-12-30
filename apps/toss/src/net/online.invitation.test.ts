import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, initialState } from '../../../../packages/game-core/src';
import { INVITATION_FEATURE } from '../../../../src/net/invitationProtocol';
import { OnlineClient, type OnlineCallbacks } from './online';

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
  close() { this.readyState = FakeSocket.CLOSED; this.onclose?.(); }
}

const profile = { playerId: 'p1', name: 'me', wins: 0, losses: 0, winRate: 0, rating: 1200, rank: 1, totalPlayers: 2 };
const callbacks = () => ({
  onState: vi.fn(), onJoined: vi.fn(), onMatchFound: vi.fn(), onMatchResult: vi.fn(), onProfile: vi.fn(),
  onOpponentLeft: vi.fn(), onMatchmakingTimeout: vi.fn(), onError: vi.fn(), onStatus: vi.fn(),
  onInvitation: vi.fn(), onInvitationClosed: vi.fn(), onInvitationError: vi.fn(), onOnlineVisibility: vi.fn(),
  onDisconnected: vi.fn(),
} satisfies OnlineCallbacks);

let store: Map<string, string>;
let clients: OnlineClient[] = [];

beforeEach(() => {
  FakeSocket.instances = [];
  clients = [];
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('document', { visibilityState: 'visible' });
  vi.stubGlobal('WebSocket', FakeSocket);
  store = new Map([['mongjin.online.identity.v1', JSON.stringify({ playerId: 'p1', token: 't1' })]]);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  });
});

afterEach(() => {
  for (const client of clients) client.disconnect();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Toss invitation transport', () => {
  it('advertises invitations and sends the latest presence only after IDENTITY on every connection', async () => {
    const events = callbacks();
    const client = new OnlineClient(events, 'wss://test.invalid');
    clients.push(client);
    client.updatePresence('playing');

    const firstConnect = client.connect();
    const first = FakeSocket.instances[0]!;
    first.open();
    await firstConnect;
    expect(first.sent[0]).toMatchObject({ type: 'HELLO', features: ['resume', 'server-clock', INVITATION_FEATURE] });
    expect(first.sent.some(message => message.type === 'UPDATE_PRESENCE')).toBe(false);

    first.receive({ type: 'IDENTITY', ...profile, profile });
    expect(first.sent.at(-1)).toEqual({ type: 'UPDATE_PRESENCE', state: 'playing' });

    client.updatePresence('idle');
    first.close();
    const secondConnect = client.connect();
    const second = FakeSocket.instances[1]!;
    second.open();
    await secondConnect;
    expect(second.sent.some(message => message.type === 'UPDATE_PRESENCE')).toBe(false);
    second.receive({ type: 'IDENTITY', ...profile, profile });
    expect(second.sent.at(-1)).toEqual({ type: 'UPDATE_PRESENCE', state: 'idle' });
  });

  it('retains the accepted friend-match transition when MATCH_FOUND precedes INVITATION_CLOSED', async () => {
    const events = callbacks();
    const client = new OnlineClient(events, 'wss://test.invalid');
    clients.push(client);
    const connecting = client.connect();
    const socket = FakeSocket.instances[0]!;
    socket.open();
    await connecting;
    socket.receive({ type: 'IDENTITY', ...profile, profile });
    socket.receive({ type: 'INVITATION', direction: 'outgoing', invitation: {
      id: 'invite-1', from: { playerId: 'p1', name: 'me', rating: 1200 },
      to: { playerId: 'p2', name: 'op', rating: 1210 }, expiresAt: Date.now() + 30_000,
    } });

    socket.receive({ type: 'MATCH_FOUND', matchKind: 'friend', roomId: 'FRIEND1', side: 'WHITE', state: initialState(DEFAULT_CONFIG), opponent: { name: 'op', rating: 1210 } });
    socket.receive({ type: 'INVITATION_CLOSED', invitationId: 'invite-1', reason: 'accepted' });
    expect(events.onMatchFound).toHaveBeenCalledTimes(1);
    expect(events.onInvitationClosed).toHaveBeenCalledWith('invite-1', 'accepted');
  });
});
