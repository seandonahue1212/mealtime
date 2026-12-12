// Use a fresh account for each isolated browser context.
const { randomBytes } = require('node:crypto')
module.exports = async function signup(page, name) {
  const username = 'test-' + randomBytes(8).toString('hex')
  const password = randomBytes(18).toString('hex')
  await page.locator('#credentials [name=display]').fill(name)
  await page.locator('[name=username]').fill(username)
  await page.locator('[name=password]').fill(password)
  await page.locator('[data-a=authenticate]').click()
  await page.locator('#credentials').waitFor({ state: 'detached' })
  return { username, password }
}
