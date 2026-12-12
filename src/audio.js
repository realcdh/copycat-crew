// All sound is synthesised with WebAudio at run time — no audio files, nothing licensed.
// A small synthwave loop, an engine hum that follows the focused car, sirens by distance, and a few blips.
export function makeAudio() {
  let ac = null, master, music, engine, engineGain, siren, sirenGain, muted = false, nextBeat = 0, beat = 0, timer = null;
  const BPM = 104, STEP = 60 / BPM / 2;
  const BASS = [45, 45, 57, 45, 43, 43, 55, 43, 41, 41, 53, 41, 43, 43, 55, 47];   // A minor-ish, MIDI notes
  const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

  function start() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    ac = new (window.AudioContext || window.webkitAudioContext)();
    master = ac.createGain(); master.gain.value = 0.55; master.connect(ac.destination);
    music = ac.createGain(); music.gain.value = 0.32; music.connect(master);
    engine = ac.createOscillator(); engine.type = 'sawtooth';
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    engineGain = ac.createGain(); engineGain.gain.value = 0;
    engine.connect(lp); lp.connect(engineGain); engineGain.connect(master); engine.start();
    siren = ac.createOscillator(); siren.type = 'square';
    sirenGain = ac.createGain(); sirenGain.gain.value = 0;
    const sl = ac.createBiquadFilter(); sl.type = 'bandpass'; sl.frequency.value = 900;
    siren.connect(sl); sl.connect(sirenGain); sirenGain.connect(master); siren.start();
    nextBeat = ac.currentTime + 0.1;
    timer = setInterval(schedule, 50);
  }

  function schedule() {
    while (nextBeat < ac.currentTime + 0.2) {
      const n = BASS[beat % BASS.length];
      tone(midi(n), nextBeat, STEP * 0.9, 'sawtooth', 0.22, 700);
      if (beat % 4 === 2) tone(midi(n + 24), nextBeat, STEP * 0.5, 'square', 0.05, 2400);
      if (beat % 4 === 0) kick(nextBeat);
      if (beat % 2 === 1) hat(nextBeat);
      if (beat % 8 === 4) snare(nextBeat);
      nextBeat += STEP; beat++;
    }
  }

  function tone(freq, t, dur, type, vol, cutoff, dest = music) {
    const o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter();
    o.type = type; o.frequency.value = freq; f.type = 'lowpass'; f.frequency.value = cutoff;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(f); f.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.02);
  }
  function kick(t) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.18);
    g.gain.setValueAtTime(0.6, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    o.connect(g); g.connect(music); o.start(t); o.stop(t + 0.25);
  }
  function noise(t, dur, vol, hp) {
    const b = ac.createBuffer(1, Math.floor(ac.sampleRate * dur), ac.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = b; f.type = 'highpass'; f.frequency.value = hp;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(music); s.start(t);
  }
  const hat = (t) => noise(t, 0.05, 0.08, 7000);
  const snare = (t) => noise(t, 0.16, 0.18, 1800);

  return {
    start,
    toggleMute() { muted = !muted; if (master) master.gain.value = muted ? 0 : 0.55; return muted; },
    update(speed, copDist, t) {
      if (!ac) return;
      engine.frequency.setTargetAtTime(38 + Math.abs(speed) * 0.42, ac.currentTime, 0.05);
      engineGain.gain.setTargetAtTime(speed ? 0.05 + Math.min(0.08, Math.abs(speed) / 3000) : 0, ac.currentTime, 0.1);
      const near = copDist == null ? 0 : Math.max(0, 1 - copDist / 320);
      siren.frequency.setTargetAtTime(Math.floor(t * 2.2) % 2 ? 740 : 980, ac.currentTime, 0.02);
      sirenGain.gain.setTargetAtTime(near * 0.07, ac.currentTime, 0.1);
    },
    blip(kind) {
      if (!ac || muted) return;
      const t = ac.currentTime;
      if (kind === 'safe') { tone(1046, t, 0.12, 'sine', 0.25, 6000, master); tone(1568, t + 0.09, 0.25, 'sine', 0.25, 6000, master); }
      else if (kind === 'busted') { const o = ac.createOscillator(), g = ac.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(420, t); o.frequency.exponentialRampToValueAtTime(70, t + 0.5); g.gain.setValueAtTime(0.18, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.55); o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.6); }
      else if (kind === 'grab') tone(660, t, 0.08, 'square', 0.12, 3000, master);
      else if (kind === 'learn') { tone(523, t, 0.08, 'triangle', 0.18, 5000, master); tone(784, t + 0.07, 0.08, 'triangle', 0.18, 5000, master); tone(1046, t + 0.14, 0.14, 'triangle', 0.18, 5000, master); }
      else if (kind === 'start') tone(880, t, 0.2, 'triangle', 0.2, 5000, master);
    },
  };
}
