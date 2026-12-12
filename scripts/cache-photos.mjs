import { stat, writeFile, rename } from 'node:fs/promises'
import sharp from 'sharp'
import { sources } from './venue-photos.mjs'
const refresh = process.argv.includes('--refresh')
const selected = process.argv.slice(2).filter((arg) => !arg.startsWith('--'))
const queue = Object.entries(sources).filter(([key]) => !selected.length || selected.includes(key))
let paused = process.argv.includes('--reviewed')
async function discover(site, known) {
  if (paused) return known
  const headers = { 'Content-Type': 'application/json' }
  if (process.env.STRING_API_KEY) headers.Authorization = 'Bearer ' + process.env.STRING_API_KEY
  const response = await fetch('https://request.usestring.ai/v1/fetch', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      url: 'https://' + site,
      format: 'json',
      executeJS: false,
      solveCaptcha: false,
    }),
    signal: AbortSignal.timeout(11000),
  })
  if ([401, 403, 429].includes(response.status)) paused = true
  if (!response.ok) throw Error('String HTTP ' + response.status)
  const { data } = await response.json()
  if (typeof data !== 'string') throw Error('No HTML')
  const html = data.replaceAll('\\/', '/')
  const urls = Array.from(
    new Set(html.match(/https?:\/\/[^\s'"<>\)]+?\.(?:jpg|jpeg|webp)(?=[?#'"\s\),<])/gi) || []),
  )
  const candidates = urls.filter(
    (url) =>
      new URL(url).origin === new URL(known).origin &&
      !/gift.?card|logo|icon|badge|tracking|poster|map\.|gravatar|headshot|placeholder|avatar|pixel|banner[-_]ad/i.test(
        url,
      ),
  )
  return candidates.includes(known.split('?')[0]) ? known : candidates[0] || known
}
async function save(url, file) {
  const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(16000) })
  if (!res.ok || !res.headers.get('content-type')?.startsWith('image/'))
    throw Error('Image HTTP ' + res.status)
  const bytes = []
  let total = 0
  for await (const chunk of res.body) {
    total += chunk.length
    if (total > 14 * 1024 ** 2) throw Error('Too large')
    bytes.push(chunk)
  }
  const img = sharp(Buffer.concat(bytes), { limitInputPixels: 48000000 })
  const { width, height } = await img.metadata()
  if (width < 400 || height < 230) throw Error('Too small')
  // Two pixels per display pixel on a 432px phone. All venues share
  // the same crop and quality ceiling, including very large originals.
  const crop = img.rotate().resize(864, 560, { fit: 'cover', position: 'attention' })
  let output
  for (const quality of [77, 72, 67]) {
    output = await crop.clone().webp({ quality }).toBuffer()
    if (output.length <= 150 * 1024) break
  }
  if (output.length > 150 * 1024) throw Error('Preview too large')
  const { channels } = await sharp(output).stats()
  if (channels.every((channel) => channel.stdev < 8)) throw Error('Blank image')
  await writeFile(file + '.new', output)
  await rename(file + '.new', file)
}
async function worker() {
  while (queue.length) {
    const [key, [site, known]] = queue.shift()
    const path = 'web/venue-' + key + '.webp'
    const last = await stat(path).catch(() => null)
    if (!refresh && last?.size) continue
    let url = known
    try {
      url = await discover(site, known)
    } catch (e) {
      console.warn(key, e.message)
    }
    try {
      await save(url, path)
      console.log(key, 'ready')
    } catch (e) {
      console.warn(key, e.message)
      if (!last && url !== known) await save(known, path).catch(() => {})
    }
  }
}
await Promise.all(Array.from({ length: refresh ? 1 : 4 }, worker))
