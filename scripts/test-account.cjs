// Use a fresh account for each isolated browser context.
const { randomBytes } = require('node:crypto')
module.exports = async function signup(page, name) {
  const email = 'test-' + randomBytes(8).toString('hex') + '@example.com'
  const password = randomBytes(18).toString('hex')
  const form = page.locator('#credentials')
  await form.waitFor()
  require('node:assert/strict').deepEqual(await form.locator('input').evaluateAll(els => els.map(el => el.type)), ['email','password'])
  await form.locator('[name=email]').fill(email)
  await page.locator('[name=password]').fill(password)
  const response = form.page().waitForResponse(r => r.url().endsWith('/api') && r.request().postDataJSON()?.action === 'signup')
  await page.locator('[data-a=authenticate]').click()
  const {account} = await (await response).json()
  const username = account.username
  if (name) {
    const profile = await form.page().request.post(new URL('/api',form.page().url()).href, {data:{action:'profile',username,name}})
    require('node:assert/strict').ok(profile.ok())
  }
  await page.locator('#credentials').waitFor({ state: 'detached' })
  return { username, email, password }
}
