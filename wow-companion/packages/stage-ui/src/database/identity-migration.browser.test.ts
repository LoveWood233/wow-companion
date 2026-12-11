import localforage from 'localforage'
import indexedDbDriver from 'unstorage/drivers/indexedb'

import { beforeEach, describe, expect, it } from 'vitest'

import { migrateBrowserIdentity } from './identity-migration'

const previousBrand = 'airi'
const completionKey = 'wow-companion/identity-migration/v1'

async function mediaStore(name: string, storeName: string) {
  const store = localforage.createInstance({ name, storeName })
  await store.ready()
  return store
}

describe('saved browser identity migration', () => {
  beforeEach(async () => {
    localStorage.clear()
    const records = indexedDbDriver({})
    await records.clear!('', {})
    for (const brand of [previousBrand, 'wow-companion']) {
      for (const [suffix, stores] of [['chat-assets', ['assets']], ['stickers', ['entries', 'images']]] as const) {
        for (const name of stores)
          await (await mediaStore(`${brand}-${suffix}`, name)).clear()
      }
    }
  })

  it('migrates card keys and extension fields without changing prompts or credentials', async () => {
    const cards = [['hero', {
      description: 'Keep airi in this user prompt',
      extensions: {
        [previousBrand]: { modules: { speech: { provider: 'private-airi-key' } }, avatarModels: [] },
        unrelated: { name: 'airi' },
      },
    }]]
    localStorage.setItem(`${previousBrand}-cards`, JSON.stringify(cards))
    localStorage.setItem('provider-token', 'private-airi-key')
    localStorage.setItem('settings/avatar', JSON.stringify(`${previousBrand}-model://imported/model.zip`))

    await migrateBrowserIdentity()

    const migrated = JSON.parse(localStorage.getItem('wow-companion-cards')!)
    expect(migrated[0][1].description).toBe('Keep airi in this user prompt')
    expect(migrated[0][1].extensions.wowCompanion.modules.speech.provider).toBe('private-airi-key')
    expect(migrated[0][1].extensions[previousBrand]).toBeUndefined()
    expect(migrated[0][1].extensions.unrelated.name).toBe('airi')
    expect(localStorage.getItem(`${previousBrand}-cards`)).toBe(JSON.stringify(cards))
    expect(localStorage.getItem('provider-token')).toBe('private-airi-key')
    expect(localStorage.getItem('settings/avatar')).toBe('"wow-companion-model://imported/model.zip"')
  })

  it('copies indexed records and rewrites character sync field pointers', async () => {
    const previous = indexedDbDriver({ base: `${previousBrand}-local` })
    const current = indexedDbDriver({ base: 'wow-companion-local' })
    const queue = indexedDbDriver({ base: `${previousBrand}-sync-queue` })
    const currentQueue = indexedDbDriver({ base: 'wow-companion-sync-queue' })
    await previous.setItemRaw!('chat:sessions:one', { messages: [{ content: 'Unchanged airi message' }] }, {})
    await queue.setItemRaw!('document', { fields: { [`/extensions/${previousBrand}/modules/speech`]: { provider: 'one' } } }, {})

    await migrateBrowserIdentity()

    expect(await current.getItemRaw!('chat:sessions:one', {})).toEqual({ messages: [{ content: 'Unchanged airi message' }] })
    expect(await previous.getItemRaw!('chat:sessions:one', {})).toEqual({ messages: [{ content: 'Unchanged airi message' }] })
    expect(await currentQueue.getItemRaw!('document', {})).toEqual({ fields: { '/extensions/wowCompanion/modules/speech': { provider: 'one' } } })
  })

  it('preserves blob bytes and ownership when copying chat media and sticker databases', async () => {
    const previousAssets = await mediaStore(`${previousBrand}-chat-assets`, 'assets')
    const previousImages = await mediaStore(`${previousBrand}-stickers`, 'images')
    const previousEntries = await mediaStore(`${previousBrand}-stickers`, 'entries')
    const artwork = new Blob([new Uint8Array([0, 255, 42])], { type: 'image/png' })
    await previousAssets.setItem('asset', { blob: artwork, mimeType: 'image/png', owners: ['session'] })
    await previousImages.setItem('sticker-image', artwork)
    await previousEntries.setItem('sticker', { id: 'sticker', name: 'My airi sticker' })

    await migrateBrowserIdentity()

    const asset = await (await mediaStore('wow-companion-chat-assets', 'assets')).getItem<{ blob: Blob, owners: string[] }>('asset')
    const image = await (await mediaStore('wow-companion-stickers', 'images')).getItem<Blob>('sticker-image')
    expect(new Uint8Array(await asset!.blob.arrayBuffer())).toEqual(new Uint8Array([0, 255, 42]))
    expect(asset!.owners).toEqual(['session'])
    expect(image!.type).toBe('image/png')
    expect(await (await mediaStore('wow-companion-stickers', 'entries')).getItem('sticker')).toEqual({ id: 'sticker', name: 'My airi sticker' })
    expect(await previousEntries.getItem('sticker')).toEqual({ id: 'sticker', name: 'My airi sticker' })
  })

  it('serializes concurrent windows, preserves new records, and safely retries before completion', async () => {
    localStorage.setItem(`${previousBrand}-cards`, 'old')
    localStorage.setItem('wow-companion-cards', 'current')
    const previous = indexedDbDriver({ base: `${previousBrand}-local` })
    const current = indexedDbDriver({ base: 'wow-companion-local' })
    await previous.setItemRaw!('entry', { version: 'old' }, {})
    await current.setItemRaw!('entry', { version: 'current' }, {})

    await Promise.all([migrateBrowserIdentity(), migrateBrowserIdentity()])
    expect(localStorage.getItem('wow-companion-cards')).toBe('current')
    expect(await current.getItemRaw!('entry', {})).toEqual({ version: 'current' })
    expect(localStorage.getItem(completionKey)).toBe('1')

    localStorage.removeItem(completionKey)
    await migrateBrowserIdentity()
    expect(await current.getItemRaw!('entry', {})).toEqual({ version: 'current' })
    expect(localStorage.getItem('wow-companion-cards')).toBe('current')
  })
})
