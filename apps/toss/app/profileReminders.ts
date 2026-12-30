import { isNotificationPreferences, NOTIFICATION_PREFERENCES_PATH, postAuthed, saveTournamentReminders } from '../src/net/inbox';
import { storedCredentials } from '../src/net/online';
import { canOfferTournamentReminders, requestTournamentReminderAgreement, type ReminderAgreement } from '../src/platform/notice';

export const PROFILE_REMINDER_STORAGE_KEY = 'mongjin.toss.tournament-reminders.v1';
export type ProfileReminderResult = { kind: 'saved'; enabled: boolean } | { kind: 'denied' | 'unavailable' };

export async function readProfileReminders(signal?: AbortSignal): Promise<boolean> {
  const preferences = await postAuthed(NOTIFICATION_PREFERENCES_PATH, {}, isNotificationPreferences, { signal });
  return preferences.tournamentReminders;
}

/** Consent is requested only for an explicit enable action, before any preference write. */
export async function updateProfileReminders(enabled: boolean, dependencies: {
  hasIdentity: () => boolean;
  supported: () => boolean;
  agreement: () => Promise<ReminderAgreement>;
  save: (enabled: boolean) => Promise<boolean>;
} = {
  hasIdentity: () => storedCredentials() !== null,
  supported: canOfferTournamentReminders,
  agreement: requestTournamentReminderAgreement,
  save: saveTournamentReminders,
}, active: () => boolean = () => true): Promise<ProfileReminderResult> {
  if (!dependencies.hasIdentity()) throw new Error('PROFILE_IDENTITY_REQUIRED');
  if (enabled) {
    if (!dependencies.supported()) return { kind: 'unavailable' };
    const agreement = await dependencies.agreement();
    if (!active()) return { kind: 'unavailable' };
    if (agreement === 'rejected') return { kind: 'denied' };
    if (agreement === 'unavailable') return { kind: 'unavailable' };
    if (agreement !== 'agreed') throw new Error('PROFILE_REMINDER_CONSENT_FAILED');
  }
  if (!active()) return { kind: 'unavailable' };
  return { kind: 'saved', enabled: await dependencies.save(enabled) };
}
