import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { checkout, sessionInfo, sessionForOrder, verifySession, hostedAccess } from './checkout.mjs'
import { connect, start } from './member.mjs'
const base = 'http://localhost:45454'
let login,
  member,
  cart,
  owner,
  active = false
const cartStatus = async () => verifySession(await sessionInfo(cart.sessionId),cart)
const valid = () => member && Date.now() < member.until
setInterval(() => {
  if (!valid()) member = null
}, 30000).unref()
createServer(async (req, res) => {
  const url = new URL(req.url, base),
    path = url.pathname
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  )
  const send = (data, code = 200) => {
    res.writeHead(code, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(data))
  }
  const redirect = (to) => {
    res.writeHead(303, { Location: to })
    res.end()
  }
  try {
    if (req.headers.host !== 'localhost:45454') return send({}, 403)
    if (
      [
        '/fonts/dm-sans.woff2',
        '/fonts/instrument-serif-400-normal.woff2',
        '/fonts/fraunces-900-italic.woff2',
        '/cheers.svg',
      ].includes(path)
    ) {
      res.setHeader('Content-Type', path.endsWith('svg') ? 'image/svg+xml' : 'font/woff2')
      return res.end(await readFile(new URL('../web' + path, import.meta.url)))
    }
    const cookie = req.headers.cookie
      ?.split('; ')
      .find((x) => x.startsWith('meal_host='))
      ?.slice(10)
    if (path === '/' || path === '/result') {
      if (!owner || cookie !== owner) {
        owner = randomUUID()
        member = null
        login = null
        cart = null
        res.setHeader('Set-Cookie', 'meal_host=' + owner + '; HttpOnly; SameSite=Lax; Path=/')
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      return res.end(await readFile(new URL('./host.html', import.meta.url)))
    }
    if (path === '/rank.js') {
      res.setHeader('Content-Type', 'text/javascript')
      return res.end(await readFile(new URL('../web/rank.js', import.meta.url)))
    }
    // The event allows one loopback callback. Only relay app flows to fixed origins.
    if (path === '/callback') {
      const state = url.searchParams.get('state') || ''
      const origin = state.startsWith('local.') ? 'http://localhost:4130' :
        state.startsWith('site.') ? 'https://mealtime-supper.netlify.app' : null
      if (origin) return redirect(origin + '/auth/bilt/callback' + url.search)
    }
    if (!owner || owner !== cookie) return send({}, 403)
    if (path === '/callback') {
      const f = login
      login = null
      if (
        !f ||
        url.searchParams.get('state') !== f.state ||
        Date.now() - f.time > 600000 ||
        !url.searchParams.has('code')
      )
        return redirect('/#failed')
      try {
        member = await connect(url.searchParams.get('code'), f.verifier)
        return redirect('/#connected')
      } catch {
        return redirect('/#failed')
      }
    }
    if (
      req.method !== 'POST' ||
      req.headers.origin !== base ||
      req.headers['content-type'] !== 'application/json'
    )
      return send({}, 403)
    let raw = ''
    for await (const b of req) {
      raw += b
      if (raw.length > 12000) throw Error()
    }
    const x = JSON.parse(raw)
    if (path === '/connect') {
      login = { ...start(), time: Date.now() }
      return send({ url: login.url })
    }
    if (path === '/disconnect') {
      member = null
      login = null
      return send({})
    }
    if (path === '/state')
      return send({ tools: valid() ? member.tools : null, checkout: !!cart })
    if (path === '/read' && valid()) {
      const session = member
      const data = await session.read(x.name, x.args)
      const purpose = session.tools.find((t) => t.name === x.name)?.purpose
      if (['history', 'search', 'offers'].includes(purpose)) (session.manual ??= {})[purpose] = data
      return send({ data })
    }
    if (path === '/checkout' && !active) {
      active = true
      try {
        if (!Number.isInteger(x.count) || x.count < 1 || x.count > 32)
          return send({error:'Choose a party of 1 to 32.'},400)
        if (cart && !cart.sessionId) cart.sessionId = await sessionForOrder(cart)
        const previous = cart?.sessionId && await cartStatus()
        if (!cart || ['EXPIRED','CANCELLED','FAILED','REVERSED'].includes(previous))
          cart = {count:x.count, order:'meal-' + randomUUID()}
        else if (previous && previous!=='OPEN')
          return send({error:'Check the existing payment status.'},400)
        else if (cart.count !== x.count)
          return send({error:'Check the existing test cart before changing the guest count.'},400)
        const v = await checkout(cart.count, cart.order)
        if (cart.sessionId && cart.sessionId!==v.sessionId) throw Error()
        cart.sessionId = v.sessionId
        const status = await cartStatus()
        const access = status === 'OPEN' ? await hostedAccess(cart.sessionId) : undefined
        return send({ url:access === 'available' ? v.url : undefined, status, access })
      } finally {
        active = false
      }
    }
    if (path === '/status' && cart?.sessionId) return send({ status: await cartStatus() })
    return send({ error: 'Reconnect on this laptop.' }, 400)
  } catch {
    return send({ error: 'Request failed. Check the session, fields and event access.' }, 400)
  }
}).listen(45454, '127.0.0.1', () => console.log('Mealtime host · ' + base))
