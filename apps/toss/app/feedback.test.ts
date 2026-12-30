import { describe, expect, it, vi } from 'vitest';

vi.mock('@apps-in-toss/web-framework', () => ({ getPlatformOS: () => 'ios', getTossAppVersion: () => '5.300.0' }));

const { buildPayload, createRequestIdManager, feedbackContext, FeedbackRequestError, limitFeedbackMessage, submitFeedback, validateFeedbackDraft } = await import('./feedback');

const context = { appVersion: '1.0.0', platform: 'toss', osVersion: 'ios', language: 'ko' };
const uuid = '123e4567-e89b-42d3-a456-426614174000';
const reply = (status: number, body: unknown) => vi.fn().mockResolvedValue({ status, json: async () => body });

describe('문의 계약', () => {
  it('내용과 이메일을 모바일 앱과 같은 규칙으로 검증한다', () => {
    expect(validateFeedbackDraft({ message: '  ', replyEmail: '' })).toBe('message-short');
    expect(validateFeedbackDraft({ message: 'a'.repeat(3001), replyEmail: '' })).toBe('message-long');
    expect(validateFeedbackDraft({ message: '안녕', replyEmail: 'no-at' })).toBe('email-invalid');
    expect(validateFeedbackDraft({ message: '안녕', replyEmail: 'name@example.com' })).toBeNull();
    expect(Array.from(limitFeedbackMessage('가'.repeat(3100)))).toHaveLength(3000);
  });

  it('서버가 요구하는 필드로 본문을 만든다', () => {
    const payload = buildPayload({ requestId: uuid, message: ' 문의 ', replyEmail: ' a@b.co ', context });
    expect(payload).toEqual({ requestId: uuid, message: '문의', replyEmail: 'a@b.co', context });
    expect('replyEmail' in buildPayload({ requestId: uuid, message: '문의', replyEmail: '', context })).toBe(false);
    expect(() => buildPayload({ requestId: uuid, message: '', replyEmail: '', context })).toThrow();
  });

  it('같은 초안은 같은 요청 ID를 다시 쓰고 초안이 바뀌면 새로 만든다', () => {
    let count = 0;
    const ids = createRequestIdManager(() => 'id-' + String(++count));
    const draft = { message: 'a', replyEmail: '', context };
    expect(ids.forDraft(draft)).toBe('id-1');
    expect(ids.forDraft(draft)).toBe('id-1');
    expect(ids.forDraft({ ...draft, message: 'b' })).toBe('id-2');
    ids.reset();
    expect(ids.forDraft({ ...draft, message: 'b' })).toBe('id-3');
  });

  it('토스 실행 환경 정보를 서버 제한 안에서 담는다', () => {
    const value = feedbackContext('ja', 'player-1');
    expect(value).toMatchObject({ platform: 'toss', language: 'ja', playerId: 'player-1', screen: 'profile' });
    expect(value.osVersion).toContain('ios');
    expect(feedbackContext('ko', null).playerId).toBeUndefined();
  });

  it('접수 번호를 받은 경우에만 성공으로 본다', async () => {
    const payload = buildPayload({ requestId: uuid, message: '문의', replyEmail: '', context });
    await expect(submitFeedback(payload, { fetcher: reply(201, { receiptId: ' r-1 ' }), baseUrl: 'http://x' })).resolves.toEqual({ receiptId: 'r-1' });
    await expect(submitFeedback(payload, { fetcher: reply(200, {}) })).rejects.toMatchObject({ kind: 'invalid-response' });
    await expect(submitFeedback(payload, { fetcher: reply(429, {}) })).rejects.toMatchObject({ kind: 'http', status: 429 });
    await expect(submitFeedback(payload, { fetcher: vi.fn().mockRejectedValue(new Error('offline')) })).rejects.toBeInstanceOf(FeedbackRequestError);
  });
});
