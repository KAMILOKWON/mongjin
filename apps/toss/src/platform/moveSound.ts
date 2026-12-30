import stonePlaceUrl from '../../assets/audio/stone-place.wav';

/** A quiet, preloaded one-shot. Audio never delays or interrupts a move. */
export class MoveSound {
  private context: AudioContext | null = null;
  private buffer: AudioBuffer | null = null;
  private gain: GainNode | null = null;
  private source: AudioBufferSourceNode | null = null;
  private loading: AbortController | null = null;

  prepare(): void {
    if (this.context || typeof window === 'undefined' || typeof document === 'undefined') return;
    const AudioContextClass = window.AudioContext
      ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    try {
      const context = new AudioContextClass({ latencyHint: 'interactive' });
      this.context = context;
      this.gain = context.createGain();
      // The asset is already attenuated by 6 dB; keep the playback peak near -18 dBFS.
      this.gain.gain.value = 0.35;
      this.gain.connect(context.destination);
      document.addEventListener('pointerdown', this.unlock, true);
      document.addEventListener('keydown', this.unlock, true);
      document.addEventListener('visibilitychange', this.onVisibilityChange);
      const loading = new AbortController();
      this.loading = loading;
      void fetch(stonePlaceUrl, { signal: loading.signal })
        .then((response) => {
          if (!response.ok) throw new Error('Sound unavailable');
          return response.arrayBuffer();
        })
        .then((bytes) => context.decodeAudioData(bytes))
        .then((buffer) => { if (this.context === context) this.buffer = buffer; })
        .catch(() => { /* Missing/blocked audio must not affect the game. */ });
    } catch {
      this.dispose();
    }
  }

  private unlock = (): void => {
    const context = this.context;
    if (context && context.state !== 'running' && context.state !== 'closed') {
      void context.resume().catch(() => { /* Retry on the next real user gesture. */ });
    }
  };

  private stop(): void {
    if (!this.source) return;
    try { this.source.stop(); } catch { /* It may have already ended. */ }
    this.source.disconnect();
    this.source = null;
  }

  private onVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') this.stop();
  };

  play(): void {
    const context = this.context;
    if (!context || context.state !== 'running' || !this.buffer || !this.gain
      || document.visibilityState === 'hidden') return;
    // Do not queue a late click while loading, resuming or returning from the background.
    try {
      this.stop();
      const source = context.createBufferSource();
      source.buffer = this.buffer;
      source.connect(this.gain);
      source.onended = () => {
        source.disconnect();
        if (this.source === source) this.source = null;
      };
      this.source = source;
      source.start();
    } catch {
      // The move remains committed even if the platform refuses playback.
    }
  }

  dispose(): void {
    if (typeof document !== 'undefined') {
      document.removeEventListener('pointerdown', this.unlock, true);
      document.removeEventListener('keydown', this.unlock, true);
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
    this.loading?.abort();
    this.loading = null;
    this.stop();
    const context = this.context;
    this.context = null;
    this.buffer = null;
    this.gain = null;
    if (context && context.state !== 'closed') void context.close().catch(() => {});
  }
}
