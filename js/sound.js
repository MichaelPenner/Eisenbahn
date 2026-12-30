/**
 * Web Audio Engine:
 * 1) AmbientRailwayMusic: Child-friendly storybook background music loop (tablet/laptop).
 * 2) TrainSoundSynth: Realistic locomotive sound synthesizer for Simulation Mode
 *    (3-chime Steam Whistle, Dual-Tone Diesel Horn, Brass Station Bell, Double Warning Whistle,
 *     speed-synced steam chugging, and brake steam-release hiss — matching the ESP32-C6 MAX98357A firmware!).
 *    In Home Assistant / ESPHome hardware mode, the physical locomotive speaker plays these sounds directly.
 */

class AmbientRailwayMusic {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.isPlaying = false;
    this._timer = null;
    this._stepIndex = 0;

    this._melody = [
      523.25, 0, 659.25, 587.33,
      523.25, 0, 392.00, 0,
      440.00, 523.25, 659.25, 0,
      587.33, 0, 523.25, 0,
      659.25, 0, 783.99, 659.25,
      587.33, 523.25, 440.00, 0,
      392.00, 440.00, 523.25, 587.33,
      523.25, 0, 0, 0,
    ];

    this._bass = [
      261.63, 196.00, 220.00, 196.00,
      261.63, 174.61, 196.00, 261.63,
    ];
  }

  _ensureCtx() {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.08;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _playMarimbaNote(freq, duration = 0.55, volume = 0.45) {
    if (!this.ctx || !this.masterGain || !freq) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const overtone = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const overGain = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(freq * 2, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + duration);

    overGain.gain.setValueAtTime(0.0001, now);
    overGain.gain.linearRampToValueAtTime(volume * 0.14, now + 0.01);
    overGain.gain.exponentialRampToValueAtTime(0.0001, now + duration * 0.38);

    osc.connect(gain);
    overtone.connect(overGain);
    overGain.connect(gain);
    gain.connect(this.masterGain);

    osc.start(now);
    overtone.start(now);
    osc.stop(now + duration + 0.04);
    overtone.stop(now + duration + 0.04);
  }

  _tick() {
    if (!this.isPlaying) return;
    const idx = this._stepIndex % this._melody.length;
    const note = this._melody[idx];

    if (note > 0) {
      this._playMarimbaNote(note, 0.62, 0.48);
    }

    if (idx % 4 === 0) {
      const bassNote = this._bass[Math.floor(idx / 4) % this._bass.length];
      if (bassNote > 0) {
        this._playMarimbaNote(bassNote, 1.35, 0.28);
      }
    }

    this._stepIndex++;
  }

  start() {
    if (this.isPlaying) return true;
    const ctx = this._ensureCtx();
    if (!ctx) return false;
    this.isPlaying = true;
    this._tick();
    this._timer = setInterval(() => this._tick(), 360);
    return true;
  }

  stop() {
    this.isPlaying = false;
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }

  toggle() {
    if (this.isPlaying) {
      this.stop();
    } else {
      this.start();
    }
    return this.isPlaying;
  }
}

class TrainSoundSynth {
  constructor() {
    this.ctx = null;
    this._noiseBuffer = null;
  }

  _ensureCtx() {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this._noiseBuffer && this.ctx) {
      const len = this.ctx.sampleRate * 1.2;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this._noiseBuffer = buf;
    }
    return this.ctx;
  }

  playHorn(hornType = 'Dampfpfeife', volumePct = 60) {
    const ctx = this._ensureCtx();
    if (!ctx || volumePct <= 0) return;
    const vol = Math.max(0.02, Math.min(1, volumePct / 100)) * 0.22;
    const now = ctx.currentTime;

    if (hornType === 'Signalhorn') {
      // Deep dual-tone European diesel/express horn
      const freqs = [311.13, 392.0];
      const master = ctx.createGain();
      master.gain.setValueAtTime(0.0001, now);
      master.gain.linearRampToValueAtTime(vol, now + 0.03);
      master.gain.setValueAtTime(vol * 0.92, now + 0.58);
      master.gain.exponentialRampToValueAtTime(0.0005, now + 0.72);
      master.connect(ctx.destination);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1200;
      filter.connect(master);

      for (const f of freqs) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(f, now);
        osc.connect(filter);
        osc.start(now);
        osc.stop(now + 0.75);
      }
      return;
    }

    if (hornType === 'Glocke') {
      // Bright metallic brass station bell (2 strikes)
      for (const offset of [0, 0.36]) {
        const t = now + offset;
        const partials = [
          { f: 880, g: 0.65, d: 0.42 },
          { f: 2345, g: 0.28, d: 0.28 },
          { f: 3890, g: 0.12, d: 0.16 },
        ];
        for (const p of partials) {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(p.f, t);
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(vol * p.g, t + 0.005);
          g.gain.exponentialRampToValueAtTime(0.0005, t + p.d);
          osc.connect(g);
          g.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + p.d + 0.02);
        }
      }
      return;
    }

    if (hornType === 'Doppelpfiff') {
      // Crisp short warning double-whistle
      for (const [start, dur] of [[0, 0.22], [0.30, 0.30]]) {
        const t = now + start;
        const master = ctx.createGain();
        master.gain.setValueAtTime(0.0001, t);
        master.gain.linearRampToValueAtTime(vol, t + 0.015);
        master.gain.setValueAtTime(vol * 0.9, t + dur - 0.04);
        master.gain.exponentialRampToValueAtTime(0.0005, t + dur);
        master.connect(ctx.destination);
        for (const f of [784.0, 987.77]) {
          const osc = ctx.createOscillator();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(f, t);
          osc.connect(master);
          osc.start(t);
          osc.stop(t + dur + 0.02);
        }
      }
      return;
    }

    // Default: "Dampfpfeife" — 3-chime steam locomotive chord (short + long) + airy steam hiss
    const blasts = [[0, 0.22], [0.28, 0.52]];
    const chord = [587.33, 739.99, 880.0];
    for (const [start, dur] of blasts) {
      const t = now + start;
      const master = ctx.createGain();
      master.gain.setValueAtTime(0.0001, t);
      master.gain.linearRampToValueAtTime(vol, t + 0.03);
      master.gain.setValueAtTime(vol * 0.88, t + dur - 0.07);
      master.gain.exponentialRampToValueAtTime(0.0005, t + dur);
      master.connect(ctx.destination);

      for (const f of chord) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, t);
        osc.connect(master);
        osc.start(t);
        osc.stop(t + dur + 0.03);
      }

      if (this._noiseBuffer) {
        const nSrc = ctx.createBufferSource();
        nSrc.buffer = this._noiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1800;
        bp.Q.value = 1.6;
        const nGain = ctx.createGain();
        nGain.gain.value = 0.22;
        nSrc.connect(bp);
        bp.connect(nGain);
        nGain.connect(master);
        nSrc.start(t);
        nSrc.stop(t + dur + 0.02);
      }
    }
  }

  playChug(speedPct = 50, volumePct = 60, beatIndex = 0) {
    const ctx = this._ensureCtx();
    if (!ctx || !this._noiseBuffer || volumePct <= 0) return;
    const now = ctx.currentTime;
    const accent = beatIndex % 4 === 0 ? 1.15 : beatIndex % 4 === 2 ? 0.95 : 0.72;
    const vol = Math.max(0.01, Math.min(1, volumePct / 100)) * 0.14 * accent;

    // Airy steam puff noise
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 650 + (speedPct / 100) * 550;
    filter.Q.value = 1.1;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.11);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.12);

    // Subtle low piston thump
    const osc = ctx.createOscillator();
    const oGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(102, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.06);
    oGain.gain.setValueAtTime(vol * 0.55, now);
    oGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.07);
    osc.connect(oGain);
    oGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  playSteamHiss(volumePct = 60) {
    const ctx = this._ensureCtx();
    if (!ctx || !this._noiseBuffer || volumePct <= 0) return;
    const now = ctx.currentTime;
    const vol = Math.max(0.01, Math.min(1, volumePct / 100)) * 0.11;

    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1600;
    filter.Q.value = 0.8;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.45);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.48);
  }
}

export const ambientMusic = new AmbientRailwayMusic();
export const trainAudio = new TrainSoundSynth();
