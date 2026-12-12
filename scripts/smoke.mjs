import { randomBytes } from 'node:crypto'
import WebSocket from 'ws'
const url = process.argv[2] || 'http://localhost:4130'
const key = randomBytes(20).toString('hex')
console.log(
  'Health',
  await fetch(url + '/health')
    .then((r) => r.text())
    .then((t) => t.slice(0, 180)),
)
let mid
async function request(action, x = {}) {
  const r = await fetch(url + '/api', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mid, key, action, ...x }),
  })
  if (!r.ok) throw Error(r.status + ' ' + (await r.text()).slice(0, 200))
  return r.json()
}
const m = await request('create', {
  name: 'Host',
  demo: true,
  area: 'Tribeca',
  date: '2026-12-19',
  time: 1170,
  start: 1095,
  end: 1200,
  places: [{ id: 'gran' }],
  invite: true,
})
mid = m.id
console.log('Created', m.guests.length, 'seats')
const s = new WebSocket(url.replace('http', 'ws') + '/live')
s.on('open', () => s.send(JSON.stringify({ key, mid })))
s.on('message', async (d) => {
  let rev = JSON.parse(d).revision
  console.log('Delivered version', rev)
  if (rev === m.rev) await request('message', { text: 'Welcome' })
  else s.close()
})
s.on('error', () => console.log('Socket error'))
setTimeout(() => s.close(), 12000).unref()
console.log(await request('rule', { pid: 'gran' }))
