import type { DshPetPack } from '../../../shared/dsh-pet'
import type { DshPetConfigure, DshPetLibraryState } from '../../../shared/dsh-pet-library'
import type { DshPetClassSelection } from '../../../shared/wow-class-pets'

import { randomUUID } from 'node:crypto'
import { lstat, mkdir, open, readFile, rename, unlink } from 'node:fs/promises'
import { join } from 'node:path'

import { fallback, object, optional, parse, safeParse } from 'valibot'

import { dshPetConfigureSchema } from '../../../shared/dsh-pet-library'
import { dshPetClassSelectionSchema } from '../../../shared/wow-class-pets'

type ClassToken = DshPetClassSelection['classToken']
interface PetSettings {
  scale: number
  lastClassToken?: ClassToken
}

// A former manual pack selection carries no information about the logged-in character.
const settingsSchema = object({
  scale: fallback(dshPetConfigureSchema.entries.scale, 1),
  lastClassToken: fallback(optional(dshPetClassSelectionSchema.entries.classToken), undefined),
})

/** The main process serializes login observations and scale edits in one settings file. */
export class DshPetLibrary {
  private queue = Promise.resolve()
  private settings?: PetSettings

  constructor(
    private readonly directory: string,
    private readonly classPack: (token: ClassToken) => Promise<DshPetPack | null>,
  ) {}

  read() {
    return this.exclusive(async () => this.snapshot(await this.loadSettings()))
  }

  configure(input: DshPetConfigure) {
    const request = parse(dshPetConfigureSchema, input)
    return this.update(request)
  }

  selectClass(input: DshPetClassSelection) {
    const { classToken } = parse(dshPetClassSelectionSchema, input)
    return this.update({ lastClassToken: classToken })
  }

  private update(change: Partial<PetSettings>) {
    return this.exclusive(async () => {
      const previous = await this.loadSettings()
      const settings = { ...previous, ...change }
      if (settings.scale !== previous.scale || settings.lastClassToken !== previous.lastClassToken) {
        await this.persistSettings(settings)
        this.settings = settings
      }
      return this.snapshot(settings)
    })
  }

  private async snapshot(settings: PetSettings): Promise<DshPetLibraryState> {
    const token = settings.lastClassToken ?? 'WARRIOR'
    const pack = await this.classPack(token)
    return { selectedId: `wow-class-${token.toLowerCase()}`, scale: settings.scale, packs: pack ? [pack] : [] }
  }

  private async loadSettings(): Promise<PetSettings> {
    if (this.settings)
      return this.settings
    const file = join(this.directory, 'settings.json')
    try {
      const info = await lstat(file)
      if (!info.isFile() || info.isSymbolicLink() || info.size > 8192)
        throw new Error('Invalid animation settings file')
      const saved = safeParse(settingsSchema, JSON.parse(await readFile(file, 'utf8')))
      this.settings = saved.success ? saved.output : { scale: 1 }
    }
    catch (error) {
      const missing = error instanceof Error && 'code' in error && error.code === 'ENOENT'
      if (!(error instanceof SyntaxError) && !missing)
        throw error
      this.settings = { scale: 1 }
    }
    return this.settings
  }

  private async persistSettings(settings: PetSettings) {
    await mkdir(this.directory, { recursive: true })
    const file = join(this.directory, 'settings.json')
    const temporary = `${file}.${randomUUID()}.tmp`
    try {
      const handle = await open(temporary, 'wx', 0o600)
      try {
        await handle.writeFile(JSON.stringify(settings), 'utf8')
        await handle.sync()
      }
      finally {
        await handle.close()
      }
      await rename(temporary, file)
    }
    finally {
      await unlink(temporary).catch(() => {})
    }
  }

  private exclusive<T>(operation: () => Promise<T>) {
    const result = this.queue.then(operation)
    this.queue = result.then(() => {}, () => {})
    return result
  }
}
