import { describe, expect, it, vi } from 'vitest';

vi.mock('./profileReminders', () => ({ updateProfileReminders: vi.fn() }));

const { acceptTournamentReminders, consentAfterUpdate } = await import('./registrationConsent');
const { updateProfileReminders } = await import('./profileReminders');

const base = { registered: false, pending: false, error: false, canOffer: true, remindersOn: false };

describe('참가 신청 뒤 알림 질문', () => {
  it('직접 누른 신청이 없으면 링크 진입·재접속·이미 신청한 상태에서도 묻지 않는다', () => {
    expect(consentAfterUpdate('none', { ...base, registered: true })).toBe('none');
    expect(consentAfterUpdate('none', { ...base, registered: true, pending: true })).toBe('none');
  });

  it('서버가 신청을 확인한 뒤에만 한 번 묻는다', () => {
    let stage = consentAfterUpdate('awaiting', { ...base, pending: true });
    expect(stage).toBe('awaiting');
    // 신청 응답보다 먼저 온 다른 스냅샷은 미신청이므로 계속 기다린다.
    stage = consentAfterUpdate(stage, { ...base });
    expect(stage).toBe('awaiting');
    stage = consentAfterUpdate(stage, { ...base, registered: true });
    expect(stage).toBe('open');
    // 닫은 뒤에는 같은 신청 상태가 다시 와도 열리지 않는다.
    expect(consentAfterUpdate('none', { ...base, registered: true })).toBe('none');
  });

  it('신청 실패, 알림 미지원, 이미 알림을 켠 경우에는 묻지 않는다', () => {
    expect(consentAfterUpdate('awaiting', { ...base, error: true })).toBe('none');
    expect(consentAfterUpdate('awaiting', { ...base, registered: true, canOffer: false })).toBe('none');
    expect(consentAfterUpdate('awaiting', { ...base, registered: true, remindersOn: true })).toBe('none');
  });

  it('알림 받기 결과는 동의·거절·미지원·실패로 나뉘고 신청 취소를 만들지 않는다', async () => {
    await expect(acceptTournamentReminders(async () => ({ kind: 'saved', enabled: true }))).resolves.toBe('on');
    await expect(acceptTournamentReminders(async () => ({ kind: 'denied' }))).resolves.toBe('declined');
    await expect(acceptTournamentReminders(async () => ({ kind: 'unavailable' }))).resolves.toBe('failed');
    await expect(acceptTournamentReminders(async () => { throw new Error('network'); })).resolves.toBe('failed');
  });

  it('기본 경로는 기존 동의·저장 헬퍼로 알림 켜기만 요청한다', async () => {
    vi.mocked(updateProfileReminders).mockResolvedValue({ kind: 'saved', enabled: true });
    await expect(acceptTournamentReminders()).resolves.toBe('on');
    expect(updateProfileReminders).toHaveBeenCalledWith(true);
  });
});
