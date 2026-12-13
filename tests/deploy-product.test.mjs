import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

// Run from the unlinked tests directory so even a confirmed invocation cannot publish.
const cwd = fileURLToPath(new URL('.', import.meta.url))
const run = (...args) => spawnSync(process.execPath, ['../scripts/deploy-product.mjs', ...args],
  { cwd, encoding: 'utf8', env: { PATH: '' } })

test('production requires a single explicit confirmation before reading site settings', () => {
  for (const args of [[], ['--prod'], ['--confirm-production', '--preview']]) {
    const result = run(...args)
    assert.equal(result.status, 1)
    assert.match(result.stderr, /Production deployment blocked/)
  }
  const confirmed = run('--confirm-production')
  assert.equal(confirmed.status, 1)
  assert.match(confirmed.stderr, /ENOENT.*\.netlify\/state\.json/)
})
