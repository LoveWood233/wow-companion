import type { DshPetPack } from '../../shared/dsh-pet'

import { petAnimationFile } from '../../shared/dsh-pet'

/** Uses the source DSH pool rule: avoid consecutive repeats unless a pool contains only one animation. */
export function pickPetAnimation(pool: readonly string[], current = '', roll = Math.random()): string | undefined {
  const alternatives = pool.filter(name => name !== current)
  const choices = alternatives.length ? alternatives : pool
  return choices[Math.min(choices.length - 1, Math.max(0, Math.floor(roll * choices.length)))]
}

/** Imported pack files resolve only under the validated resource root, including nested animation folders. */
export function petAnimationUrl(pack: DshPetPack, name: string, documentBase: string): string {
  const file = petAnimationFile(pack, name)
  if (!file)
    throw new Error('Animation is not part of this pet pack')
  const relative = file.split('/').map(segment => encodeURIComponent(segment)).join('/')
  return new URL(relative, new URL(`${pack.baseUrl.replace(/\/$/, '')}/`, documentBase)).href
}

/** Read the full clip while the main process still serves this pack revision. */
export async function loadPetAnimation(pack: DshPetPack, name: string, signal: AbortSignal) {
  const response = await fetch(petAnimationUrl(pack, name, document.baseURI), { signal })
  if (!response.ok)
    throw new Error('Pet animation could not be loaded')
  const media = await response.blob()
  if (media.size === 0 || media.size > 64 * 1024 * 1024)
    throw new Error('Invalid pet animation size')
  return media
}

/** Random actions use eligible weighted categories and avoid a repeat whenever the full pool offers another action. */
export function randomCategoryAnimation(pack: DshPetPack, current: string, facing: 'left' | 'right', roll = Math.random()): string {
  const eligible = pack.animations.categories.filter(category => category.weight > 0 && (!category.noMirror || facing !== 'right'))
  const hasAlternative = eligible.some(category => category.actions.some(name => name !== current))
  const categories = eligible.map(category => ({
    weight: category.weight,
    actions: hasAlternative ? category.actions.filter(name => name !== current) : category.actions,
  })).filter(category => category.actions.length > 0)
  const weight = categories.reduce((sum, category) => sum + category.weight, 0)
  if (weight === 0)
    return pickPetAnimation(pack.animations.idle, current)!
  let remaining = Math.min(1, Math.max(0, roll)) * weight
  for (const category of categories) {
    remaining -= category.weight
    if (remaining < 0)
      return pickPetAnimation(category.actions, current)!
  }
  return pickPetAnimation(categories.at(-1)!.actions, current)!
}

/** Fixed desktop pets retain DSH idle, turn and weighted action pools. Walking clips remain available for explicit playback. */
export function nextPetAnimation(pack: DshPetPack, current: string, facing: 'left' | 'right', roll = Math.random()): { name: string, turn: boolean } {
  const idleWeight = pack.animationWeights?.idle ?? 10
  const turnWeight = pack.animations.turn.length ? (pack.animationWeights?.turn ?? 5) : 0
  const choice = roll * 100
  if (choice < idleWeight)
    return { name: pickPetAnimation(pack.animations.idle, current)!, turn: false }
  if (choice < idleWeight + turnWeight)
    return { name: pickPetAnimation(pack.animations.turn, current)!, turn: true }
  const actionRoll = (choice - idleWeight - turnWeight) / Math.max(1, 100 - idleWeight - turnWeight)
  return { name: randomCategoryAnimation(pack, current, facing, actionRoll), turn: false }
}

/** Working and talking states use the pack's event pools. Missing event media uses a declared idle clip. */
export function petStatusAnimation(pack: DshPetPack, status: 'thinking' | 'speaking', current = ''): string {
  const events = pack.animations.events
  const slot = status === 'thinking' ? events?.workStatus : events?.whisper
  const pool = slot === undefined ? pack.animations.idle : typeof slot === 'string' ? [slot] : slot.flat()
  return pickPetAnimation(pool, current) ?? pack.animations.idle[0]!
}
