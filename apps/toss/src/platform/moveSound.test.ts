import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MoveSound } from './moveSound';

class FakeContext {
  state: AudioContextState = 'suspended';
  destination = {};
  gain = { gain: { value: 1 }, connect: vi.fn() };
  sources: Array<{ buffer: unknown; connect: ReturnType<typeof vi.fn>; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn>; onended: (() => void) | null }> = [];
  createGain = vi.fn(() => this.gain);
  decodeAudioData = vi.fn(async () => ({ duration: 0.32 }));
  resume = vi.fn(async () => { this.state = 'running'; });
  close = vi.fn(async () => { this.state = 'closed'; });
  createBufferSource = vi.fn(() => {
    const source = { buffer: null as unknown, connect: vi.fn(), start: vi.fn(), stop: vi.fn(), disconnect: vi.fn(), onended: null as (() => void) | null };
    this.sources.push(source);
    return source;
  });
}

describe('짧고 조용한 착수음 재생', () => {
  let sound: MoveSound;
  let context: FakeContext;
  let doc: EventTarget & { visibilityState: string };
  beforeEach(() => {
    context = new FakeContext();
    doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    vi.stubGlobal('document', doc);
    vi.stubGlobal('window', { AudioContext: class { constructor() { return context; } } });
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })));
    sound = new MoveSound();
  });
  afterEach(() => { sound.dispose(); vi.unstubAllGlobals(); });
  async function ready() {
    sound.prepare();
    await vi.waitFor(() => expect(context.decodeAudioData).toHaveBeenCalledOnce());
    await Promise.resolve();
    doc.dispatchEvent(new Event('pointerdown'));
    await Promise.resolve();
  }

  it('제스처 전에는 무음이며 해제 후에는 낮은 gain으로 한 번 재생한다', async () => {
    sound.prepare();
    await vi.waitFor(() => expect(context.decodeAudioData).toHaveBeenCalledOnce());
    sound.play();
    expect(context.createBufferSource).not.toHaveBeenCalled();
    doc.dispatchEvent(new Event('keydown'));
    await Promise.resolve();
    sound.play();
    expect(context.gain.gain.value).toBe(0.35);
    expect(context.sources).toHaveLength(1);
    expect(context.sources[0]!.start).toHaveBeenCalledOnce();
  });

  it('준비되지 않은 소리를 나중에 몰아서 재생하지 않는다', async () => {
    let finish!: (value: { ok: boolean; arrayBuffer: () => Promise<ArrayBuffer> }) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise(resolve => { finish = resolve; })));
    sound.prepare();
    doc.dispatchEvent(new Event('pointerdown'));
    sound.play();
    finish({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
    await vi.waitFor(() => expect(context.decodeAudioData).toHaveBeenCalledOnce());
    expect(context.createBufferSource).not.toHaveBeenCalled();
    sound.play();
    expect(context.sources).toHaveLength(1);
  });

  it('연속 재생은 겹쳐 쌓이지 않고 이전 소리를 멈춘다', async () => {
    await ready();
    sound.play();
    sound.play();
    expect(context.sources[0]!.stop).toHaveBeenCalledOnce();
    expect(context.sources[1]!.start).toHaveBeenCalledOnce();
  });

  it('백그라운드에서는 멈추고 숨겨진 동안의 착수음을 버린다', async () => {
    await ready();
    sound.play();
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    sound.play();
    expect(context.sources).toHaveLength(1);
    expect(context.sources[0]!.stop).toHaveBeenCalledOnce();
    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(context.sources).toHaveLength(1);
  });

  it('로드 실패·API 미지원은 예외를 게임에 전달하지 않는다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    sound.prepare();
    await Promise.resolve();
    await Promise.resolve();
    expect(() => sound.play()).not.toThrow();
    sound.dispose();
    vi.stubGlobal('window', {});
    expect(() => sound.prepare()).not.toThrow();
    expect(() => sound.play()).not.toThrow();
  });

  it('해제하면 디코딩 결과와 입력 이벤트를 더 이상 사용하지 않는다', async () => {
    await ready();
    sound.dispose();
    context.resume.mockClear();
    doc.dispatchEvent(new Event('pointerdown'));
    sound.play();
    expect(context.close).toHaveBeenCalledOnce();
    expect(context.resume).not.toHaveBeenCalled();
    expect(context.createBufferSource).not.toHaveBeenCalled();
  });
});
