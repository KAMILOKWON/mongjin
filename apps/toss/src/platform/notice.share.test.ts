import { describe, expect, it, vi } from 'vitest';

vi.mock('@apps-in-toss/web-framework', () => ({ Notification: {}, Share: {}, getSchemeUri: () => 'intoss://mongjin?tournament=event-7' }));

const { canOfferTournamentReminders, requestTournamentReminderAgreement } = await import('./notice');
const { launchTournamentId, parseTournamentLaunch, shareTournament, tournamentDeepLink } = await import('./share');

function notification(result: 'newAgreement' | 'alreadyAgreed' | 'agreementRejected' | 'error', supported = true) {
  const requestAgreement = Object.assign(vi.fn((params: { onEvent: (r: { type: string }) => void; onError: (e: unknown) => void }) => {
    queueMicrotask(() => (result === 'error' ? params.onError(new Error('x')) : params.onEvent({ type: result })));
    return vi.fn();
  }), { isSupported: () => supported });
  return { requestAgreement } as never;
}

describe('대회 알림 동의', () => {
  it('승인된 템플릿 코드가 없거나 지원하지 않으면 제공하지 않는다', async () => {
    expect(canOfferTournamentReminders(null, notification('newAgreement'))).toBe(false);
    expect(canOfferTournamentReminders('code', notification('newAgreement', false))).toBe(false);
    await expect(requestTournamentReminderAgreement(null, notification('newAgreement'))).resolves.toBe('unavailable');
  });

  it('동의, 거절, 오류를 구분한다', async () => {
    await expect(requestTournamentReminderAgreement('code', notification('newAgreement'))).resolves.toBe('agreed');
    await expect(requestTournamentReminderAgreement('code', notification('alreadyAgreed'))).resolves.toBe('agreed');
    await expect(requestTournamentReminderAgreement('code', notification('agreementRejected'))).resolves.toBe('rejected');
    await expect(requestTournamentReminderAgreement('code', notification('error'))).resolves.toBe('error');
  });
});

describe('대회 공유', () => {
  it('대회 ID가 담긴 링크를 만들고 다시 읽는다', () => {
    const link = tournamentDeepLink('event 7');
    expect(link).toBe('intoss://mongjin?tournament=event%207');
    expect(parseTournamentLaunch(link)).toBeNull();
    expect(parseTournamentLaunch(tournamentDeepLink('event-7'))).toBe('event-7');
    expect(parseTournamentLaunch('?tournament=event-7&x=1')).toBe('event-7');
    expect(parseTournamentLaunch('?tournament=bad id!')).toBeNull();
    expect(parseTournamentLaunch('?tournament=event.7')).toBeNull();
    expect(parseTournamentLaunch('?tournament=a:b')).toBeNull();
    expect(parseTournamentLaunch('?tournament=' + 'a'.repeat(64))).toBe('a'.repeat(64));
    expect(parseTournamentLaunch('?tournament=' + 'a'.repeat(65))).toBeNull();
    expect(launchTournamentId()).toBe('event-7');
  });

  it('공유 시트에 실제 링크를 담아 사용자가 누를 때만 연다', async () => {
    const api = { createLink: vi.fn().mockResolvedValue('https://toss.im/x'), sendMessage: vi.fn().mockResolvedValue(undefined) };
    await expect(shareTournament({ id: 'event-7', title: '제2회 대회' }, api)).resolves.toEqual({ ok: true, url: 'https://toss.im/x' });
    expect(api.createLink).toHaveBeenCalledWith({ path: 'intoss://mongjin?tournament=event-7' });
    expect(api.sendMessage).toHaveBeenCalledWith({ message: '제2회 대회\nhttps://toss.im/x' });
    const failing = { createLink: vi.fn().mockRejectedValue(new Error('x')), sendMessage: vi.fn() };
    await expect(shareTournament({ id: 'event-7', title: 't' }, failing)).resolves.toEqual({ ok: false });
    expect(failing.sendMessage).not.toHaveBeenCalled();
  });
});
