import type { InferOutput } from 'valibot'

import { array, boolean, check, literal, maxLength, maxValue, minLength, minValue, number, optional, pipe, record, regex, strictObject, string, union } from 'valibot'

/** Media stays inside its pack. The native library assigns roots after validation. */
export const dshPetFileSchema = pipe(string(), minLength(1), maxLength(512), check(value => value.endsWith('.webm')
  && !value.startsWith('/') && !/[\\%:?#\u0000-\u001F]/.test(value)
  && value.split('/').every(part => part !== '' && part !== '.' && part !== '..' && part.length <= 255), 'Invalid animation file'))
const animationName = pipe(string(), minLength(1), maxLength(507), check(value => !/\.(?:webm|mp4|webp)$/.test(value)
  && !value.startsWith('/') && !/[\\%:?#\u0000-\u001F]/.test(value)
  && value.split('/').every(part => part !== '' && part !== '.' && part !== '..' && part.length <= 250), 'Invalid animation name'))
const names = pipe(array(animationName), maxLength(512))
const requiredNames = pipe(array(animationName), minLength(1), maxLength(512))
const weight = pipe(number(), minValue(0), maxValue(100))

/** DSH animation names omit the media extension. Sleep sequences retain their matching three stages. */
export const dshPetAnimationsSchema = strictObject({
  idle: requiredNames,
  turn: names,
  drag: names,
  clicks: names,
  categories: pipe(array(strictObject({ id: pipe(string(), minLength(1), maxLength(80)), weight, noMirror: optional(boolean()), actions: requiredNames })), maxLength(100)),
  sleep: optional(pipe(array(strictObject({ start: requiredNames, loop: requiredNames, end: requiredNames })), maxLength(20))),
  events: optional(record(pipe(string(), minLength(1), maxLength(80)), pipe(array(union([animationName, requiredNames])), maxLength(100)))),
  moves: optional(strictObject({ default: record(string(), number()), actions: pipe(array(strictObject({ name: animationName, params: optional(record(string(), number())) })), maxLength(100)) })),
  baifan: optional(names),
})

const manifestEntries = {
  version: literal(1),
  id: pipe(string(), minLength(1), maxLength(80), regex(/^[\w-]+$/)),
  name: pipe(string(), minLength(1), maxLength(80)),
  files: pipe(array(dshPetFileSchema), minLength(1), maxLength(512), check(files => new Set(files.map(file => file.toLowerCase())).size === files.length, 'Duplicate animation files')),
  animations: dshPetAnimationsSchema,
  animationWeights: optional(strictObject({ idle: weight, turn: weight, move: weight })),
}

/** Resolves a declared action to its media file. Only WebM files belong to a class pack. */
export function petAnimationFile(pack: { files: readonly string[] }, name: string): string | undefined {
  return pack.files.find(file => file === `${name}.webm`)
}

function referencedFiles(value: { animations: InferOutput<typeof dshPetAnimationsSchema>, files: string[] }) {
  const animations = value.animations
  const names = [...animations.idle, ...animations.turn, ...animations.drag, ...animations.clicks, ...animations.categories.flatMap(category => category.actions), ...(animations.sleep?.flatMap(set => [...set.start, ...set.loop, ...set.end]) ?? []), ...Object.values(animations.events ?? {}).flatMap(slots => slots.flat()), ...(animations.moves?.actions.map(action => action.name) ?? []), ...(animations.baifan ?? [])]
  return names.every(name => petAnimationFile(value, name) !== undefined)
}

/** A pack manifest contains media configuration. It cannot carry chat settings, scripts, credentials or network endpoints. */
export const dshPetManifestSchema = pipe(strictObject(manifestEntries), check(value => referencedFiles(value), 'Missing referenced animation file'))
export type DshPetManifest = InferOutput<typeof dshPetManifestSchema>

/** The native library serves the observed revision for each class. */
export const dshPetBaseUrlSchema = pipe(string(), regex(/^dsh-pet:\/\/classes\/(?:warrior|hunter|mage|rogue|paladin|warlock|priest|druid|shaman|deathknight|monk|demonhunter|evoker)\/[0-9a-f]{64}\/?$/, 'Invalid pet resource root'))
export const dshPetPackSchema = pipe(strictObject({ ...manifestEntries, baseUrl: dshPetBaseUrlSchema }), check(value => referencedFiles(value), 'Missing referenced animation file'))
export type DshPetPack = InferOutput<typeof dshPetPackSchema>

/** Animation pools use the same metadata on the main stage and the settings preview. */
export type DshPetAnimations = InferOutput<typeof dshPetAnimationsSchema>

/** An omitted flag means that the current player's state could not be observed. */
export interface DshPetGameActivity {
  identity: string
  afk?: boolean
  campfire?: boolean
}
