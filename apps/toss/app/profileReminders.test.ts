import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/net/inbox', () => ({
  isNotificationPreferences: vi.fn(), NOTIFICATION_PREFERENCES_PATH: '/notifications/preferences',
  postAuthed: vi.fn(), saveTournamentReminders: vi.fn(),
}));
vi.mock('../src/net/online', () => ({ storedCredentials: vi.fn() }));
vi.mock('../src/platform/notice', () => ({ canOfferTournamentReminders: vi.fn(), requestTournamentReminderAgreement: vi.fn() }));

const { updateProfileReminders, readProfileReminders } = await import('./profileReminders');
const { postAuthed, isNotificationPreferences } = await import('../src/net/inbox');

function dependencies() {
  return {
    hasIdentity: () => true,
    supported: () => true,
    agreement: vi.fn(async () => 'agreed' as const),
    save: vi.fn(async (enabled: boolean) => enabled),
  };
}

describe('Profile reminder consent and persistence', () => {
  it('reads the authenticated server preference without asking consent or changing it', async () => {
    vi.mocked(postAuthed).mockResolvedValue({ tournamentReminders: true });
    const controller = new AbortController();
    await expect(readProfileReminders(controller.signal)).resolves.toBe(true);
    expect(postAuthed).toHaveBeenCalledWith('/notifications/preferences', {}, isNotificationPreferences, { signal: controller.signal });
  });

  it('does not open consent or write preferences without an identity', async () => {
    const deps = { ...dependencies(), hasIdentity: () => false };
    await expect(updateProfileReminders(true, deps)).rejects.toThrow('PROFILE_IDENTITY_REQUIRED');
    expect(deps.agreement).not.toHaveBeenCalled();
    expect(deps.save).not.toHaveBeenCalled();
  });

  it('supports older SDKs without opening consent or saving an enable', async () => {
    const deps = { ...dependencies(), supported: () => false };
    await expect(updateProfileReminders(true, deps)).resolves.toEqual({ kind: 'unavailable' });
    expect(deps.agreement).not.toHaveBeenCalled();
    expect(deps.save).not.toHaveBeenCalled();
  });

  it.each(['rejected', 'unavailable', 'error'] as const)('does not save after %s consent', async (agreement) => {
    const deps = { ...dependencies(), agreement: vi.fn(async () => agreement) };
    if (agreement === 'error') await expect(updateProfileReminders(true, deps)).rejects.toThrow('PROFILE_REMINDER_CONSENT_FAILED');
    else await expect(updateProfileReminders(true, deps)).resolves.toEqual({ kind: agreement === 'rejected' ? 'denied' : 'unavailable' });
    expect(deps.save).not.toHaveBeenCalled();
  });

  it('waits for explicit consent before saving, and reports the server value', async () => {
    let agree!: (value: 'agreed') => void;
    const deps = { ...dependencies(), agreement: vi.fn(() => new Promise<'agreed'>((resolve) => { agree = resolve; })), save: vi.fn(async () => false) };
    const result = updateProfileReminders(true, deps);
    expect(deps.save).not.toHaveBeenCalled();
    agree('agreed');
    await expect(result).resolves.toEqual({ kind: 'saved', enabled: false });
    expect(deps.save).toHaveBeenCalledWith(true);
  });

  it('can disable an existing preference on an older SDK without opening consent', async () => {
    const deps = { ...dependencies(), supported: () => false };
    await expect(updateProfileReminders(false, deps)).resolves.toEqual({ kind: 'saved', enabled: false });
    expect(deps.agreement).not.toHaveBeenCalled();
    expect(deps.save).toHaveBeenCalledWith(false);
  });

  it('does not persist when the profile closes while consent is pending', async () => {
    let agree!: (value: 'agreed') => void;
    let active = true;
    const deps = { ...dependencies(), agreement: vi.fn(() => new Promise<'agreed'>((resolve) => { agree = resolve; })) };
    const result = updateProfileReminders(true, deps, () => active);
    active = false;
    agree('agreed');
    await expect(result).resolves.toEqual({ kind: 'unavailable' });
    expect(deps.save).not.toHaveBeenCalled();
  });

  it('does not report success when the server save fails', async () => {
    const deps = { ...dependencies(), save: vi.fn(async () => { throw new Error('offline'); }) };
    await expect(updateProfileReminders(true, deps)).rejects.toThrow('offline');
  });
});
