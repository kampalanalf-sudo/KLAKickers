/**
 * Procedural Web Audio ambience + UI cues (no assets).
 * Autoplay-safe: started from the user gesture on the Begin Scan button.
 */

export class Ambience {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private humStarted = false;
  private muted = false;
  private lastPingAt = 0;

  get isMuted(): boolean { return this.muted; }

  async start(): Promise<void> {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || (window as any).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.9;
        this.master.connect(this.ctx.destination);
      }
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      this.startHum();
    } catch { /* audio unavailable — continue silently */ }
  }

  private startHum(): void {
    if (!this.ctx || !this.master || this.humStarted) return;
    const t = this.ctx.currentTime;

    const master = this.master;
    master.gain.value = this.muted ? 0 : 0.9;

    // Warm drone: two detuned sines through a lowpass + slow LFO.
    const lowpass = this.ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 240;
    lowpass.Q.value = 0.7;
    lowpass.connect(master);

    for (const [freq, gain] of [[54.8, 0.06], [110.3, 0.028], [55.1, 0.018]] as const) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const g = this.ctx.createGain();
      g.gain.value = gain;
      osc.connect(g);
      g.connect(lowpass);
      osc.start(t);

      const lfo = this.ctx.createOscillator();
      lfo.frequency.value = 0.08 + Math.random() * 0.05;
      const lfoGain = this.ctx.createGain();
      lfoGain.gain.value = gain * 0.45;
      lfo.connect(lfoGain);
      lfoGain.connect(g.gain);
      lfo.start(t);
    }

    // Gentle high shimmer: a very slow sine-fm'd osc, very quiet.
    const shimmer = this.ctx.createOscillator();
    shimmer.type = 'triangle';
    shimmer.frequency.value = 880;
    const shimmerGain = this.ctx.createGain();
    shimmerGain.gain.value = 0.005;
    const shimmerLfo = this.ctx.createOscillator();
    shimmerLfo.frequency.value = 0.03;
    const shimmerLfoGain = this.ctx.createGain();
    shimmerLfoGain.gain.value = 0.004;
    shimmerLfo.connect(shimmerLfoGain);
    shimmerLfoGain.connect(shimmerGain.gain);
    shimmer.connect(shimmerGain);
    shimmerGain.connect(master);
    shimmer.start(t);
    shimmerLfo.start(t);

    this.humStarted = true;
  }

  /** Distinct discovery cue — a bright two-note "found" motif, throttled. */
  discovery(): void {
    if (!this.ctx || !this.master || this.muted) return;
    const now = performance.now();
    if (now - this.lastPingAt < 240) return;
    this.lastPingAt = now;

    const t = this.ctx.currentTime;
    // rising two-note motif + a soft tertiary "sparkle"
    const notes: Array<[number, number, number]> = [[1318.5, 0, 0.16], [1760, 0.09, 0.18], [2637, 0.17, 0.13]];
    for (const [freq, offset, dur] of notes) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t + offset);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + offset);
      g.gain.exponentialRampToValueAtTime(0.075, t + offset + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, t + offset + dur);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t + offset);
      osc.stop(t + offset + dur + 0.02);
    }
  }

  /** Softer discovery ping — throttled to avoid flooding after scan bursts. */
  ping(): void {
    if (!this.ctx || !this.master || this.muted) return;
    const now = performance.now();
    if (now - this.lastPingAt < 260) return;
    this.lastPingAt = now;

    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1320, t);
    osc.frequency.exponentialRampToValueAtTime(1760, t + 0.16);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.06, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);

    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.24);
  }

  /** Capture chime — a bright two-note callback. */
  chime(): void {
    if (!this.ctx || !this.master || this.muted) return;
    const t = this.ctx.currentTime;
    [659.25, 987.77].forEach((f, i) => {
      const osc = this.ctx!.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = f;
      const g = this.ctx!.createGain();
      const start = t + i * 0.11;
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(0.075, start + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.34);
      osc.connect(g); g.connect(this.master!);
      osc.start(start); osc.stop(start + 0.4);
    });
  }

  /** UI click blip. */
  blip(): void {
    if (!this.ctx || !this.master || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, t);
    osc.frequency.exponentialRampToValueAtTime(1100, t + 0.06);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.035, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    osc.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + 0.1);
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.9;
    return this.muted;
  }

  dispose(): void {
    try { this.ctx?.close(); } catch { /* ignore */ }
    this.ctx = null;
    this.master = null;
    this.humStarted = false;
  }
}
