import { parse, safeParse } from 'valibot'
import { describe, expect, it, vi } from 'vitest'

import manifest from '../../shared/dsh-pet-actions.json'

import { dshPetFileSchema, dshPetManifestSchema, dshPetPackSchema } from '../../shared/dsh-pet'
import { nextPetAnimation, petAnimationUrl, petStatusAnimation, pickPetAnimation, randomCategoryAnimation } from './dsh-pet-animation'

const pack = parse(dshPetPackSchema, { ...manifest, baseUrl: `dsh-pet://classes/warrior/${'a'.repeat(64)}` })

describe('validated DSH animation packs', () => {
  it('preserves the actual source animation pools and only declared media references', () => {
    expect(parse(dshPetManifestSchema, manifest).files.length).toBe(114)
    expect(pack.animations.sleep?.[0]).toEqual({ start: ['睡觉-开始'], loop: ['睡觉-循环'], end: ['睡觉-起来'] })
    expect(safeParse(dshPetManifestSchema, { ...manifest, files: manifest.files.filter(name => name !== '待机呼吸休闲.webm') }).success).toBe(false)
    expect(safeParse(dshPetManifestSchema, { ...manifest, chatApiKey: 'not-allowed' }).success).toBe(false)
  })

  it.each(['idle.webp', 'idle.mp4', '../outside.webm', '/absolute.webm', 'C:/absolute.webm', 'dir\\bad.webm', 'dir/%2e%2e.webm', 'bad.webm?query', 'bad.webm#hash'])('rejects unsafe media path %s', (file) => {
    expect(safeParse(dshPetFileSchema, file).success).toBe(false)
  })

  it('resolves only class WebM media from the native protocol', () => {
    for (const baseUrl of ['./dsh-pet/builtin', 'https://example.com', 'dsh-pet://packs/imported'])
      expect(safeParse(dshPetPackSchema, { ...manifest, baseUrl }).success).toBe(false)
    for (const file of pack.files) {
      const url = petAnimationUrl(pack, file.slice(0, -5), 'file:///app/index.html')
      expect(decodeURIComponent(url)).toBe(`${pack.baseUrl}/${file}`)
    }
    expect(() => petAnimationUrl(pack, '../outside', 'file:///app')).toThrow('not part')
  })

  it('avoids immediate repeats and retains one-entry pools', () => {
    expect(pickPetAnimation(['one', 'two'], 'one', 0)).toBe('two')
    expect(pickPetAnimation(['one'], 'one', 0)).toBe('one')
    expect(pickPetAnimation([], '', 0)).toBeUndefined()
  })

  it('selects weighted idle, turn and action animations and excludes mirrored text', () => {
    expect(nextPetAnimation(pack, '', 'left', 0)).toEqual({ name: '待机呼吸休闲', turn: false })
    expect(nextPetAnimation(pack, '', 'left', 0.12)).toEqual({ name: '东张西望', turn: true })
    const noMirror = pack.animations.categories.filter(category => category.noMirror).flatMap(category => category.actions)
    for (const roll of [0.2, 0.4, 0.6, 0.8, 0.99])
      expect(noMirror).not.toContain(nextPetAnimation(pack, '', 'right', roll).name)
  })

  it('makes every declared random action reachable through its category weight', () => {
    const categories = pack.animations.categories.filter(category => category.weight > 0)
    const total = categories.reduce((sum, category) => sum + category.weight, 0)
    const reached = new Set<string>()
    let previousWeight = 0
    const random = vi.spyOn(Math, 'random')
    try {
      for (const category of categories) {
        const roll = (previousWeight + category.weight / 2) / total
        for (let index = 0; index < category.actions.length; index++) {
          random.mockReturnValue((index + 0.5) / category.actions.length)
          const action = randomCategoryAnimation(pack, '', 'left', roll)
          expect(action).toBe(category.actions[index])
          reached.add(action)
        }
        previousWeight += category.weight
      }
    }
    finally {
      random.mockRestore()
    }
    expect(reached.size).toBe(80)
    expect(reached).toEqual(new Set(categories.flatMap(category => category.actions)))
  })

  it('uses category weights across the entire random range and excludes zero or negative categories', () => {
    const weighted = { ...pack, animations: { ...pack.animations, categories: [
      { id: 'first', weight: 1, actions: ['first'] },
      { id: 'second', weight: 3, actions: ['second'] },
      { id: 'zero', weight: 0, actions: ['zero'] },
      { id: 'negative', weight: -10, actions: ['negative'] },
    ] } }
    expect(randomCategoryAnimation(weighted, '', 'left', 0)).toBe('first')
    expect(randomCategoryAnimation(weighted, '', 'left', 0.249)).toBe('first')
    expect(randomCategoryAnimation(weighted, '', 'left', 0.25)).toBe('second')
    expect(randomCategoryAnimation(weighted, '', 'left', 1)).toBe('second')
    expect(randomCategoryAnimation(weighted, '', 'left', 0)).not.toBe(pack.animations.idle[0])
    expect(randomCategoryAnimation(weighted, '', 'left', 0.12)).not.toBe(pack.animations.turn[0])
  })

  it('avoids the previous action across categories whenever another eligible action exists', () => {
    const repeating = { ...pack, animations: { ...pack.animations, categories: [
      { id: 'same-heavy', weight: 100, actions: ['current'] },
      { id: 'same-and-next', weight: 1, actions: ['current', 'next'] },
    ] } }
    for (const roll of [0, 0.1, 0.5, 0.99, 1])
      expect(randomCategoryAnimation(repeating, 'current', 'left', roll)).toBe('next')
  })

  it('retains a single repeated action and uses idle only when no category is eligible', () => {
    const single = { ...pack, animations: { ...pack.animations, categories: [{ id: 'single', weight: 1, actions: ['current'] }] } }
    expect(randomCategoryAnimation(single, 'current', 'left', 0)).toBe('current')
    const text = { ...single, animations: { ...single.animations, categories: [{ id: 'text', weight: 1, noMirror: true, actions: ['text'] }] } }
    expect(randomCategoryAnimation(text, '', 'left', 0)).toBe('text')
    expect(randomCategoryAnimation(text, '', 'right', 0)).toBe(pack.animations.idle[0])
    const empty = { ...single, animations: { ...single.animations, categories: [] } }
    expect(randomCategoryAnimation(empty, '', 'left', 0)).toBe(pack.animations.idle[0])
  })

  it('uses declared work and speaking event slots', () => {
    expect(pack.animations.events?.workStatus.flat()).toContain(petStatusAnimation(pack, 'thinking'))
    expect(pack.animations.events?.whisper.flat()).toContain(petStatusAnimation(pack, 'speaking'))
    expect(petStatusAnimation({ ...pack, animations: { ...pack.animations, events: undefined } }, 'thinking')).toBe('待机呼吸休闲')
  })

  it('uses all six work animations while thinking and avoids repeating the previous one', () => {
    const random = vi.spyOn(Math, 'random')
    try {
      const pool = pack.animations.events!.workStatus.flat()
      expect(pool).toHaveLength(6)
      for (let index = 0; index < pool.length; index++) {
        random.mockReturnValue((index + 0.5) / pool.length)
        expect(petStatusAnimation(pack, 'thinking')).toBe(pool[index])
      }
      random.mockReturnValue(0)
      expect(petStatusAnimation(pack, 'thinking', pool[0])).not.toBe(pool[0])
    }
    finally {
      random.mockRestore()
    }
  })
})
