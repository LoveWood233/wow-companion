import type { DshPetManifest } from '../../../shared/dsh-pet'
import type { DshPetClassSelection } from '../../../shared/wow-class-pets'
import type { ClassAnimationFile } from './dsh-pet-webm'

import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { lstat, open, realpath } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'

import { parse } from 'valibot'

import { dshPetPackSchema } from '../../../shared/dsh-pet'
import { wowClassPetDefinitions } from '../../../shared/wow-class-pets'
import { isClassWebm } from './dsh-pet-webm'

interface ClassAssetPaths {
  appPath: string
  resourcesPath: string
  executablePath: string
}

interface ClassAnimationPack {
  revision: string
  className: string
  files: Map<string, ClassAnimationFile>
}

async function isRegularDirectory(path: string) {
  const info = await lstat(path).catch(() => undefined)
  return !!info?.isDirectory() && !info.isSymbolicLink() && relative(path, await realpath(path)) === ''
}

async function animationFile(path: string): Promise<ClassAnimationFile | undefined> {
  const info = await lstat(path)
  if (!info.isFile() || info.isSymbolicLink() || relative(path, await realpath(path)) !== '')
    return
  const handle = await open(path, 'r')
  try {
    // Metadata precedes the video frames in the files built by our encoder.
    const header = Buffer.alloc(Math.min(4096, info.size))
    const { bytesRead } = await handle.read(header, 0, header.length, 0)
    if (bytesRead !== header.length || !isClassWebm(header, info.size))
      return
    return { path, size: info.size, modifiedAt: info.mtimeMs }
  }
  finally {
    await handle.close()
  }
}

/** Only the selected class publishes playable files. A new selection replaces the previous allowlist. */
export class DshPetClassAssets {
  private active?: ClassAnimationPack

  constructor(private readonly paths: ClassAssetPaths, private readonly manifest: DshPetManifest) {}

  async select(classToken: DshPetClassSelection['classToken']) {
    const definition = wowClassPetDefinitions.find(entry => entry.token === classToken)!
    const root = await this.assetRoot()
    if (this.active?.className !== definition.directory)
      this.active = undefined
    if (!await isRegularDirectory(root)) {
      this.active = undefined
      return null
    }
    // Official exports use the class's localized name. The English token directory is also supported.
    for (const name of [definition.name, definition.directory]) {
      const directory = join(root, name)
      if (!await isRegularDirectory(directory))
        continue
      const files = new Map<string, ClassAnimationFile>()
      for (const file of this.manifest.files) {
        const source = await animationFile(join(directory, file)).catch(() => undefined)
        if (!source)
          break
        files.set(file, source)
      }
      if (files.size !== this.manifest.files.length)
        continue
      const revision = createHash('sha256').update(JSON.stringify([...files])).digest('hex')
      const pack = parse(dshPetPackSchema, {
        ...this.manifest,
        id: `wow-class-${definition.directory}`,
        name: definition.name,
        baseUrl: `dsh-pet://classes/${definition.directory}/${revision}`,
      })
      this.active = { revision, className: definition.directory, files }
      return pack
    }
    this.active = undefined
    return null
  }

  async resolveAsset(className: string, revision: string, file: string) {
    const active = this.active
    const source = active?.className === className && active.revision === revision && active.files.get(file)
    if (!source)
      throw new Error('Unknown class animation')
    const current = await lstat(source.path)
    if (!current.isFile() || current.isSymbolicLink() || current.size !== source.size || current.mtimeMs !== source.modifiedAt
      || relative(source.path, await realpath(source.path)) !== '') {
      throw new Error('Class animation changed during playback')
    }
    return source
  }

  private async assetRoot() {
    for (const start of [this.paths.appPath, dirname(this.paths.executablePath)]) {
      let directory = resolve(start)
      while (true) {
        if (await isRegularDirectory(join(directory, 'WOWAddons')) && await isRegularDirectory(join(directory, 'wow-companion', 'apps', 'stage-tamagotchi')))
          return join(directory, 'assets', 'video-webm')
        const parent = dirname(directory)
        if (parent === directory)
          break
        directory = parent
      }
    }
    return join(this.paths.resourcesPath, 'wow-class-videos-webm')
  }
}
