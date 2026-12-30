import { updateProfileReminders, type ProfileReminderResult } from './profileReminders';

/**
 * 참가 신청 직후의 알림 질문 단계.
 * 사용자가 참가 신청을 직접 눌렀을 때만 'awaiting'이 되고, 링크 진입·재접속·이미 신청한 상태는 질문을 만들지 않는다.
 */
export type ConsentPrompt = 'none' | 'awaiting' | 'open';

export function consentAfterUpdate(stage: ConsentPrompt, state: {
  registered: boolean; pending: boolean; error: boolean; canOffer: boolean; remindersOn: boolean;
}): ConsentPrompt {
  if (stage !== 'awaiting') return stage;
  if (state.error) return 'none';
  // 서버가 신청을 확인한 스냅샷을 받기 전에는 묻지 않는다. 신청과 무관한 스냅샷은 계속 기다린다.
  if (state.pending || !state.registered) return 'awaiting';
  return state.canOffer && !state.remindersOn ? 'open' : 'none';
}

export type ReminderChoice = 'on' | 'off' | 'declined' | 'failed';

/** 알림 받기를 고른 경우에만 토스 동의 창과 서버 저장을 거친다. 실패해도 참가 신청은 그대로다. */
export async function acceptTournamentReminders(
  update: () => Promise<ProfileReminderResult> = () => updateProfileReminders(true),
): Promise<ReminderChoice> {
  try {
    const result = await update();
    if (result.kind === 'saved') return result.enabled ? 'on' : 'off';
    return result.kind === 'denied' ? 'declined' : 'failed';
  } catch {
    return 'failed';
  }
}
