import type { SoundChannelId } from '../types/cadence';

interface ChannelNodes {
  gain: GainNode;
  cleanup: () => void;
}

/**
 * Framework-agnostic, SSR-safe Web Audio API procedural soundscape engine.
 * All browser AudioContext access is strictly deferred to client-side method calls.
 */
export class AmbientSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private channels = new Map<SoundChannelId, ChannelNodes>();
  private isMasterMuted = false;

  public isSupported(): boolean {
    if (typeof window === 'undefined') return false;
    const win = window as unknown as {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    return Boolean(win.AudioContext || win.webkitAudioContext);
  }

  private ensureContext(): AudioContext | null {
    if (!this.isSupported()) return null;

    if (!this.ctx) {
      const win = window as unknown as {
        AudioContext?: typeof AudioContext;
        webkitAudioContext?: typeof AudioContext;
      };
      const AudioCtx = win.AudioContext || win.webkitAudioContext;
      if (!AudioCtx) return null;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.isMasterMuted ? 0 : 0.85;
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    return this.ctx;
  }

  private createNoiseBuffer(
    ctx: AudioContext,
    seconds: number,
    type: 'white' | 'pink' | 'brown'
  ): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = sampleRate * seconds;
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);

    if (type === 'white') {
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    } else if (type === 'pink') {
      let b0 = 0,
        b1 = 0,
        b2 = 0,
        b3 = 0,
        b4 = 0,
        b5 = 0,
        b6 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.969 * b2 + white * 0.153852;
        b3 = 0.8665 * b3 + white * 0.3104856;
        b4 = 0.55 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.016898;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
        b6 = white * 0.115926;
      }
    } else {
      let lastOut = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.02 * white) / 1.02;
        data[i] = lastOut * 3.5;
      }
    }

    return buffer;
  }

  private buildChannel(id: SoundChannelId, volume: number): ChannelNodes | null {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return null;

    const channelGain = ctx.createGain();
    channelGain.gain.setTargetAtTime(volume, ctx.currentTime, 0.08);
    channelGain.connect(this.masterGain);

    if (id === 'rain') {
      const source = ctx.createBufferSource();
      source.buffer = this.createNoiseBuffer(ctx, 4, 'pink');
      source.loop = true;

      const bandpass = ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.value = 1150;
      bandpass.Q.value = 0.55;

      const highshelf = ctx.createBiquadFilter();
      highshelf.type = 'highshelf';
      highshelf.frequency.value = 3200;
      highshelf.gain.value = -4;

      source.connect(bandpass);
      bandpass.connect(highshelf);
      highshelf.connect(channelGain);
      source.start();

      return {
        gain: channelGain,
        cleanup: () => {
          source.stop();
          source.disconnect();
          bandpass.disconnect();
          highshelf.disconnect();
          channelGain.disconnect();
        },
      };
    }

    if (id === 'wind') {
      const source = ctx.createBufferSource();
      source.buffer = this.createNoiseBuffer(ctx, 5, 'pink');
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 420;
      filter.Q.value = 1.8;

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.14;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 190;

      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      source.connect(filter);
      filter.connect(channelGain);
      source.start();
      lfo.start();

      return {
        gain: channelGain,
        cleanup: () => {
          source.stop();
          lfo.stop();
          source.disconnect();
          lfo.disconnect();
          lfoGain.disconnect();
          filter.disconnect();
          channelGain.disconnect();
        },
      };
    }

    if (id === 'brown') {
      const source = ctx.createBufferSource();
      source.buffer = this.createNoiseBuffer(ctx, 4, 'brown');
      source.loop = true;

      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 320;

      source.connect(lowpass);
      lowpass.connect(channelGain);
      source.start();

      return {
        gain: channelGain,
        cleanup: () => {
          source.stop();
          source.disconnect();
          lowpass.disconnect();
          channelGain.disconnect();
        },
      };
    }

    // crackle: warm low rumble + subtle stochastic crackle impulses
    const rumbleSource = ctx.createBufferSource();
    rumbleSource.buffer = this.createNoiseBuffer(ctx, 4, 'brown');
    rumbleSource.loop = true;

    const rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = 'lowpass';
    rumbleFilter.frequency.value = 180;

    const rumbleGain = ctx.createGain();
    rumbleGain.gain.value = 0.55;

    const crackleBuffer = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const crackleData = crackleBuffer.getChannelData(0);
    for (let i = 0; i < crackleData.length; i++) {
      crackleData[i] = Math.random() > 0.9985 ? (Math.random() * 2 - 1) * 0.7 : 0;
    }

    const crackleSource = ctx.createBufferSource();
    crackleSource.buffer = crackleBuffer;
    crackleSource.loop = true;

    const crackleFilter = ctx.createBiquadFilter();
    crackleFilter.type = 'bandpass';
    crackleFilter.frequency.value = 2400;
    crackleFilter.Q.value = 1.2;

    rumbleSource.connect(rumbleFilter);
    rumbleFilter.connect(rumbleGain);
    rumbleGain.connect(channelGain);

    crackleSource.connect(crackleFilter);
    crackleFilter.connect(channelGain);

    rumbleSource.start();
    crackleSource.start();

    return {
      gain: channelGain,
      cleanup: () => {
        rumbleSource.stop();
        crackleSource.stop();
        rumbleSource.disconnect();
        crackleSource.disconnect();
        rumbleFilter.disconnect();
        crackleFilter.disconnect();
        rumbleGain.disconnect();
        channelGain.disconnect();
      },
    };
  }

  public setChannel(id: SoundChannelId, enabled: boolean, volume: number): void {
    if (!this.isSupported()) return;

    const existing = this.channels.get(id);
    if (!enabled) {
      if (existing) {
        existing.cleanup();
        this.channels.delete(id);
      }
      return;
    }

    if (!existing) {
      const nodes = this.buildChannel(id, volume);
      if (nodes) {
        this.channels.set(id, nodes);
      }
    } else if (this.ctx) {
      existing.gain.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.06);
    }
  }

  public setMasterMuted(muted: boolean): void {
    this.isMasterMuted = muted;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.85, this.ctx.currentTime, 0.06);
    }
  }

  public stopAll(): void {
    this.channels.forEach((node) => node.cleanup());
    this.channels.clear();
  }

  public dispose(): void {
    this.stopAll();
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close();
    }
    this.ctx = null;
    this.masterGain = null;
  }

  public wakeAudioContext(): void {
    this.ensureContext();
  }

  public playCompletionChime(): void {
    try {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      const frequencies = [523.25, 659.25, 783.99]; // C5 - E5 - G5

      frequencies.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.11);

        gain.gain.setValueAtTime(0.0001, now + idx * 0.11);
        gain.gain.exponentialRampToValueAtTime(0.12, now + idx * 0.11 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.11 + 0.9);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(now + idx * 0.11);
        osc.stop(now + idx * 0.11 + 0.95);
      });
    } catch {
      // Ignore audio restriction errors when browser blocks unprompted playback
    }
  }
}

export function createAmbientSoundEngine(): AmbientSoundEngine {
  return new AmbientSoundEngine();
}
