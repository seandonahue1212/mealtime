const fs = require('node:fs'),
  cp = require('node:child_process'),
  events = require('node:events')
const dir = process.env.OUT || '/private/tmp/meal-build/movie'
const d = JSON.parse(fs.readFileSync(dir + '/data.json', 'utf8'))
const frames = d.frames,
  fps = 25
const ff = cp.spawn(
  process.env.FFMPEG || 'ffmpeg',
  [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'image2pipe',
    '-c:v',
    'mjpeg',
    '-r',
    String(fps),
    '-i',
    'pipe:0',
    '-f',
    'f32le',
    '-ar',
    '44100',
    '-ac',
    '1',
    '-i',
    dir + '/score.f32',
    '-vf',
    'format=yuv420p',
    '-c:v',
    'libx264',
    '-threads',
    '5',
    '-crf',
    '17',
    '-preset',
    'veryfast',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-t',
    '180',
    '-movflags',
    '+faststart',
    'output/Mealtime-demo.mp4',
  ],
  { stdio: ['pipe', 'inherit', 'inherit'] },
)
;(async () => {
  let cursor = -1,
    last
  for (let i = 0; i < 180 * fps; i++) {
    const t = i / fps,
      chapter = Math.floor(t / 10),
      a = d.times[chapter] + 0.035,
      b = d.times[chapter + 1] || d.duration
    const at = frames[0].time + a + ((b - a) * (t % 10)) / 10
    while (frames[cursor + 1]?.time <= at) last = fs.readFileSync(frames[++cursor].path)
    if (!ff.stdin.write(last)) await events.once(ff.stdin, 'drain')
  }
  ff.stdin.end()
})()
ff.on('exit', (n) => {
  process.exitCode = n
})
