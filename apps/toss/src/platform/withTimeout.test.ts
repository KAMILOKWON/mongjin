import { afterEach, describe, expect, it, vi } from 'vitest';
import { withTimeout } from './withTimeout';

afterEach(() => vi.useRealTimers());

describe('첫 화면 대기 상한', () => {
  it('끝나지 않는 작업은 상한 시간에 넘어간다', async () => {
    vi.useFakeTimers();
    let done = false;
    const waiting = withTimeout(new Promise(() => {}), 1_500).then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(1_499);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await waiting;
    expect(done).toBe(true);
  });

  it('먼저 끝난 작업은 기다리지 않고, 실패해도 첫 화면을 막지 않는다', async () => {
    vi.useFakeTimers();
    await expect(withTimeout(Promise.resolve('ok'), 1_500)).resolves.toBeUndefined();
    await expect(withTimeout(Promise.reject(new Error('fail')), 1_500)).resolves.toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });
});
