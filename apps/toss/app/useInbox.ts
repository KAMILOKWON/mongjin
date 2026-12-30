import { useCallback, useEffect, useRef, useState } from 'react';
import type { InboxMessage } from '../../../src/net/inboxProtocol';
import { fetchInbox, InboxRequestError, markInboxRead, type InboxFailure } from '../src/net/inbox';

export interface InboxState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  messages: InboxMessage[];
  unread: number;
  error: InboxFailure | null;
}

const INITIAL: InboxState = { status: 'idle', messages: [], unread: 0, error: null };

function failure(error: unknown): InboxFailure {
  return error instanceof InboxRequestError ? error.kind : 'network';
}

/**
 * 우편함 상태. 화면이 여러 곳에서 같은 목록과 안 읽은 수를 본다.
 * identityKey는 저장된 플레이어 ID이며, 신원이 생기거나 바뀔 때 한 번 새로 불러온다(토큰은 다루지 않는다).
 */
export function useInbox(identityKey: string | null) {
  const [state, setState] = useState<InboxState>(INITIAL);
  const sequence = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++sequence.current;
    setState((previous) => ({ ...previous, status: previous.status === 'ready' ? 'ready' : 'loading', error: null }));
    try {
      const response = await fetchInbox();
      if (mine !== sequence.current) return;
      setState({ status: 'ready', messages: response.messages, unread: response.unreadCount, error: null });
    } catch (error) {
      if (mine !== sequence.current) return;
      setState((previous) => ({ ...previous, status: previous.status === 'ready' ? 'ready' : 'error', error: failure(error) }));
    }
  }, []);

  /** 서버가 돌려준 목록으로 읽음 상태를 확정한다. 실패하면 오류만 알리고 목록은 그대로 둔다. */
  const markRead = useCallback(async (id: string): Promise<boolean> => {
    const mine = ++sequence.current;
    try {
      const response = await markInboxRead(id);
      if (mine !== sequence.current) return true;
      setState({ status: 'ready', messages: response.messages, unread: response.unreadCount, error: null });
      return true;
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    if (identityKey) void refresh();
  }, [refresh, identityKey]);

  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refresh]);

  return { state, refresh, markRead };
}
