// Only the two devices know the code. Separate lookup and decryption keys.
const encoder = new TextEncoder()
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
async function keys(input) {
  const code = input.toUpperCase().replace(/[\s-]/g, '')
  if (code.length !== 16 || [...code].some((c) => !alphabet.includes(c)))
    throw Error('Enter the 16 characters shown on your laptop.')
  const digest = async (purpose) =>
    new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(purpose + code)))
  const handle = Array.from(await digest('picks-lookup:'), (x) =>
    x.toString(16).padStart(2, '0'),
  ).join('')
  const key = await crypto.subtle.importKey(
    'raw',
    await digest('picks-decrypt:'),
    'AES-GCM',
    false,
    ['encrypt', 'decrypt'],
  )
  return { handle, key }
}
async function seal(profile) {
  const code = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => alphabet[n % 32]).join(
    '',
  )
  const { handle, key } = await keys(code)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoder.encode(JSON.stringify(profile)),
  )
  const box = btoa(String.fromCharCode(...iv, ...new Uint8Array(data)))
  return { code, handle, box }
}
async function unseal(input, take) {
  const { handle, key } = await keys(input)
  const bytes = Uint8Array.from(atob(await take(handle)), (c) => c.charCodeAt(0))
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.slice(0, 12) },
    key,
    bytes.slice(12),
  )
  return JSON.parse(new TextDecoder().decode(plain))
}

export { seal, unseal }
