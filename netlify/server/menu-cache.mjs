import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { getStore } from '@netlify/blobs'

// Separate from account and meal records. Keys are hashes, and values contain
// public menu fields, source URLs and timestamps. Failed writes keep the old file.
export function menuStore(cloud, directory = '.data/menus') {
  const key = (id) => createHash('sha256').update(id).digest('hex')
  return {
    async read(id) {
      if (cloud) return getStore('venue-menus-v1').get(key(id), { type: 'json' })
      return JSON.parse(await readFile(directory + '/' + key(id), 'utf8'))
    },
    async write(id, menu) {
      if (cloud) return getStore('venue-menus-v1').setJSON(key(id), menu)
      await mkdir(directory, { recursive: true })
      const file = directory + '/' + key(id)
      const temp = file + '.' + randomUUID()
      await writeFile(temp, JSON.stringify(menu))
      await rename(temp, file)
    },
  }
}
