import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchTournamentStatus, recordPractice, reportTournamentEvent, TournamentConnection } from './tournament';

class FakeSocket {
  static readonly OPEN = 1;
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
  close() { this.readyState = 3; this.onclose?.(); }
}

const snapshot = (id: string) => ({
  protocolVersion: 2, phase: 'active', serverNow: 1_000, eligible: true, registered: true, joined: true,
  status: 'idle', standings: [], config: { id, title: id, startsAt: 0, endsAt: 9 },
});

function connected(requested: string | null = null) {
  const callbacks = { onSnapshot: vi.fn(), onStatus: vi.fn(), onError: vi.fn() };
  const connection = new TournamentConnection(callbacks, requested);
  connection.connect();
  const socket = FakeSocket.instances.at(-1)!;
  socket.open();
  socket.receive({ type: 'IDENTITY', playerId: 'p1', token: 't1' });
  return { connection, socket, callbacks };
}

beforeEach(() => {
  FakeSocket.instances = [];
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('WebSocket', FakeSocket);
  const store = new Map([['mongjin.online.identity.v1', JSON.stringify({ playerId: 'p1', token: 't1' })]]);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('대회 연결 v2', () => {
  it('첫 STATUS에 요청한 대회를 싣고 모든 명령에 protocolVersion을 붙인다', () => {
    const { connection, socket } = connected('event-2');
    expect(socket.sent[0]).toMatchObject({ type: 'HELLO', playerId: 'p1', token: 't1' });
    expect(socket.sent[1]).toEqual({ type: 'TOURNAMENT_STATUS', protocolVersion: 2, tournamentId: 'event-2' });
    expect(connection.send({ type: 'TOURNAMENT_JOIN' })).toBe(true);
    expect(socket.sent[2]).toEqual({ type: 'TOURNAMENT_JOIN', protocolVersion: 2, tournamentId: 'event-2' });
  });

  it('이후 명령은 마지막 스냅샷의 대회를 가리켜 다른 대회로 새지 않는다', () => {
    const { connection, socket } = connected('event-2');
    socket.receive({ type: 'TOURNAMENT_SNAPSHOT', snapshot: snapshot('event-3') });
    connection.send({ type: 'TOURNAMENT_REGISTER' });
    expect(socket.sent.at(-1)).toMatchObject({ type: 'TOURNAMENT_REGISTER', tournamentId: 'event-3', protocolVersion: 2 });
    connection.selectTournament('event-4');
    expect(socket.sent.at(-1)).toMatchObject({ type: 'TOURNAMENT_STATUS', tournamentId: 'event-4' });
  });

  it('인증 전에는 보내지 못하고 false를 돌려준다', () => {
    const callbacks = { onSnapshot: vi.fn(), onStatus: vi.fn(), onError: vi.fn() };
    const connection = new TournamentConnection(callbacks);
    connection.connect();
    FakeSocket.instances.at(-1)!.open();
    expect(connection.send({ type: 'TOURNAMENT_JOIN' })).toBe(false);
  });

  it('v2 필드가 없는 스냅샷은 받아들이지 않는다', () => {
    const { socket, callbacks } = connected();
    const { registered: _registered, ...legacy } = snapshot('event-1');
    socket.receive({ type: 'TOURNAMENT_SNAPSHOT', snapshot: legacy });
    expect(callbacks.onSnapshot).not.toHaveBeenCalled();
    expect(callbacks.onError).toHaveBeenCalled();
  });

  it('훈련 수 요청에 판마다 고정된 practiceId를 담는다', async () => {
    const { connection } = connected();
    const fetcher = vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => JSON.stringify({ model: 'Mandako', move: { kind: 'PLACE', to: { r: 1, c: 1 } } }) });
    vi.stubGlobal('fetch', fetcher);
    await connection.practiceMove('practice-1', [], undefined);
    const body = JSON.parse(fetcher.mock.calls[0]![1].body as string);
    expect(body).toMatchObject({ playerId: 'p1', practiceId: 'practice-1', moves: [] });
    expect(fetcher.mock.calls[0]![0]).toContain('/tournament/practice-move');
  });
});

describe('훈련 기록과 상태 조회', () => {
  it('통계 요청은 신원과 대회를 담고 실패해도 예외를 던지지 않는다', async () => {
    const ok = vi.fn().mockResolvedValue({ ok: true });
    await expect(reportTournamentEvent('event-1', 'view', ok)).resolves.toBe(true);
    expect(ok.mock.calls[0]![0]).toContain('/tournament/analytics');
    expect(JSON.parse(ok.mock.calls[0]![1].body as string)).toEqual({
      playerId: 'p1', token: 't1', tournamentId: 'event-1', eventId: 'event-1', kind: 'view',
    });
    await expect(reportTournamentEvent('event-1', 'invite', vi.fn().mockRejectedValue(new Error('offline')))).resolves.toBe(false);
    await expect(reportTournamentEvent('event-1', 'practice_start', vi.fn().mockResolvedValue({ ok: false }))).resolves.toBe(false);
    await expect(reportTournamentEvent('', 'view', ok)).resolves.toBe(false);
  });

  it('영수증을 받은 경우에만 저장 성공으로 본다', async () => {
    const good = vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => JSON.stringify({ saved: true, completed: true, completedCount: 3 }) });
    vi.stubGlobal('fetch', good);
    await expect(recordPractice('practice-1', [], 'completed', { keepalive: true })).resolves.toMatchObject({ completedCount: 3 });
    const init = good.mock.calls[0]![1];
    expect(init.keepalive).toBe(true);
    expect(JSON.parse(init.body as string)).toMatchObject({ practiceId: 'practice-1', reason: 'completed' });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => JSON.stringify({ saved: false }) }));
    await expect(recordPractice('practice-1', [], 'interrupted')).rejects.toThrow();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500, text: async () => '' }));
    await expect(recordPractice('practice-1', [], 'resign')).rejects.toThrow();
  });

  it('대회 ID를 지정해 상태를 조회한다', async () => {
    const fetcher = vi.fn().mockResolvedValue({
      ok: true, status: 200,
      text: async () => JSON.stringify({ protocolVersion: 2, phase: 'disabled', serverNow: 1, entrantCount: 0, registrationCount: 0, config: null, nextTournament: null }),
    });
    vi.stubGlobal('fetch', fetcher);
    await fetchTournamentStatus(undefined, 'event 9');
    expect(fetcher.mock.calls[0]![0]).toMatch(/\/tournament\/status\?tournamentId=event%209$/);
  });
});
