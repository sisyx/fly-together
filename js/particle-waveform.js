const PARTICLE_COUNT = 108;

export function createParticleWaveform({ audio, canvas }) {
  const frequencyData = new Uint8Array(128);
  let audioContext = null;
  let analyser = null;
  let animationFrame = null;

  function initialize() {
    if (audioContext) return;
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      audioContext = new AudioContext();
      const source = audioContext.createMediaElementSource(audio);
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.62;
      analyser.minDecibels = -82;
      analyser.maxDecibels = -28;
      source.connect(analyser);
      analyser.connect(audioContext.destination);
    } catch (error) {
      console.warn("Waveform init failed", error);
    }
  }

  function resume() {
    initialize();
    return audioContext?.state === "suspended"
      ? audioContext.resume()
      : Promise.resolve();
  }

  function isSuspended() {
    return audioContext?.state === "suspended";
  }

  function draw(timestamp = 0) {
    const context = canvas?.getContext("2d");
    if (!context) {
      animationFrame = requestAnimationFrame(draw);
      return;
    }

    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const { width, height } = canvas.getBoundingClientRect();
    const pixelWidth = Math.round(width * pixelRatio);
    const pixelHeight = Math.round(height * pixelRatio);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }

    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    context.clearRect(0, 0, width, height);

    const active = analyser && audio.src && !audio.paused;
    if (active) analyser.getByteFrequencyData(frequencyData);

    const centerX = width / 2;
    const centerY = height / 2;
    const size = Math.min(width, height);
    const baseRadius = size * 0.405;
    const maxPulse = size * 0.065;
    const motionTime = timestamp * 0.00018;

    for (let index = 0; index < PARTICLE_COUNT; index += 1) {
      const progress = index / PARTICLE_COUNT;
      const seed = Math.sin((index + 1) * 91.345) * 43758.5453;
      const random = seed - Math.floor(seed);
      const secondSeed = Math.sin((index + 1) * 47.123) * 23421.631;
      const secondRandom = secondSeed - Math.floor(secondSeed);
      const direction = index % 2 === 0 ? 1 : -1;
      const angle =
        progress * Math.PI * 2 -
        Math.PI / 2 +
        motionTime * (0.55 + random * 0.55) * direction;
      const foldedProgress =
        progress <= 0.5 ? progress * 2 : (1 - progress) * 2;
      const dataIndex = Math.min(
        frequencyData.length - 1,
        Math.floor(foldedProgress * 63),
      );
      const frequency = active ? frequencyData[dataIndex] / 255 : 0;
      const bassIndex = Math.min(10, Math.floor(progress * 11));
      const bass = active ? frequencyData[bassIndex] / 255 : 0;
      const idleDrift =
        Math.sin(timestamp * 0.0007 + index * 1.73) *
        (0.8 + random * 1.8);
      const radius =
        baseRadius +
        (secondRandom - 0.5) * size * 0.035 +
        idleDrift +
        (active
          ? Math.pow(frequency, 0.82) * maxPulse * 0.72 +
            Math.pow(bass, 1.45) * maxPulse * 0.28
          : 0);
      const particleRadius =
        0.8 +
        random * 1.35 +
        (active ? Math.pow(frequency, 1.35) * 2.3 : 0);
      const coralAccent = index % 7 === 0 || (active && frequency > 0.68);
      const alpha = active
        ? Math.min(0.95, 0.3 + frequency * 0.68)
        : 0.18 + random * 0.2;

      context.beginPath();
      context.arc(
        centerX + Math.cos(angle) * radius,
        centerY + Math.sin(angle) * radius,
        particleRadius,
        0,
        Math.PI * 2,
      );
      context.fillStyle = coralAccent
        ? `rgba(240, 82, 56, ${alpha})`
        : `rgba(23, 23, 19, ${alpha})`;
      context.fill();
    }

    animationFrame = requestAnimationFrame(draw);
  }

  function start() {
    if (animationFrame === null) animationFrame = requestAnimationFrame(draw);
  }

  function stop() {
    if (animationFrame !== null) cancelAnimationFrame(animationFrame);
    animationFrame = null;
    const context = canvas?.getContext("2d");
    if (context) context.clearRect(0, 0, canvas.width, canvas.height);
  }

  return { initialize, isSuspended, resume, start, stop };
}
