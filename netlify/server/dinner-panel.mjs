import { countString } from './string-usage.mjs'
// Read-only disclosures on restaurant-owned pages. Never follow the
// booking widget or accept a selector, script or navigation URL from a diner.
import WebSocket from 'ws'
import { once } from 'node:events'
import { setTimeout as pause } from 'node:timers/promises'
import { pages } from './terms.mjs'
import { venuePage } from '../../web/menu-link.js'

const endpoint = 'wss://browser.usestring.ai/v1/connect?timeout=30s'
const tab = 'a.w-tab-link[data-w-tab="rw-dinner-prix-fixe"]'
const pane = '.w-tab-pane[data-w-tab="rw-dinner-prix-fixe"]'
export function hiddenDinnerPanel($) {
  return $(tab).length === 1 && !$(pane).hasClass('w--tab-active')
}

async function browserPanel(url, signal, Socket, read) {
  if (venuePage(url) !== url) return
  signal = AbortSignal.any([signal, AbortSignal.timeout(8500)])
  signal.throwIfAborted()
  const key = process.env.STRING_API_KEY?.trim()
  if (!key) return
  countString('browserSession')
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
    const nav = await page('Page.navigate', { url })
    if (nav.errorText) return
    const evaluate = async (expression) =>
      (await page('Runtime.evaluate', { expression, returnByValue: true })).result.value
    const exact = 'location.href === ' + JSON.stringify(url)
    return await read(evaluate, exact, signal)
  } finally {
    signal.removeEventListener('abort', fail)
    socket.terminate()
  }
}

export async function readDinnerPanel(signal, Socket = WebSocket) {
  return browserPanel(pages.pep, signal, Socket, async (evaluate, exact, signal) => {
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
  })
}

// This fixed browser function only activates native disclosure buttons and
// tabs. It never reads field values, submits a form or follows an anchor.
function disclosure(label, activate) {
  if (document.readyState === 'loading') return
  const buttons = [...document.querySelectorAll('button[aria-controls]')].filter(
    (button) =>
      button.textContent.trim() === label &&
      button.getClientRects().length &&
      !button.closest('a,form,[contenteditable]') &&
      !button.form &&
      !button.hasAttribute('onclick') &&
      !button.hasAttribute('formaction') &&
      !button.disabled,
  )
  if (buttons.length !== 1) return
  const button = buttons[0]
  const expanded = button.getAttribute(
    button.getAttribute('role') === 'tab' ? 'aria-selected' : 'aria-expanded',
  )
  if (activate && expanded === 'false') {
    button.click()
    return true
  }
  const panel = document.getElementById(button.getAttribute('aria-controls'))
  if (
    expanded !== 'true' ||
    !panel?.getClientRects().length ||
    panel.closest('form,[hidden],[aria-hidden=true]') ||
    panel.querySelector('input,form,textarea,select,iframe')
  )
    return
  return panel.innerText.trim().slice(0, 3500)
}

export async function readPolicyPanels(url, labels, signal, Socket = WebSocket) {
  return browserPanel(url, signal, Socket, async (evaluate, exact, signal) => {
    const answers = []
    for (const label of labels.slice(0, 4)) {
      if (
        label.length > 160 ||
        !/\b(?:groups?|parties|reservations?|guests?|prix fixe|minimum spend)\b/i.test(label) ||
        /^(?:book|reserve|buy|pay|order|submit|request)\b/i.test(label)
      )
        continue
      const action = (activate) =>
        evaluate(
          '(' +
            exact +
            ') && (' +
            disclosure.toString() +
            ')(' +
            JSON.stringify(label) +
            ',' +
            activate +
            ')',
        )
      for (let i = 0; i < 15; i++) {
        const answer = await action(i === 0 || i === 7)
        if (typeof answer === 'string' && answer.trim()) {
          answers.push({ label, answer })
          break
        }
        await pause(125, undefined, { signal })
      }
    }
    return answers
  })
}
