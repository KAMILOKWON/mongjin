import { useEffect, useRef, useState } from 'react';
import { openURL } from '@apps-in-toss/web-framework';
import { scoreLabel } from '../../../src/ui/uxCopy';
import type { PlayerAchievement } from '../../../src/net/inboxProtocol';
import { fetchAchievements, InboxRequestError } from '../src/net/inbox';
import { readProfileReminders, updateProfileReminders, PROFILE_REMINDER_STORAGE_KEY } from './profileReminders';
import { profileCopy } from './profileCopy';
import './profile-unified.css';
import type { GameSnapshot } from '@shared/ui/gameController';
import { invitationCopy } from '../../../src/ui/invitationCopy';
import { AppIcon, ScreenNav } from './Brand';
import { SheetDialog } from './SheetDialog';
import { fill, useCopy } from './copy';
import { FeedbackDialog } from './FeedbackDialog';
import { LOCALE_OPTIONS, LOCALE_TAG, settingsStore, useSettings, type ThemePreference } from './settings';

export const DISCORD_URL = 'https://discord.gg/YFZYqN4ExG';

function Choices<T extends string>({ label, options, value, onSelect, className = '', disabled = false, marker = 'check' }: {
  label: string;
  options: Array<{ value: T; label: string }>;
  value: T;
  onSelect: (value: T) => void;
  className?: string;
  disabled?: boolean;
  marker?: 'check' | 'radio';
}) {
  return <div className={`opus-choice-list ${className}`} role="radiogroup" aria-label={label}>
    {options.map(option => <button key={option.value} type="button" className="ait-row" role="radio" aria-checked={value === option.value}
      disabled={disabled} onClick={() => onSelect(option.value)}><span>{option.label}</span>{marker === 'radio'
        ? <span className="ait-choice-radio-marker" aria-hidden="true" />
        : <span aria-hidden="true">{value === option.value ? '✓' : '○'}</span>}</button>)}
  </div>;
}

export function ProfileScreen({ profile, rank, profileName, onNameChange, onSave, onBack, showOnline, showOnlinePending, showOnlineError, onShowOnline }: {
  profile: GameSnapshot['visibleProfile'];
  rank: number | null;
  profileName: string;
  onNameChange: (value: string) => void;
  onSave: () => void;
  onBack: () => void;
  showOnline: boolean;
  showOnlinePending: boolean;
  showOnlineError: boolean;
  onShowOnline: (showOnline: boolean) => void;
}) {
  const copy = useCopy();
  const settings = useSettings();
  const profileText = profileCopy[settings.locale];
  const inviteCopy = invitationCopy[settings.locale];
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [sheet, setSheet] = useState<'nickname' | 'language' | 'appearance' | 'visibility' | 'notifications' | 'achievements' | null>(null);
  const [achievements, setAchievements] = useState<PlayerAchievement[]>([]);
  const [achievementsFailed, setAchievementsFailed] = useState(false);
  const [reloadAchievements, setReloadAchievements] = useState(0);
  const [reminders, setReminders] = useState<boolean | null>(null);
  const [reminderLoading, setReminderLoading] = useState(true);
  const [reminderBusy, setReminderBusy] = useState(false);
  const [reminderStatus, setReminderStatus] = useState<'loadFailed' | 'saveFailed' | 'denied' | 'unavailable' | null>(null);
  const [reloadReminders, setReloadReminders] = useState(0);
  const reminderRequest = useRef(false);
  const reminderGeneration = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    const generation = reminderGeneration.current;
    setReminderLoading(true);
    void readProfileReminders(abort.signal).then((enabled) => {
      if (abort.signal.aborted || generation !== reminderGeneration.current) return;
      setReminders(enabled);
      setReminderStatus(null);
    }).catch(() => {
      if (!abort.signal.aborted && generation === reminderGeneration.current) setReminderStatus('loadFailed');
    }).finally(() => {
      if (!abort.signal.aborted && generation === reminderGeneration.current) setReminderLoading(false);
    });
    return () => abort.abort();
  }, [reloadReminders]);

  const toggleReminder = async () => {
    if (reminderRequest.current || reminderLoading || reminders === null) return;
    reminderRequest.current = true;
    reminderGeneration.current += 1;
    setReminderBusy(true);
    setReminderStatus(null);
    try {
      const outcome = await updateProfileReminders(!reminders, undefined, () => mounted.current);
      if (!mounted.current) return;
      if (outcome.kind === 'saved') {
        setReminders(outcome.enabled);
        try { localStorage.setItem(PROFILE_REMINDER_STORAGE_KEY, outcome.enabled ? 'on' : 'off'); } catch { /* Server remains authoritative. */ }
      } else setReminderStatus(outcome.kind);
    } catch {
      if (mounted.current) setReminderStatus('saveFailed');
    } finally {
      reminderRequest.current = false;
      if (mounted.current) setReminderBusy(false);
    }
  };

  useEffect(() => {
    const abort = new AbortController();
    setAchievementsFailed(false);
    fetchAchievements({ signal: abort.signal }).then(setAchievements).catch((error: unknown) => {
      if (abort.signal.aborted) return;
      // 프로필이 아직 연결되지 않았으면 조용히 비워 둔다.
      setAchievementsFailed(!(error instanceof InboxRequestError && error.kind === 'no-identity'));
    });
    return () => abort.abort();
  }, [reloadAchievements]);

  const themeOptions: Array<{ value: ThemePreference; label: string }> = [
    { value: 'system', label: copy.appearanceSystem },
    { value: 'light', label: copy.appearanceLight },
    { value: 'dark', label: copy.appearanceDark },
  ];
  const openCommunity = () => {
    void openURL(DISCORD_URL).catch(() => { window.open(DISCORD_URL, '_blank', 'noopener'); });
  };

  const titles = { nickname: copy.nickname, language: copy.language, appearance: copy.appearance, visibility: inviteCopy.visibility, notifications: profileText.notifications, achievements: profileText.achievements };
  const notifyValue = reminderLoading ? profileText.loading : reminders ? profileText.on : profileText.off;
  const visibilityValue = showOnlinePending ? inviteCopy.saving : showOnline ? inviteCopy.shown : inviteCopy.hidden;
  return <div className="ait-screen ait-profile">
    <ScreenNav title={profileText.title} onBack={onBack} backLabel={copy.back} />
    <div className="ait-profile-page">
      <button type="button" className="ait-rank-card opus-record" onClick={() => setSheet('achievements')} aria-label={`${copy.myRecord}, ${profileText.achievements}`}>
        <span>{copy.myRecord}</span><strong>{profile ? scoreLabel(profile.rating, settings.locale) : '—'}</strong>
        <div className="opus-meta-group">{profile ? fill(copy.recordLine, { wins: profile.wins, losses: profile.losses, rate: profile.winRate }).split('\n').map((part, index) => <span key={index}>{part}</span>) : <span>{copy.recordEmpty}</span>}
          {rank !== null && <span>{fill(copy.rankLine, { rank })}</span>}</div>
      </button>
      <div className="opus-settings" data-waiting-protected>
        <button type="button" className="ait-row" onClick={() => setSheet('nickname')}><strong>{copy.nickname}</strong><span>{profileName}</span><AppIcon name="forward" /></button>
        <button type="button" className="ait-row" onClick={() => setSheet('language')}><strong>{copy.language}</strong><span>{LOCALE_OPTIONS.find(option => option.value === settings.locale)?.label}</span><AppIcon name="forward" /></button>
        <button type="button" className="ait-row" onClick={() => setSheet('appearance')}><strong>{copy.appearance}</strong><span>{themeOptions.find(option => option.value === settings.theme)?.label}</span><AppIcon name="forward" /></button>
        <button type="button" className="ait-row" onClick={() => setSheet('visibility')}><strong>{inviteCopy.visibility}</strong><span>{visibilityValue}</span><AppIcon name="forward" /></button>
        <button type="button" className="ait-row" onClick={() => setSheet('notifications')}><strong>{profileText.notifications}</strong><span>{notifyValue}</span><AppIcon name="forward" /></button>
        <button type="button" className="ait-row" onClick={openCommunity}><strong>{copy.community}</strong><span aria-hidden="true">↗</span></button>
        <button type="button" className="ait-row" onClick={() => setFeedbackOpen(true)}><strong>{copy.inquiry}</strong><AppIcon name="forward" /></button>
      </div>
    </div>
    <SheetDialog open={sheet !== null} title={sheet ? titles[sheet] : ''} onClose={() => setSheet(null)} dismissible={!reminderBusy}
      className={sheet === 'visibility' ? 'ait-compact-sheet ait-visibility-sheet' : undefined}>
      {sheet === 'nickname' && <><label className="ait-field"><span>{copy.nickname}</span><input type="text" value={profileName} placeholder={copy.nicknamePlaceholder} autoCapitalize="none" onChange={event => onNameChange(event.target.value)} /></label>
        <button type="button" className="ait-primary" onClick={() => { onSave(); setSheet(null); }}>{copy.saveNickname}</button></>}
      {sheet === 'language' && <Choices label={copy.language} options={LOCALE_OPTIONS} value={settings.locale} onSelect={value => settingsStore.setLocale(value)} />}
      {sheet === 'appearance' && <Choices label={copy.appearance} options={themeOptions} value={settings.theme} onSelect={value => settingsStore.setTheme(value)} />}
      {sheet === 'visibility' && <>
        {showOnlineError && <p className="ait-invitation-error" role="alert">{inviteCopy.error.SAVE_FAILED}</p>}
        {showOnlinePending && <p role="status" aria-live="polite">{inviteCopy.saving}</p>}
        <Choices
          label={inviteCopy.visibility}
          options={[{ value: 'shown', label: inviteCopy.shown }, { value: 'hidden', label: inviteCopy.hidden }]}
          value={showOnline ? 'shown' : 'hidden'}
          disabled={showOnlinePending}
          marker="radio"
          className="ait-visibility-choices"
          onSelect={value => onShowOnline(value === 'shown')}
        />
        <p className="ait-visibility-hint">{inviteCopy.visibilityHint}</p>
      </>}
      {sheet === 'notifications' && <>
        {reminderStatus && <div className="ait-inbox-error" role="alert"><p>{profileText[reminderStatus]}</p>{reminderStatus === 'loadFailed' && <button type="button" className="ait-text-action" onClick={() => setReloadReminders(value => value + 1)}>{profileText.retry}</button>}</div>}
        <p role="status">{reminderBusy ? profileText.saving : notifyValue}</p>
        {reminderStatus !== 'unavailable' && <button type="button" className={reminders ? 'ait-text-action' : 'ait-primary'} disabled={reminderLoading || reminderBusy || reminders === null} aria-busy={reminderBusy} onClick={() => { void toggleReminder(); }}>{reminders ? profileText.disable : profileText.enable}</button>}
      </>}
      {sheet === 'achievements' && <>{achievementsFailed ? <div className="ait-inbox-error" role="alert"><span>{profileText.achievementsError}</span><button type="button" className="ait-text-action" onClick={() => setReloadAchievements(value => value + 1)}>{copy.retry}</button></div> : <ul className="ait-achievements">{achievements.map(achievement => <li key={achievement.id}><strong>{achievement.title}</strong><time dateTime={achievement.earnedAt}>{new Date(achievement.earnedAt).toLocaleDateString(LOCALE_TAG[settings.locale], { timeZone: 'Asia/Seoul' })}</time></li>)}</ul>}</>}
    </SheetDialog>
    {feedbackOpen && <FeedbackDialog onClose={() => setFeedbackOpen(false)} />}
  </div>;
}
