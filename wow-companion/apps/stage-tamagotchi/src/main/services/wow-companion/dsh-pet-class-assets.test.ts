import type { DshPetManifest } from '../../../shared/dsh-pet'

import { Buffer } from 'node:buffer'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { DshPetClassAssets } from './dsh-pet-class-assets'
import { serveClassWebm } from './dsh-pet-webm'

const roots: string[] = []
const manifest: DshPetManifest = {
  version: 1,
  id: 'template',
  name: 'Actions',
  files: ['idle.webm', 'speech.webm'],
  animations: { idle: ['idle'], turn: [], drag: [], clicks: [], categories: [], events: { whisper: ['speech'] } },
}
// A 4×4 translucent red VP9 video with two frames.
const webm = Buffer.from('GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAIgEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHGTbuMU6uEElTDZ1OsggEmTbuMU6uEHFO7a1OsggIK7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmoCrXsYMPQkBNgIRMYXZmV0GETGF2ZkSJiEBpAAAAAAAAFlSua9uuAQAAAAAAAFLXgQFzxYgAAAAAAAAAAZyBACK1nIN1bmSIgQCGhVZfVlA5g4EBI+ODhAX14QDglLCBBLqBBJqBAlPAgQFVsIRVuYEBVe6BAewBAAAAAAAAAgAAElTDZ9Rzc9FjwItjxYgAAAAAAAAAAWfInEWjh0VOQ09ERVJEh49MYXZjIGxpYnZweC12cDlnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjAwLjIwMDAwMDAwMAAfQ7Z1QIXngQCgzaGqgQAAAIJJg0IAADAANgA4JBwYSgAAICAAEb///mfT///9kZ/////r5QAAdaGeppzugQGll4JJg0IAADAANgA4JBwYSgAAICAARuAAoLGhk4EAZACGAECSnABQAAADIAAAS0B1oZamlO6BAaWPhgBAkpwAUAAAAyAAAEtA+4GcHFO7a5G7j7OBALeK94EB8YIBf/CBAw==', 'base64')

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function fixture(installed = false) {
  const root = await mkdtemp(join(tmpdir(), 'wow-webm-classes-'))
  roots.push(root)
  const project = join(root, 'assets', 'video-webm')
  const resourcesPath = join(root, 'install', 'resources')
  const bundled = join(resourcesPath, 'wow-class-videos-webm')
  const appPath = installed ? join(resourcesPath, 'app.asar') : join(root, 'wow-companion', 'apps', 'stage-tamagotchi')
  if (!installed) {
    await mkdir(join(root, 'WOWAddons'))
    await mkdir(appPath, { recursive: true })
  }
  const assets = new DshPetClassAssets({ appPath, resourcesPath, executablePath: join(root, 'install', 'wow-companion.exe') }, manifest)
  return { assets, root, project, bundled }
}

async function writeClass(root: string, name: string) {
  const directory = join(root, name)
  await mkdir(directory, { recursive: true })
  for (const file of manifest.files)
    await writeFile(join(directory, file), webm)
  return directory
}

describe('native animated WebM class assets', () => {
  it('exposes exact class sources and invalidates the previous revision on a class switch', async () => {
    const { assets, project } = await fixture()
    const warrior = await writeClass(project, '战士')
    await writeClass(project, 'priest')
    const pack = await assets.select('WARRIOR')
    expect(pack).toMatchObject({ id: 'wow-class-warrior', name: '战士', files: manifest.files, animations: manifest.animations })
    const revision = pack!.baseUrl.split('/').at(-1)!
    expect(await assets.resolveAsset('warrior', revision, 'idle.webm')).toMatchObject({ path: join(warrior, 'idle.webm'), size: webm.length })
    await expect(assets.resolveAsset('warrior', revision, '../settings.json')).rejects.toThrow()
    await expect(assets.resolveAsset('warrior', revision, 'idle.mp4')).rejects.toThrow()
    expect((await assets.select('PRIEST'))?.id).toBe('wow-class-priest')
    await expect(assets.resolveAsset('warrior', revision, 'idle.webm')).rejects.toThrow()
  })

  it('never substitutes a bundled or old video set inside a checkout, even if its WebM folder is missing', async () => {
    const { assets, root, project, bundled } = await fixture()
    await writeClass(bundled, '战士')
    await writeClass(join(root, 'assets', 'video'), '战士')
    expect(await assets.select('WARRIOR')).toBeNull()
    await writeClass(project, '战士试产')
    expect(await assets.select('WARRIOR')).toBeNull()
  })

  it('supports an installed class bundle outside a checkout', async () => {
    const { assets, bundled } = await fixture(true)
    await writeClass(bundled, '法师')
    expect((await assets.select('MAGE'))?.files).toEqual(manifest.files)
  })

  it('rejects changed, truncated, opaque, wrong-codec and mislabeled files and recovers after the export completes', async () => {
    const { assets, project } = await fixture()
    const dir = await writeClass(project, '牧师')
    const file = join(dir, 'idle.webm')
    const revision = (await assets.select('PRIEST'))!.baseUrl.split('/').at(-1)!
    await writeFile(file, webm.subarray(0, webm.length - 4))
    await expect(assets.resolveAsset('priest', revision, 'idle.webm')).rejects.toThrow()
    expect(await assets.select('PRIEST')).toBeNull()
    const opaque = Buffer.from(webm)
    opaque[opaque.indexOf(Buffer.from([0x53, 0xC0, 0x81, 1])) + 3] = 0
    await writeFile(file, opaque)
    expect(await assets.select('PRIEST')).toBeNull()
    const vp8 = Buffer.from(webm)
    vp8.write('V_VP8', vp8.indexOf('V_VP9'))
    await writeFile(file, vp8)
    expect(await assets.select('PRIEST')).toBeNull()
    await writeFile(file, Buffer.alloc(webm.length))
    expect(await assets.select('PRIEST')).toBeNull()
    await writeFile(file, webm)
    expect((await assets.select('PRIEST'))?.id).toBe('wow-class-priest')
  })

  it('serves full videos, byte ranges, suffixes, HEAD and unsatisfiable ranges', async () => {
    const { assets, project } = await fixture()
    await writeClass(project, '战士')
    const pack = (await assets.select('WARRIOR'))!
    const revision = pack.baseUrl.split('/').at(-1)!
    const media = await assets.resolveAsset('warrior', revision, 'idle.webm')
    const url = `${pack.baseUrl}/idle.webm`
    const get = (headers: Record<string, string>) => serveClassWebm(media, new Request(url, { headers }))
    const head = await serveClassWebm(media, new Request(url, { method: 'HEAD' }))
    expect(head.status).toBe(200)
    expect(head.headers.get('Content-Length')).toBe(String(webm.length))
    expect(head.headers.get('Accept-Ranges')).toBe('bytes')
    expect(head.headers.get('Content-Type')).toBe('video/webm')
    expect(head.body).toBeNull()

    const middle = await get({ Range: 'bytes=5-13' })
    expect(middle.status).toBe(206)
    expect(middle.headers.get('Content-Range')).toBe(`bytes 5-13/${webm.length}`)
    expect(middle.headers.get('Content-Length')).toBe('9')
    expect(Buffer.from(await middle.arrayBuffer())).toEqual(webm.subarray(5, 14))
    const tail = await get({ 'Range': 'bytes=-12', 'If-Range': head.headers.get('Last-Modified')! })
    expect(tail.status).toBe(206)
    expect(Buffer.from(await tail.arrayBuffer())).toEqual(webm.subarray(-12))
    const partial = await get({ Range: `bytes=${webm.length - 1}-` })
    expect(partial.status).toBe(206)
    expect(Buffer.from(await partial.arrayBuffer())).toEqual(webm.subarray(-1))
    const stale = await get({ 'Range': 'bytes=5-13', 'If-Range': 'Thu, 01 Jan 1970 00:00:00 GMT' })
    expect(stale.status).toBe(200)
    expect(stale.headers.has('Content-Range')).toBe(false)
    expect(Buffer.from(await stale.arrayBuffer())).toEqual(webm)
    const outside = await get({ Range: `bytes=${webm.length}-` })
    expect(outside.status).toBe(416)
    expect(outside.headers.get('Content-Range')).toBe(`bytes */${webm.length}`)
    expect(outside.body).toBeNull()
  })

  it('rejects linked class directories', async () => {
    const { assets, project, root } = await fixture()
    await mkdir(project, { recursive: true })
    await symlink(await writeClass(root, 'outside'), join(project, '战士'), 'junction')
    expect(await assets.select('WARRIOR')).toBeNull()
  })
})
