import { randomBytes } from 'node:crypto'
import WebSocket from 'ws'
const url = process.argv[2] || 'http://localhost:4130'
let username
let cookie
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
    headers: { 'Content-Type': 'application/json', ...(cookie && { cookie }) },
    body: JSON.stringify({ mid, username, action, ...x }),
  })
  if (!r.ok) throw Error(r.status + ' ' + (await r.text()).slice(0, 200))
  if (action === 'signup') cookie = r.headers.get('set-cookie').split(';')[0]
  return r.json()
}
username = (await request('signup', { email: randomBytes(8).toString('hex')+'@example.com', password: randomBytes(20).toString('hex') })).account.username
const m = await request('create', {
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
const s = new WebSocket(url.replace('http', 'ws') + '/live', { headers: { cookie } })
s.on('open', () => s.send(JSON.stringify({ mid })))
s.on('message', async (d) => {
  let rev = JSON.parse(d).revision
  console.log('Delivered version', rev)
  if (rev === m.rev) await request('message', { text: 'Welcome' })
  else s.close()
})
s.on('error', () => console.log('Socket error'))
setTimeout(() => s.close(), 12000).unref()
const menu = await request('venueMenu', { pid: 'gran' })
if (!menu.sections[0]?.items.length || /usestring|engine|evidence/i.test(JSON.stringify(menu))) {
  throw Error('Invalid venue menu')
}
console.log('Menu sections', menu.sections.length)
