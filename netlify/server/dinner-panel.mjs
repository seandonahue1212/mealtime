// One reviewed interaction on a restaurant-owned page. Never follow the
// booking widget or accept a selector, script or navigation URL from a diner.
import WebSocket from 'ws'
import { once } from 'node:events'
import { setTimeout as pause } from 'node:timers/promises'
import { pages } from './terms.mjs'

const endpoint = 'wss://browser.usestring.ai/v1/connect?timeout=30s'
const tab = 'a.w-tab-link[data-w-tab="rw-dinner-prix-fixe"]'
const pane = '.w-tab-pane[data-w-tab="rw-dinner-prix-fixe"]'
export function hiddenDinnerPanel($) {
  return $(tab).length === 1 && !$(pane).hasClass('w--tab-active')
}

export async function readDinnerPanel(signal, Socket = WebSocket) {
  signal = AbortSignal.any([signal, AbortSignal.timeout(8500)])
  signal.throwIfAborted()
  const key = process.env.STRING_API_KEY?.trim()
  if (!key) return
  const socket = new Socket(endpoint, {
    headers: { Authorization: 'Bearer ' + key },
    handshakeTimeout: 4000,
    maxPayload: 2500000,
  })
  // This short session makes one command at a time. Ignore unsolicited
  // page events. Reject on disconnect instead of waiting for the job cutoff.
  let sequence = 0,
    pending
  const fail = () => pending?.reject(Error('String session ended'))
  socket.on('error', fail)
  socket.on('close', fail)
  socket.on('message', (raw) => {
    let reply
    try {
      reply = JSON.parse(raw.toString())
    } catch {
      return fail()
    }
    if (!pending || reply.id !== sequence) return
    if (reply.error || reply.result?.exceptionDetails) return fail()
    pending.resolve(reply.result)
  })
  function command(method, params = {}, sessionId) {
    signal.throwIfAborted()
    return new Promise((resolve, reject) => {
      pending = { resolve, reject }
      socket.send(JSON.stringify({ id: ++sequence, method, params, sessionId }))
    })
  }
  signal.addEventListener('abort', fail, { once: true })
  try {
    await once(socket, 'open', { signal })
    const { targetInfos } = await command('Target.getTargets')
    const target = targetInfos.find((t) => t.type === 'page' && t.url === 'about:blank')
    if (!target) return
    const { sessionId } = await command('Target.attachToTarget', { targetId: target.targetId, flatten: true })
    const page = (method, params) => command(method, params, sessionId)
    await page('Network.enable')
    await page('Network.setBlockedURLs', { urls: ['*resy.com*', '*opentable.com*', '*sevenrooms.com*'] })
    const nav = await page('Page.navigate', { url: pages.pep })
    if (nav.errorText) return
    const evaluate = async (expression) =>
      (await page('Runtime.evaluate', { expression, returnByValue: true })).result.value
    const exact = 'location.href === ' + JSON.stringify(pages.pep)
    const click = `(() => {
      if (!(${exact}) || document.readyState === 'loading') return false
      const tab = document.querySelector('${tab}')
      if (!tab || tab.closest('form') || tab.hasAttribute('onclick') ||
          !/^#[-a-zA-Z0-9_]*$/.test(tab.getAttribute('href') || '#') ||
          tab.textContent.trim() !== 'Dinner Prix-Fixe' || !tab.getClientRects().length) return false
      tab.click()
      return true
    })()`
    while (!(await evaluate(click))) await pause(150, undefined, { signal })
    const read = `(() => {
      const panel = document.querySelector('${pane}.w--tab-active')
      if (${exact} && panel?.getClientRects().length && panel.innerText.length < 40000)
        return panel.innerHTML.slice(0,120000)
    })()`
    for (let i = 0; i < 12; i++) {
      const html = await evaluate(read)
      if (html) return html
      await pause(150, undefined, { signal })
    }
  } finally {
    signal.removeEventListener('abort', fail)
    socket.terminate()
  }
}
