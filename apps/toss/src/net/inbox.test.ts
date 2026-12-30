import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchAchievements, fetchInbox, InboxRequestError, markInboxRead, saveTournamentReminders } from './inbox';

const message = { id: 'm1', kind: 'tournament', title: '대회', body: '본문', createdAt: '2026-10-01T00:00:00Z', readAt: null, tournamentId: 't1' };
const reply = (status: number, body: unknown) => vi.fn().mockResolvedValue({ status, ok: status >= 200 && status < 300, json: async () => body });

beforeEach(() => {
  const store = new Map([['mongjin.online.identity.v1', JSON.stringify({ playerId: 'p1', token: 't1' })]]);
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: () => {}, removeItem: () => {} });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('우편함 요청', () => {
  it('신원을 본문에 담아 /inbox와 /inbox/read를 호출한다', async () => {
    const fetcher = reply(200, { messages: [message], unreadCount: 1 });
    await expect(fetchInbox({ fetcher, baseUrl: 'http://x' })).resolves.toMatchObject({ unreadCount: 1 });
    expect(fetcher.mock.calls[0]![0]).toBe('http://x/inbox');
    expect(JSON.parse(fetcher.mock.calls[0]![1].body)).toEqual({ playerId: 'p1', token: 't1' });
    await markInboxRead('m1', { fetcher, baseUrl: 'http://x' });
    expect(fetcher.mock.calls[1]![0]).toBe('http://x/inbox/read');
    expect(JSON.parse(fetcher.mock.calls[1]![1].body)).toMatchObject({ id: 'm1' });
  });

  it('인증 실패, 서버 오류, 잘못된 응답을 구분한다', async () => {
    await expect(fetchInbox({ fetcher: reply(401, {}) })).rejects.toMatchObject({ kind: 'auth' });
    await expect(fetchInbox({ fetcher: reply(500, {}) })).rejects.toMatchObject({ kind: 'server' });
    await expect(fetchInbox({ fetcher: reply(200, { messages: [{ id: 1 }], unreadCount: 0 }) })).rejects.toMatchObject({ kind: 'invalid-response' });
    await expect(fetchInbox({ fetcher: vi.fn().mockRejectedValue(new Error('offline')) })).rejects.toMatchObject({ kind: 'network' });
  });

  it('저장된 신원이 없으면 요청하지 않는다', async () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
    const fetcher = reply(200, { messages: [], unreadCount: 0 });
    await expect(fetchInbox({ fetcher })).rejects.toBeInstanceOf(InboxRequestError);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('업적과 알림 설정 응답을 검증한다', async () => {
    await expect(fetchAchievements({ fetcher: reply(200, { achievements: [{ id: 'a', title: '우승', tournamentId: 't1', earnedAt: '2026-10-01T00:00:00Z' }] }) })).resolves.toHaveLength(1);
    const fetcher = reply(200, { tournamentReminders: true });
    await expect(saveTournamentReminders(true, { fetcher })).resolves.toBe(true);
    expect(JSON.parse(fetcher.mock.calls[0]![1].body)).toMatchObject({ tournamentReminders: true });
    await expect(saveTournamentReminders(true, { fetcher: reply(200, { tournamentReminders: 'yes' }) })).rejects.toMatchObject({ kind: 'invalid-response' });
  });
});
