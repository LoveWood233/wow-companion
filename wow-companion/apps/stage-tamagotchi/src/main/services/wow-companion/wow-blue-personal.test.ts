import type { BlueEntry, BluePlayer } from '../../../shared/wow-blue-posts'

import { describe, expect, it } from 'vitest'

import { blueBrief, latestBlueChanges } from './wow-blue-personal'

const startedAt = Date.parse('2026-12-13T06:00:00+08:00')
const player: BluePlayer = { name: '旅人', game: 'forever', token: 'MAGE' }
function patch(options: Partial<BlueEntry> = {}): BlueEntry {
  return {
    id: 'china:1:class',
    category: 'class',
    title: '在线修正',
    game: 'forever',
    source: 'china',
    hotfix: true,
    publishedAt: startedAt - 3600000,
    summary: '牧师的治疗效果提高。',
    url: 'https://wow.blizzard.cn/news/1/',
    classChanges: [
      { token: 'PRIEST', text: '治疗效果提高。' },
      { token: 'MAGE', text: '火焰 · 火球术的伤害提高5%。' },
      { token: 'MAGE', text: '冰霜 · 修复了冰枪术的问题。' },
      { token: 'MAGE', text: '冰霜 · 修复了冰枪术的问题。' },
    ],
    ...options,
  }
}

describe('personal blue posts', () => {
  it('selects the newest relevant release in the exact game, including facts omitted by the digest', () => {
    const rows = [
      patch({ game: 'retail', publishedAt: startedAt }),
      patch({ game: 'classic', publishedAt: startedAt }),
      patch({ game: 'general', publishedAt: startedAt }),
      patch({ source: 'forums', publishedAt: startedAt }),
      patch(),
      patch({ publishedAt: startedAt - 86400000 }),
    ]
    expect(latestBlueChanges(rows, player)).toMatchObject({
      source: 'china',
      token: 'MAGE',
      name: player.name,
      publishedAt: startedAt - 3600000,
      changes: ['火焰 · 火球术的伤害提高5%。', '冰霜 · 修复了冰枪术的问题。'],
    })
    expect(latestBlueChanges(rows, { ...player, token: 'HUNTER' })).toBeUndefined()
    expect(latestBlueChanges(rows.slice(0, 3), player)).toBeUndefined()
    expect(latestBlueChanges(rows)).toBeUndefined()
  })

  it('does not use a mention, unverified text or another category to trigger a reminder', () => {
    expect(blueBrief([patch({ category: 'game' }), patch({ summary: '法师', classChanges: [] })], player, startedAt)).toBeNull()
  })

  it('changes the receipt only when the relevant changes differ', () => {
    const fingerprint = (entry: BlueEntry) => blueBrief([entry], player, startedAt)?.fingerprint
    const edit = patch()
    edit.classChanges![0].text = '治疗效果降低。'
    expect(fingerprint(edit)).toEqual(fingerprint(patch()))
    edit.classChanges![1].text = '火焰 · 火球术的伤害提高10%。'
    expect(fingerprint(edit)).not.toEqual(fingerprint(patch()))
  })
})
