export type Eq = { volume: number; amp: number; bass: number; mid: number; treble: number };

export class Engine {
  audio = new Audio();
  private standby = new Audio();
  private slot = 0;
  private token = 0;
  private ctx: AudioContext | null = null;
  private bass: BiquadFilterNode | null = null;
  private mid: BiquadFilterNode | null = null;
  private treble: BiquadFilterNode | null = null;
  private amp: GainNode | null = null;
  private volume: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private meter: AnalyserNode | null = null;
  private freq: Uint8Array<ArrayBuffer> | null = null;
  private wave: Uint8Array<ArrayBuffer> | null = null;
  private raw: Uint8Array<ArrayBuffer> | null = null;

  ensure() {
    if (this.ctx) return;
    const ctx = new AudioContext();
    for (const element of [this.audio, this.standby]) {
      element.crossOrigin = 'anonymous';
      element.preload = 'auto';
      element.volume = 1;
    }
    const bass = ctx.createBiquadFilter();
    bass.type = 'lowshelf';
    bass.frequency.value = 120;
    const mid = ctx.createBiquadFilter();
    mid.type = 'peaking';
    mid.frequency.value = 1000;
    mid.Q.value = 0.85;
    const treble = ctx.createBiquadFilter();
    treble.type = 'highshelf';
    treble.frequency.value = 6500;
    const amp = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -8;
    comp.knee.value = 10;
    comp.ratio.value = 6;
    comp.attack.value = 0.004;
    comp.release.value = 0.22;
    const volume = ctx.createGain();
    const meter = ctx.createAnalyser();
    meter.fftSize = 2048;
    for (const element of [this.audio, this.standby]) {
      const source = ctx.createMediaElementSource(element);
      source.connect(bass);
      source.connect(meter);
    }
    bass.connect(mid);
    mid.connect(treble);
    treble.connect(amp);
    amp.connect(comp);
    comp.connect(volume);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.84;
    volume.connect(analyser);
    analyser.connect(ctx.destination);
    this.ctx = ctx;
    this.analyser = analyser;
    this.meter = meter;
    this.freq = new Uint8Array(analyser.frequencyBinCount);
    this.wave = new Uint8Array(analyser.fftSize);
    this.raw = new Uint8Array(meter.fftSize);
    this.bass = bass;
    this.mid = mid;
    this.treble = treble;
    this.amp = amp;
    this.volume = volume;
  }

  get active() {
    return this.slot === 0 ? this.audio : this.standby;
  }

  get elements() {
    return [this.audio, this.standby];
  }

  unlock() {
    this.ensure();
    if (this.ctx!.state === 'suspended') void this.ctx!.resume();
  }

  levels() {
    if (!this.analyser || !this.meter || !this.freq || !this.wave || !this.raw || !this.ctx) return null;
    this.analyser.getByteFrequencyData(this.freq);
    this.analyser.getByteTimeDomainData(this.wave);
    this.meter.getByteTimeDomainData(this.raw);
    return { freq: this.freq, wave: this.wave, source: this.raw, rate: this.ctx.sampleRate };
  }

  apply(eq: Eq) {
    this.ensure();
    const now = this.ctx!.currentTime;
    this.bass!.gain.setTargetAtTime(eq.bass, now, 0.02);
    this.mid!.gain.setTargetAtTime(eq.mid, now, 0.02);
    this.treble!.gain.setTargetAtTime(eq.treble, now, 0.02);
    this.amp!.gain.setTargetAtTime(eq.amp, now, 0.02);
    this.volume!.gain.setTargetAtTime(eq.volume, now, 0.015);
  }

  async play(url: string) {
    this.ensure();
    if (this.ctx!.state === 'suspended') await this.ctx!.resume();
    const token = ++this.token;
    this.slot = 0;
    this.stop(this.standby);
    const audio = this.audio;
    if (!sameStream(audio.src, url)) audio.src = url;
    return this.start(audio, token);
  }

  prime(url: string) {
    this.ensure();
    const idle = this.slot === 0 ? this.standby : this.audio;
    if (sameStream(idle.src, url) && idle.readyState >= 1) return;
    idle.src = url;
  }

  async take(url: string) {
    const next = this.slot === 0 ? this.standby : this.audio;
    if (!next.src || next.readyState < 2 || !sameStream(next.src, url)) return null;
    const token = ++this.token;
    this.stop(this.active);
    this.slot = this.slot === 0 ? 1 : 0;
    return this.start(next, token);
  }

  private stop(element: HTMLAudioElement) {
    element.pause();
    element.removeAttribute('src');
  }

  private async start(element: HTMLAudioElement, token: number) {
    try {
      await element.play();
    } catch (error) {
      if (this.token !== token || interrupted(error)) return false;
      throw error;
    }
    return this.token === token;
  }

  toggle() {
    const audio = this.active;
    if (audio.paused) return audio.play();
    audio.pause();
  }

  seekBy(seconds: number) {
    const audio = this.active;
    if (!Number.isFinite(audio.duration)) return;
    audio.currentTime = Math.min(audio.duration, Math.max(0, audio.currentTime + seconds));
  }

  tick(kind: 'move' | 'confirm' | 'bump' | 'cancel') {
    this.ensure();
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.value = kind === 'confirm' ? 520 : kind === 'bump' ? 90 : kind === 'cancel' ? 140 : 190;
    gain.gain.setValueAtTime(kind === 'confirm' ? 0.035 : 0.02, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.045);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.05);
  }
}

function sameStream(left: string, right: string) {
  if (!left || !right) return false;
  return left === right || decodeURIComponent(left).endsWith(decodeURIComponent(right));
}

function interrupted(error: unknown) {
  return error instanceof DOMException && (error.name === 'AbortError' || /interrupted by a call to pause/i.test(error.message));
}
