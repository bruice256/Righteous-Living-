import type { AmbientPreset } from '../types';

/**
 * Lightweight Web Audio API ambient background soundscape engine.
 * Adds calm prayer ambience (like Pray As You Go's gentle musical beds)
 * with zero external audio asset dependencies.
 */
class AmbientAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeNodes: AudioNode[] = [];
  private activePreset: AmbientPreset = 'none';
  private volume = 0.25;
  private isPlaying = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private clearNodes(): void {
    for (const node of this.activeNodes) {
      try {
        if ('stop' in node && typeof (node as OscillatorNode).stop === 'function') {
          (node as OscillatorNode).stop();
        }
        node.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    this.activeNodes = [];
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.ctx && this.masterGain && this.isPlaying) {
      this.masterGain.gain.setTargetAtTime(this.volume * 0.45, this.ctx.currentTime, 0.15);
    }
  }

  public start(preset: AmbientPreset, volume?: number): void {
    if (typeof volume === 'number') {
      this.volume = Math.max(0, Math.min(1, volume));
    }
    if (preset === 'none') {
      this.stop();
      return;
    }
    if (this.isPlaying && this.activePreset === preset) {
      this.setVolume(this.volume);
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    this.clearNodes();
    this.activePreset = preset;
    this.isPlaying = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.connect(this.masterGain);
    this.activeNodes.push(filter);

    if (preset === 'soft_rain') {
      filter.frequency.value = 780;
      const bufferSize = ctx.sampleRate * 2;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        data[i] = (lastOut + 0.04 * white) / 1.04;
        lastOut = data[i];
        data[i] *= 1.8;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;
      noise.connect(filter);
      noise.start();
      this.activeNodes.push(noise);
    } else if (preset === 'warm_pad') {
      filter.frequency.value = 460;
      const freqs = [130.81, 196.0, 261.63, 329.63]; // C3 G3 C4 E4 peaceful pad
      for (const f of freqs) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = f;
        g.gain.value = 0.09;
        osc.connect(g);
        g.connect(filter);
        osc.start();
        this.activeNodes.push(osc, g);
      }
    } else if (preset === 'dawn_chime') {
      filter.frequency.value = 880;
      const freqs = [174.61, 220.0, 261.63, 392.0]; // Fmaj9 airy stillness
      for (let i = 0; i < freqs.length; i++) {
        const osc = ctx.createOscillator();
        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = freqs[i];
        lfo.frequency.value = 0.08 + i * 0.025;
        lfoGain.gain.value = 0.025;
        g.gain.value = 0.055;
        lfo.connect(lfoGain);
        lfoGain.connect(g.gain);
        osc.connect(g);
        g.connect(filter);
        osc.start();
        lfo.start();
        this.activeNodes.push(osc, lfo, lfoGain, g);
      }
    } else if (preset === 'gentle_drone') {
      filter.frequency.value = 320;
      const freqs = [73.42, 110.0, 146.83]; // Deep D open fifth drone
      for (const f of freqs) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.value = f;
        g.gain.value = 0.055;
        osc.connect(g);
        g.connect(filter);
        osc.start();
        this.activeNodes.push(osc, g);
      }
    }

    this.masterGain.gain.cancelScheduledValues(ctx.currentTime);
    this.masterGain.gain.setTargetAtTime(this.volume * 0.45, ctx.currentTime, 0.8);
  }

  public stop(): void {
    this.isPlaying = false;
    this.activePreset = 'none';
    if (this.ctx && this.masterGain) {
      const target = this.masterGain;
      target.gain.cancelScheduledValues(this.ctx.currentTime);
      target.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
      setTimeout(() => {
        if (!this.isPlaying) {
          this.clearNodes();
        }
      }, 600);
    } else {
      this.clearNodes();
    }
  }

  public playBell(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const partials = [
      { freq: 528, gain: 0.14, decay: 2.8 },
      { freq: 1056, gain: 0.05, decay: 1.8 },
      { freq: 1584, gain: 0.02, decay: 1.2 },
    ];
    for (const p of partials) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(p.freq, now);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(p.gain, now + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, now + p.decay);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + p.decay + 0.1);
    }
  }
}

export const ambientEngine = new AmbientAudioEngine();
