import { useEffect, useState } from 'react';
import type { InboxMessage } from '../../../src/net/inboxProtocol';
import type { InboxFailure } from '../src/net/inbox';
import { AppIcon, ScreenNav } from './Brand';
import { SheetDialog } from './SheetDialog';
import './inbox-unified.css';
import { fill, useCopy, type AppCopy } from './copy';
import { LOCALE_TAG, useSettings } from './settings';
import type { InboxState } from './useInbox';

function failureText(kind: InboxFailure | null, copy: AppCopy): string {
  if (kind === 'no-identity' || kind === 'auth') return copy.inboxNoIdentity;
  if (kind === 'invalid-response') return copy.inboxInvalid;
  if (kind === 'server') return copy.inboxServer;
  return copy.inboxNetwork;
}

function kindLabel(kind: InboxMessage['kind'], copy: AppCopy): string {
  return kind === 'tournament' ? copy.kindTournament : kind === 'achievement' ? copy.kindAchievement : copy.kindNotice;
}

export function InboxScreen({ state, onRefresh, onMarkRead, onBack, onOpenTournament }: {
  state: InboxState;
  onRefresh: () => unknown;
  onMarkRead: (id: string) => Promise<boolean>;
  onBack: () => void;
  onOpenTournament: (tournamentId: string) => void;
}) {
  const copy = useCopy();
  const { locale } = useSettings();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [markError, setMarkError] = useState(false);
  const selected = state.messages.find((message) => message.id === selectedId) ?? null;
  const format = (iso: string) => {
    const time = Date.parse(iso);
    return Number.isNaN(time) ? '' : new Date(time).toLocaleString(LOCALE_TAG[locale], {
      timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
    });
  };

  useEffect(() => { void onRefresh(); }, [onRefresh]);

  const open = (message: InboxMessage) => {
    setSelectedId(message.id);
    setMarkError(false);
    if (!message.readAt) void onMarkRead(message.id).then((saved) => { if (!saved) setMarkError(true); });
  };


  return <div className="ait-screen ait-inbox">
    <ScreenNav title={copy.inboxTitle} onBack={onBack} backLabel={copy.back} />
    <div className="ait-inbox-list">
      {state.status === 'loading' && !state.messages.length && <p className="ait-inbox-state" role="status">{copy.inboxLoading}</p>}
      {state.status === 'error' && <div className="ait-inbox-state" role="alert">
        <p>{failureText(state.error, copy)}</p>
        <button type="button" className="ait-inbox-action" onClick={() => { void onRefresh(); }}>{copy.retry}</button>
      </div>}
      {state.status === 'ready' && !state.messages.length && <p className="ait-inbox-state">{copy.inboxEmpty}</p>}
      {state.messages.length > 0 && <>
        {state.unread > 0 && <p className="ait-inbox-count" role="status">{fill(copy.inboxUnread, { count: state.unread })}</p>}
        <ul>
          {state.messages.map((message) => <li key={message.id}>
            <button type="button" className={message.readAt ? '' : 'is-unread'}
              aria-label={`${!message.readAt ? fill(copy.inboxUnread, { count: 1 }) + ', ' : ''}${kindLabel(message.kind, copy)}, ${message.title}, ${format(message.createdAt)}`}
              onClick={() => open(message)}>
              <span className="ait-inbox-read-mark" aria-hidden="true" />
              <span className="ait-inbox-item-content">
                <span className="ait-inbox-item-head">
                  <span className="ait-inbox-kind">{kindLabel(message.kind, copy)}</span>
                  <time dateTime={message.createdAt}>{format(message.createdAt)}</time>
                </span>
                <strong>{message.title}</strong>
              </span>
              <AppIcon name="forward" size={20} />
            </button>
          </li>)}
        </ul>
      </>}
    </div>
    <SheetDialog open={selected !== null} title={selected?.title ?? ''} onClose={() => setSelectedId(null)} className="ait-compact-sheet ait-inbox-sheet">
      {selected && <article className="ait-inbox-detail"><div className="opus-meta-group"><span className="ait-inbox-kind">{kindLabel(selected.kind, copy)}</span><time dateTime={selected.createdAt}>{format(selected.createdAt)}</time></div>
        <p className="ait-inbox-body">{selected.body}</p>
        {markError && <p className="ait-inbox-error" role="alert">{copy.inboxMarkFailed}</p>}
        {selected.tournamentId && <button type="button" className="ait-primary" onClick={() => onOpenTournament(selected.tournamentId!)}>{copy.inboxOpenTournament}</button>}
      </article>}
    </SheetDialog>
  </div>;
}
