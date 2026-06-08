/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

class TemporalAudioEngine {
  private ctx: AudioContext | null = null;
  private masterVolume: GainNode | null = null;
  private droneOscs: { osc: OscillatorNode; gain: GainNode }[] = [];
  private heartbeatInterval: any = null;
  private isUnlockedPreroll = false;
  private mute = false;

  constructor() {
    // Initialized lazily to avoid auto-play blocks
  }

  init() {
    if (this.ctx) return;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterVolume = this.ctx.createGain();
      this.masterVolume.gain.setValueAtTime(this.mute ? 0 : 0.35, this.ctx.currentTime);
      this.masterVolume.connect(this.ctx.destination);
    } catch (e) {
      console.warn('Web Audio API not supported in this environment', e);
    }
  }

  unlock() {
    this.init();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().then(() => {
        this.isUnlockedPreroll = true;
      });
    } else {
      this.isUnlockedPreroll = true;
    }
  }

  setMute(isMuted: boolean) {
    this.mute = isMuted;
    if (this.masterVolume && this.ctx) {
      this.masterVolume.gain.setValueAtTime(isMuted ? 0 : 0.35, this.ctx.currentTime);
    }
  }

  startAmbientDrone() {
    this.init();
    if (!this.ctx || this.mute) return;
    this.stopAmbientDrone();

    try {
      // Base dark carrier frequency (deep rumble)
      const osc1 = this.ctx.createOscillator();
      const gain1 = this.ctx.createGain();
      osc1.type = 'sawtooth';
      osc1.frequency.setValueAtTime(55, this.ctx.currentTime); // A1 note
      gain1.gain.setValueAtTime(0.06, this.ctx.currentTime);

      // Lowpass filter to make it fuzzy and warm
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(150, this.ctx.currentTime);

      // LFO modulation to create a shifting wave intensity
      const lfo = this.ctx.createOscillator();
      const lfoGain = this.ctx.createGain();
      lfo.frequency.setValueAtTime(0.2, this.ctx.currentTime); // slow wave
      lfoGain.gain.setValueAtTime(20, this.ctx.currentTime);

      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      // Sinking sub-dominant drone
      const osc2 = this.ctx.createOscillator();
      const gain2 = this.ctx.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(36.7, this.ctx.currentTime); // D1 deep sub
      gain2.gain.setValueAtTime(0.12, this.ctx.currentTime);

      osc1.connect(filter);
      filter.connect(gain1);
      if (this.masterVolume) {
        gain1.connect(this.masterVolume);
      }

      osc2.connect(gain2);
      if (this.masterVolume) {
        gain2.connect(this.masterVolume);
      }

      osc1.start();
      osc2.start();
      lfo.start();

      this.droneOscs = [
        { osc: osc1, gain: gain1 },
        { osc: osc2, gain: gain2 },
        { osc: lfo as any, gain: lfoGain }
      ];
    } catch (err) {
      console.warn('Failed to start ambient audio drone', err);
    }
  }

  stopAmbientDrone() {
    this.droneOscs.forEach(({ osc }) => {
      try {
        osc.stop();
      } catch (e) {}
    });
    this.droneOscs = [];
  }

  // Plays a heartbeat rate dependent on proximity
  // distanceRatio: 0 means touching (danger), 1 means safe/far (>=400px)
  updateHeartbeat(distanceRatio: number, isPlaying: boolean) {
    if (!isPlaying || this.mute || !this.ctx) {
      this.clearHeartbeat();
      return;
    }

    const clampedRatio = Math.max(0, Math.min(1, distanceRatio));
    // Core timing: between 200ms (super fast) and 1200ms (relaxed)
    const interval = 160 + clampedRatio * 900;

    if (!this.heartbeatInterval) {
      const beat = () => {
        this.playHeartbeatThump(clampedRatio);
        // Reschedule
        const nextInterval = 160 + clampedRatio * 900;
        this.heartbeatInterval = setTimeout(beat, nextInterval);
      };
      this.heartbeatInterval = setTimeout(beat, interval);
    }
  }

  private clearHeartbeat() {
    if (this.heartbeatInterval) {
      clearTimeout(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
  }

  private playHeartbeatThump(ratio: number) {
    if (!this.ctx || this.mute) return;
    try {
      const now = this.ctx.currentTime;
      
      // First thump (deep sine sweep)
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      
      // Pitch sweep downward
      osc.frequency.setValueAtTime(80 + (1 - ratio) * 40, now);
      osc.frequency.exponentialRampToValueAtTime(10, now + 0.12);
      
      gain.gain.setValueAtTime(0.35 + (1 - ratio) * 0.45, now);
      gain.gain.linearRampToValueAtTime(0.01, now + 0.12);
      
      osc.connect(gain);
      if (this.masterVolume) {
        gain.connect(this.masterVolume);
      }
      osc.start();
      osc.stop(now + 0.13);

      // Second double thump (slightly offset in time)
      setTimeout(() => {
        if (!this.ctx || this.mute) return;
        const now2 = this.ctx.currentTime;
        const osc2 = this.ctx.createOscillator();
        const gain2 = this.ctx.createGain();
        osc2.type = 'sine';
        
        osc2.frequency.setValueAtTime(60 + (1 - ratio) * 30, now2);
        osc2.frequency.exponentialRampToValueAtTime(10, now2 + 0.12);
        
        gain2.gain.setValueAtTime(0.25 + (1 - ratio) * 0.35, now2);
        gain2.gain.linearRampToValueAtTime(0.01, now2 + 0.12);
        
        osc2.connect(gain2);
        if (this.masterVolume) {
          gain2.connect(this.masterVolume);
        }
        osc2.start();
        osc2.stop(now2 + 0.13);
      }, 95);

    } catch (e) {
      console.warn('Heartbeat thump fail', e);
    }
  }

  playShardCollectSound() {
    this.init();
    if (!this.ctx || this.mute) return;
    try {
      const now = this.ctx.currentTime;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.4);

      if (this.masterVolume) {
        gain.connect(this.masterVolume);
      }

      // Elegant electronic arpeggio (C-major ascending sequence scale)
      const freqs = [523.25, 659.25, 783.99, 1046.50]; // C5, E5, G5, C6
      freqs.forEach((freq, idx) => {
        const osc = this.ctx!.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.06);
        osc.connect(gain);
        osc.start(now + idx * 0.06);
        osc.stop(now + 0.4);
      });
    } catch (e) {}
  }

  playCollisionSound() {
    this.init();
    if (!this.ctx || this.mute) return;
    this.clearHeartbeat();
    this.stopAmbientDrone();

    try {
      const now = this.ctx.currentTime;
      
      // Master crush sound
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.linearRampToValueAtTime(30, now + 0.8);
      
      gain.gain.setValueAtTime(0.5, now);
      gain.gain.linearRampToValueAtTime(0.001, now + 0.9);
      
      // Add a distortion-like bandpass filter to sound crushed/shattered
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(400, now);
      filter.frequency.linearRampToValueAtTime(80, now + 0.8);

      osc.connect(filter);
      filter.connect(gain);
      if (this.masterVolume) {
        gain.connect(this.masterVolume);
      }
      
      osc.start();
      osc.stop(now + 1.0);

      // Low sub crash
      const subOsc = this.ctx.createOscillator();
      const subGain = this.ctx.createGain();
      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(90, now);
      subOsc.frequency.linearRampToValueAtTime(20, now + 0.8);
      subGain.gain.setValueAtTime(0.5, now);
      subGain.gain.linearRampToValueAtTime(0.01, now + 0.8);

      subOsc.connect(subGain);
      if (this.masterVolume) {
        subGain.connect(this.masterVolume);
      }
      subOsc.start();
      subOsc.stop(now + 0.8);

    } catch (e) {}
  }

  playDifficultyIncreaseSound() {
    this.init();
    if (!this.ctx || this.mute) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.setValueAtTime(880, now + 0.08);
      
      gain.gain.setValueAtTime(0.15, now);
      gain.gain.setValueAtTime(0.15, now + 0.08);
      gain.gain.linearRampToValueAtTime(0.001, now + 0.25);
      
      osc.connect(gain);
      if (this.masterVolume) {
        gain.connect(this.masterVolume);
      }
      osc.start();
      osc.stop(now + 0.3);
    } catch (e) {}
  }

  playDashSound() {
    this.init();
    if (!this.ctx || this.mute) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(300, now);
      osc.frequency.exponentialRampToValueAtTime(1100, now + 0.22);
      
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.linearRampToValueAtTime(0.001, now + 0.22);
      
      osc.connect(gain);
      if (this.masterVolume) {
        gain.connect(this.masterVolume);
      }
      osc.start();
      osc.stop(now + 0.24);
    } catch (e) {}
  }

  playVictorySound() {
    this.init();
    if (!this.ctx || this.mute) return;
    try {
      const now = this.ctx.currentTime;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.25, now);
      gain.gain.linearRampToValueAtTime(0.001, now + 1.2);

      if (this.masterVolume) {
        gain.connect(this.masterVolume);
      }

      const sequence = [261.63, 329.63, 392.00, 523.25, 659.25, 783.99, 1046.50];
      sequence.forEach((freq, idx) => {
        const osc = this.ctx!.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.1);
        osc.connect(gain);
        osc.start(now + idx * 0.1);
        osc.stop(now + 1.2);
      });
    } catch (e) {}
  }

  stopAll() {
    this.clearHeartbeat();
    this.stopAmbientDrone();
  }
}

export const gameAudio = new TemporalAudioEngine();
