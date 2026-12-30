import { useEffect, useState } from 'react';
import type { GameSnapshot } from '@shared/ui/gameController';
import { invitationCopy } from '../../../src/ui/invitationCopy';
import { scoreLabel } from '../../../src/ui/uxCopy';
import { SheetDialog } from './SheetDialog';
import { useSettings } from './settings';

export function InvitationDialog({ snap, onRespond, onCancel }: {
  snap: GameSnapshot;
  onRespond: (invitationId: string, accept: boolean) => void;
  onCancel: (invitationId: string) => void;
}) {
  const invitation = snap.pendingInvitation;
  const settings = useSettings();
  const copy = invitationCopy[settings.locale];
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!invitation) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [invitation?.id]);

  if (!invitation || !snap.invitationDirection) return null;
  const incoming = snap.invitationDirection === 'incoming';
  const counterpart = incoming ? invitation.from : invitation.to;
  const seconds = Math.max(0, Math.ceil((invitation.expiresAt - now) / 1_000));
  const clock = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  const busy = snap.invitationActionPending;

  const dismiss = () => {
    if (busy) return;
    if (incoming) onRespond(invitation.id, false);
    else onCancel(invitation.id);
  };

  return <SheetDialog open title={incoming ? copy.incoming : copy.outgoing} onClose={dismiss} dismissible={!busy} className="ait-compact-sheet ait-invitation-sheet">
    <section className="ait-invitation-content" aria-label={incoming ? copy.incoming : copy.outgoing}>
      <div className="ait-invitation-identity">
        <strong>{counterpart.name}</strong>
        <span className="ait-invitation-score">{scoreLabel(counterpart.rating, settings.locale)}</span>
      </div>
      <div className="ait-invitation-countdown">
        <span>{copy.remainingTime}</span>
        <time dateTime={`PT${seconds}S`} aria-label={`${copy.remainingTime}: ${clock}`}>{clock}</time>
      </div>
    </section>
    {snap.invitationError && <p className="ait-invitation-error" role="alert">{copy.error[snap.invitationError]}</p>}
    {incoming ? <div className="ait-invitation-actions" aria-busy={busy}>
      <button type="button" className="ait-primary" disabled={busy} aria-busy={busy} onClick={() => onRespond(invitation.id, true)}>{copy.accept}</button>
      <button type="button" className="ait-text-action" disabled={busy} aria-busy={busy} onClick={() => onRespond(invitation.id, false)}>{copy.decline}</button>
    </div> : <button type="button" className="ait-invitation-secondary" disabled={busy} aria-busy={busy} onClick={() => onCancel(invitation.id)}>{copy.cancel}</button>}
  </SheetDialog>;
}
