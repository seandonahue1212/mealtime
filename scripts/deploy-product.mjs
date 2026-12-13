// npm run deploy:product -- --confirm-production, from a linked checkout with .env and Netlify CLI 27.29+.
// Only the deployed server receives the credentials. Keep .env, local data,
// screenshots and uncommitted presentation edits out of the build directory.
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseEnv } from 'node:util'

if (process.argv.length !== 3 || process.argv[2] !== '--confirm-production') {
  console.error('Production deployment blocked. Keep changes local with npm start. Only pass --confirm-production for an explicitly requested production release.')
  process.exit(1)
}

const site = '7220e2c6-9848-454d-af03-89dde3558a31'
if (JSON.parse(readFileSync('.netlify/state.json', 'utf8')).siteId !== site)
  throw Error('Link this checkout to mealtime-supper first.')
// Resolve the pinned CLI only after the release is explicitly confirmed.
const cli = realpathSync(execFileSync('npm',
  ['exec', '--yes', '--package=netlify-cli@27.29.0', '--', 'which', 'netlify'],
  {encoding:'utf8'}).trim())
const vars = parseEnv(readFileSync('.env', 'utf8'))
const keys = ['BILT_CLIENT_ID', 'BILT_CLIENT_SECRET', 'STRING_API_KEY', 'MEAL_RECOVERY_KEY']
if (!/^[a-f0-9]{64}$/i.test(vars.MEAL_RECOVERY_KEY || ''))
  throw Error('MEAL_RECOVERY_KEY must be a 32-byte hex secret.')
for (const name of keys) {
  if (!vars[name]?.trim()) throw Error('Missing ' + name)
  delete process.env[name]
}
for (const name of ['BILT_WEBHOOK_PUBLIC_KEY','BILT_MCP_UNTIL']) {
  if (vars[name]?.trim()) keys.push(name)
  delete process.env[name]
}
const dir = mkdtempSync(join(tmpdir(), 'mealtime-product-'))
process.on('exit', () => rmSync(dir, {recursive:true, force:true}))
// Deploy the app and presentation from one revision. Never include .data or .env.
for (const path of ['node_modules', '.netlify/state.json'])
  cpSync(path, join(dir, path), { recursive:true, verbatimSymlinks:true })
const revision = execFileSync('git', ['rev-parse','--short','HEAD'], {encoding:'utf8'}).trim()
const archive = execFileSync('git', ['archive','HEAD','netlify','netlify.toml','scripts',
  'package.json','package-lock.json','web','output/index.html','output/slides',
  'output/pdf/Mealtime.pdf','output/Mealtime-Dec13.mp4','output/Mealtime-pitch.pdf',
  'output/Mealtime-Dec13-read-along.html','output/pdf/Mealtime-Dec13-voiceover.pdf'],
  {maxBuffer:128 * 1024 * 1024})
execFileSync('tar', ['-xf', '-', '-C', dir], {input:archive})
process.chdir(dir)
execFileSync(process.execPath, ['scripts/pack.mjs'], {stdio:'inherit'})
process.env.NETLIFY_CLI_TELEMETRY_DISABLED = '1'
// Pass deploy-only flags in process memory so no keys appear in shell history or ps.
for (const stream of [process.stdout, process.stderr]) {
  const write = stream.write.bind(stream)
  stream.write = (chunk, ...rest) =>
    write(keys.reduce((s, k) => s.replaceAll(vars[k], '[redacted]'), String(chunk)), ...rest)
}
process.argv.splice(1, process.argv.length, cli, 'deploy', '--site', site, '--prod',
  '--context', 'production', '--message', 'Mealtime ' + revision,
  '--env', 'MEAL_REVISION=' + revision,
  '--env', 'BILT_MCP_ENABLED=true',
  ...keys.flatMap(k => ['--secret-env', k + '=' + vars[k]]))
await import(cli)
