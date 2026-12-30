import { Notification } from '@apps-in-toss/web-framework';

/**
 * 대회 진행 알림. 콘솔에서 승인된 스마트발송 템플릿 코드가 설정된 빌드에서만 동의 창을 연다.
 * 코드가 없거나 토스 앱이 지원하지 않으면 알림 항목을 보여주지 않는다.
 */
export type ReminderAgreement = 'agreed' | 'rejected' | 'unavailable' | 'error';

interface NotificationApi {
  requestAgreement: {
    (params: {
      options: { templateCode: string };
      onEvent: (result: { type: 'newAgreement' | 'alreadyAgreed' | 'agreementRejected' }) => void;
      onError: (error: unknown) => void | Promise<void>;
    }): () => void;
    isSupported: () => boolean;
  };
}

export function reminderTemplateCode(): string | null {
  const code = import.meta.env.VITE_TOSS_NOTIFICATION_TEMPLATE_CODE;
  return typeof code === 'string' && code.trim() ? code.trim() : null;
}

export function canOfferTournamentReminders(
  code: string | null = reminderTemplateCode(),
  api: NotificationApi = Notification as unknown as NotificationApi,
): boolean {
  if (!code) return false;
  try {
    return api.requestAgreement.isSupported();
  } catch {
    return false;
  }
}

export function requestTournamentReminderAgreement(
  code: string | null = reminderTemplateCode(),
  api: NotificationApi = Notification as unknown as NotificationApi,
): Promise<ReminderAgreement> {
  if (!code || !canOfferTournamentReminders(code, api)) return Promise.resolve('unavailable');
  return new Promise<ReminderAgreement>((resolve) => {
    let cleanup: (() => void) | null = null;
    let settled = false;
    const finish = (value: ReminderAgreement) => {
      if (settled) return;
      settled = true;
      try {
        cleanup?.();
      } catch {
        // 이미 해제된 콜백은 무시한다.
      }
      resolve(value);
    };
    try {
      cleanup = api.requestAgreement({
        options: { templateCode: code },
        onEvent: (result) => finish(result.type === 'agreementRejected' ? 'rejected' : 'agreed'),
        onError: () => finish('error'),
      });
      if (settled) cleanup?.();
    } catch {
      finish('error');
    }
  });
}
