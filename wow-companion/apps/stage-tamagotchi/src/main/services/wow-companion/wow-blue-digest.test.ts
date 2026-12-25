import { describe, expect, it } from 'vitest'

import { digestArticle } from './wow-blue-digest'

function summarize(lines: string[], title = '“无限”在线修正——12月8日') {
  return digestArticle('china', {
    id: 'news/fixture',
    title,
    publishedAt: 1797045840000,
    url: 'https://wow.blizzard.cn/news/fixture/',
    game: 'forever',
    lines,
  })
}

describe('official blue post summaries', () => {
  it('keeps combat under Rogue while switching to gameplay for dungeons and professions', () => {
    const [classes, gameplay] = summarize([
      '职业',
      '牧师',
      '暗影',
      '暗影伤害提高3%。',
      '潜行者',
      '战斗',
      '侵略使伤害提高20%。',
      '团队副本和地下城',
      '海加尔峰',
      '阿娜拉·寒风',
      '奇点的伤害降低35%。',
      '专业',
      '炼金术',
      '强效牧师药剂现在需要两种草药。',
    ])
    expect(classes).toMatchObject({ category: 'class', hotfix: true, game: 'forever' })
    expect(classes.summary).toContain('牧师 · 暗影伤害提高3%。')
    expect(classes.summary).toContain('潜行者 · 战斗 · 侵略使伤害提高20%。')
    expect(gameplay.category).toBe('game')
    expect(gameplay.summary).toContain('阿娜拉·寒风 · 奇点的伤害降低35%。')
    expect(gameplay.summary).toContain('专业 · 炼金术 · 强效牧师药剂')
    expect(classes.summary).not.toContain('药剂')
  })

  it('keeps repeated headings as section boundaries and deduplicates only contextualized facts', () => {
    const entries = summarize([
      'Classes',
      'Hunter',
      'Pet health increased by 25%.',
      'Pet health increased by 25%.',
      'Dungeons and Raids',
      'The Deeps',
      'Enemy health decreased 15%.',
      'Classes',
      'Warlock',
      'Pet health increased by 25%.',
      'Dungeons and Raids',
      'The Deeps',
      'Enemy health decreased 15%.',
    ], 'WoW: Forever Hotfixes: December 8, 2026')
    expect(entries).toHaveLength(2)
    expect(entries[0].summary.split('\n')).toEqual(['Hunter · Pet health increased by 25%.', 'Warlock · Pet health increased by 25%.'])
    expect(entries[1].summary.split('\n')).toEqual(['Dungeons and Raids · The Deeps · Enemy health decreased 15%.'])
    expect(entries[0].id).not.toBe(entries[1].id)
  })

  it('covers all classes before extra examples and favors representative numeric changes', () => {
    const names = ['Druid', 'Hunter', 'Mage', 'Paladin', 'Priest', 'Rogue', 'Shaman', 'Warlock', 'Warrior']
    const [entry] = summarize([
      'Classes',
      'Developers’ notes: The updates address leveling.',
      ...names.flatMap(name => [name, 'Updated a tooltip.', 'Damage increased by 8%.', 'Healing increased by 15%.']),
    ])
    for (const name of names)
      expect(entry.summary).toContain(`${name} · Damage increased by 8%.`)
    expect(entry.summary).not.toContain('notes')
    expect(entry.summary.length).toBeLessThanOrEqual(780)
  })

  it('keeps unheaded class adjustments when only their numeric values distinguish them', () => {
    const names = ['战士', '牧师', '法师', '猎人', '盗贼', '萨满祭司']
    const [entry] = summarize(names.map(name => `${name}伤害 +10%`))
    expect(entry.category).toBe('class')
    for (const name of names)
      expect(entry.summary).toContain(name)
  })

  it('supports inline class changes and does not turn a general announcement into a class alert', () => {
    const changes = summarize(['法师：冰霜伤害提高10%。', '牧师：治疗提高5%。'], '平衡调整')
    expect(changes).toHaveLength(1)
    expect(changes[0]).toMatchObject({ category: 'class', hotfix: false })
    const announcement = summarize(['Bring your favorite class to the new raid!', 'Raid schedule', 'Resets on Thursday.'], 'Raids Now Live!')
    expect(announcement).toHaveLength(1)
    expect(announcement[0]).toMatchObject({ category: 'game', hotfix: false })
    expect(announcement[0].summary).toContain('Resets on Thursday.')
    expect(summarize([], '关于本周直播')[0]).toMatchObject({ category: 'other', summary: '关于本周直播' })
  })
})

describe('character-specific update details', () => {
  it('uses the class section, including its spec, instead of a spell target or item name', () => {
    const [classes, game] = summarize([
      '职业',
      '潜行者',
      '战斗',
      '修正了偷袭法师时会错误消耗能量的问题。',
      '修正了偷袭法师时会错误消耗能量的问题。',
      '开发者注释：我们仍在考虑如何调整战士。',
      '萨满祭司',
      '元素',
      '元素法术伤害提高5%。',
      '盗贼',
      '敏锐',
      '伏击的伤害提高10%。',
      '地下城与团队副本',
      '首领',
      '对法师的伤害降低15%。',
      '物品',
      '强效牧师药剂现在需要两种草药。',
    ])
    expect(classes.classChanges).toEqual([
      { token: 'ROGUE', text: '战斗 · 修正了偷袭法师时会错误消耗能量的问题。' },
      { token: 'SHAMAN', text: '元素 · 元素法术伤害提高5%。' },
      { token: 'ROGUE', text: '敏锐 · 伏击的伤害提高10%。' },
    ])
    expect(game.classChanges).toBeUndefined()
  })

  it('keeps multi-word class names, skips commentary and preserves original details beyond the short summary', () => {
    const [entry] = summarize([
      'Classes',
      'Death Knights',
      'Frost',
      'Damage increased by 10% against Hunters.',
      'Demon Hunter',
      'Vengeance',
      'Fixed a bug affecting casts against Death Knights.',
      'Developers’ notes: This adjustment now reflects our design.',
      'Hunter',
      'Pet health increased by 12%.',
      ...Array.from({ length: 9 }, (_, index) => `Ability ${index} damage increased by 5%.`),
      'Dungeons & Raids',
      'Fire damage reduced by 10%.',
    ], 'WoW: Forever Hotfixes: December 8, 2026')
    expect(entry.classChanges?.slice(0, 3)).toEqual([
      { token: 'DEATHKNIGHT', text: 'Frost · Damage increased by 10% against Hunters.' },
      { token: 'DEMONHUNTER', text: 'Vengeance · Fixed a bug affecting casts against Death Knights.' },
      { token: 'HUNTER', text: 'Pet health increased by 12%.' },
    ])
    expect(entry.classChanges).toHaveLength(12)
    expect(entry.classChanges?.at(-1)?.text).toBe('Ability 8 damage increased by 5%.')
    expect(entry.summary).not.toContain('Ability 8')
  })

  it('only shares an update with two classes that jointly own a talent change', () => {
    const shared = '修正了部分牧师和猎人天赋意外开放的问题。'
    const [entry] = summarize(['职业', shared, '修正了攻击法师和战士时的伤害。', '德鲁伊：护甲提高10%。'])
    expect(entry.classChanges).toEqual([
      { token: 'PRIEST', text: shared },
      { token: 'HUNTER', text: shared },
      { token: 'DRUID', text: '护甲提高10%。' },
    ])
    const [english] = summarize(['Classes', 'Fixed an issue where some Priest and Hunter talents were available early.'])
    expect(english.classChanges?.map(change => change.token)).toEqual(['PRIEST', 'HUNTER'])
  })

  it('keeps an empty array when no changes can be assigned and handles title-only class context', () => {
    const [entry] = summarize(['职业', '开发者注释：我们在评估调整建议。', '战士', '这次能提高伤害吗？', '法师', '欢迎大家参与讨论。'])
    expect(entry.classChanges).toEqual([])
    expect(summarize(['冰霜伤害提高15%。'], '法师平衡调整')[0].classChanges).toEqual([
      { token: 'MAGE', text: '冰霜伤害提高15%。' },
    ])
    expect(summarize(['Mage: Ice Barrier increased by 8%.', 'Warrior - Armor increased by 2%.'])[0].classChanges).toEqual([
      { token: 'MAGE', text: 'Ice Barrier increased by 8%.' },
      { token: 'WARRIOR', text: 'Armor increased by 2%.' },
    ])
  })

  it('respects the storage limits even for a large patch', () => {
    const [entry] = summarize(['法师', '伤害提高5%。'.repeat(240), ...Array.from({ length: 230 }, (_, i) => `修复了问题${i}。`), '武僧', '治疗提高5%。'])
    expect(entry.classChanges).toHaveLength(200)
    expect(entry.classChanges).toContainEqual({ token: 'MONK', text: '治疗提高5%。' })
    expect(entry.classChanges?.[0].text).toHaveLength(1000)
    expect(entry.classChanges?.every(item => item.token.length <= 32 && item.text.length <= 1000)).toBe(true)
  })
})
