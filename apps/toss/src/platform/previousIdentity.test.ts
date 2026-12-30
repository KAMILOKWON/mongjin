import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Migration } from '@apps-in-toss/web-framework';

vi.mock('@apps-in-toss/web-framework', () => ({ Migration: { getOriginStorage: vi.fn() } }));

const KEY = 'mongjin.online.identity.v1';
const MARKER = 'mongjin.ait.previous-identity-checked.v1';
let store: Map<string, string>;

function origin(previous: Record<string, string>, errors: unknown[] = []) {
  vi.mocked(Migration.getOriginStorage).mockResolvedValueOnce({
    previous: { localStorage: previous, errors },
    current: { localStorage: {}, errors: [] },
  } as never);
}

async function freshModule() {
  vi.resetModules();
  return import('./previousIdentity');
}

beforeEach(() => {
  vi.mocked(Migration.getOriginStorage).mockReset();
  store = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  });
});

describe('이전 저장소 옛 신분', () => {
  it('현재와 다른 옛 신분이 있으면 서버에 보낼 수 있게 들고 있는다', async () => {
    store.set(KEY, JSON.stringify({ playerId: 'new-empty', token: 'new-token' }));
    origin({ [KEY]: JSON.stringify({ playerId: 'old-player', token: 'old-token', source: 'toss' }) });
    const m = await freshModule();
    await m.loadPreviousIdentity();
    expect(m.getPreviousIdentity()).toEqual({ playerId: 'old-player', token: 'old-token' });
    expect(store.get(MARKER)).toBeUndefined();
  });

  it('현재 신분과 같거나 옛 신분이 없으면 보내지 않고 확인 완료로 남긴다', async () => {
    store.set(KEY, JSON.stringify({ playerId: 'same', token: 't' }));
    origin({ [KEY]: JSON.stringify({ playerId: 'same', token: 't' }) });
    let m = await freshModule();
    await m.loadPreviousIdentity();
    expect(m.getPreviousIdentity()).toBeUndefined();
    expect(store.get(MARKER)).toBe('done');

    store.delete(MARKER);
    origin({});
    m = await freshModule();
    await m.loadPreviousIdentity();
    expect(m.getPreviousIdentity()).toBeUndefined();
    expect(store.get(MARKER)).toBe('done');
  });

  it('깨진 값은 증명 자료로 쓰지 않는다', async () => {
    origin({ [KEY]: '{"playerId":"x"' });
    const m = await freshModule();
    await m.loadPreviousIdentity();
    expect(m.getPreviousIdentity()).toBeUndefined();
  });

  it('이전 저장소를 읽다 실패하면 다음 실행에서 다시 확인한다', async () => {
    origin({ [KEY]: JSON.stringify({ playerId: 'old', token: 'tok' }) }, [new Error('read failed')]);
    let m = await freshModule();
    await m.loadPreviousIdentity();
    expect(m.getPreviousIdentity()).toBeUndefined();
    expect(store.get(MARKER)).toBeUndefined();

    vi.mocked(Migration.getOriginStorage).mockRejectedValueOnce(new Error('unsupported'));
    m = await freshModule();
    await expect(m.loadPreviousIdentity()).resolves.toBeUndefined();
    expect(store.get(MARKER)).toBeUndefined();
  });

  it('서버가 확인한 뒤에는 다시 읽지도 보내지도 않는다', async () => {
    origin({ [KEY]: JSON.stringify({ playerId: 'old', token: 'tok' }) });
    let m = await freshModule();
    await m.loadPreviousIdentity();
    m.markPreviousIdentityChecked();
    expect(m.getPreviousIdentity()).toBeUndefined();
    expect(store.get(MARKER)).toBe('done');

    m = await freshModule();
    await m.loadPreviousIdentity();
    expect(Migration.getOriginStorage).toHaveBeenCalledTimes(1);
    expect(m.getPreviousIdentity()).toBeUndefined();
  });
});
