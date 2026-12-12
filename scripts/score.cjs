// A light, original electric piano and bass accompaniment, 80 BPM.
const fs = require('node:fs'),
  hz = 44100,
  track = new Float32Array(180 * hz)
const tau = 2 * Math.PI
let seed = 6781
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5
function play(start, n, gain, d, bass = false) {
  let w = (440 * 2 ** ((n - 69) / 12) * tau) / hz,
    offset = Math.floor(start * hz)
  for (let i = 0; i < d * hz && offset + i < track.length; i++) {
    const t = i / hz,
      a = i * w,
      k = Math.exp(-(bass ? 3.1 : 2.55) * t) * (1 - Math.exp(-115 * t)) * Math.min(1, 10 * (d - t))
    track[i + offset] +=
      gain *
      k *
      (Math.sin(a + 0.45 * Math.exp(-6 * t) * Math.sin(2 * a)) +
        0.29 * Math.sin(a * 2.003) +
        0.065 * Math.sin(a * 3.005))
  }
}
const chords = [
  [38, 53, 57, 60, 64],
  [43, 53, 57, 59, 64],
  [36, 52, 55, 59, 62],
  [36, 52, 57, 59, 62],
  [41, 52, 57, 60, 67],
  [40, 50, 55, 59, 62],
  [45, 55, 59, 60, 64],
  [45, 55, 58, 61, 64],
]
for (let bar = 0; bar < 60; bar++) {
  const s = bar * 3,
    [low, ...notes] = bar >= 58 ? [36, 52, 55, 59, 62] : chords[(bar + Math.floor(bar / 16) * 2) % 8]
  for (const t of bar === 59 ? [0] : bar % 4 === 3 ? [0, 1.15, 2.3] : [0, 1.9]) {
    notes.forEach((n, i) => play(s + t + i * 0.016, n, 0.072 + rand() * 0.012, 1.76))
  }
  play(s, low, 0.19, 1.4, true)
  if (bar < 59) play(s + 1.5, low + 7, 0.138, 1.18, true)
  if (bar % 4 === 1 || bar % 4 === 2)
    for (let i = 0; i < 3; i++) play(s + [0.4, 1.5, 2.28][i], notes[(3 - i + bar) % 4] + 12, 0.052, 1.12)
  if (bar > 2 && bar < 58)
    for (let i = 0; i < 8; i++) {
      let offset = Math.round((s + i * 0.375 + (i % 2) * 0.04) * hz),
        last = 0
      for (let j = 0; j < 6200; j++) {
        let x = rand()
        track[j + offset] += (x - last * 0.8) * Math.exp(-j / 1050) * (i % 2 ? 0.03 : 0.018)
        last = x
      }
    }
}
for (let i = 0; i < track.length; i++)
  track[i] =
    0.45 *
    (track[i] + (track[i - 9878] || 0) * 0.21) *
    Math.min(1, (i / hz) * 2, (track.length - i) / hz)
fs.writeFileSync(process.argv[2] || 'score.f32', Buffer.from(track.buffer))
