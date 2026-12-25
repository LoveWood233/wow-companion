import type { ChatHistoryItem } from '@wow-companion/stage-ui/types/chat'

import type { JournalRecallFact } from '../../shared/wow-companion-journal-recall'
import type { ChatterTopic } from './wow-companion-chatter-context'

import { describe, expect, it } from 'vitest'

import { loadoutStateFixture } from '../../shared/wow-companion-loadout.test-helper'
import { allowChatter, chatterTone, chatTone, CompanionDialogue } from './wow-companion-dialogue'

const now = Date.parse('2026-12-12T12:00:00Z')
const snapshot = { ...loadoutStateFixture().bridge!.snapshot!, loginId: 'one' }
const setting = { sessionId: 'chat', personaId: 'card', player: { game: 'retail', snapshot } } as const
const user: ChatHistoryItem = { role: 'user', id: 'owner', content: '哈哈', createdAt: now }
const previous: ChatHistoryItem = {
  role: 'assistant',
  id: 'proactive',
  content: 'A good day for fishing?',
  createdAt: now,
  proactive: { turnId: 'wow-chatter:one', source: 'wow-companion-chatter' },
  slices: [],
  tool_results: [],
}
const empty = new CompanionDialogue().recent(setting, [], now)

function recalled(fact: JournalRecallFact): ChatterTopic {
  return {
    key: 'memory',
    kind: 'journal',
    memoryIds: [],
    evidence: { current: snapshot, memories: [], journalFact: fact, intent: 'recall-observed-facts' },
  }
}

describe('companion dialogue', () => {
  it.each([
    ['终于通关了！', 'Celebrate one concrete success'],
    ['我升到60级了！', 'Celebrate one concrete success'],
    ['We won!', 'Celebrate one concrete success'],
    ['哈哈，又灭团了', 'Offer quiet support'],
    ['I am exhausted.', 'Offer quiet support'],
    ['不想哭了，先休息', 'Offer quiet support'],
    ['開個玩笑吧', 'small playful aside'],
    ['哈哈哈', 'small playful aside'],
    ['别再调侃我了', 'Stay understated'],
    ['不要安慰我', 'Stay understated'],
    ['如何升到60级？', 'lively companion'],
    ['还没成功了吧？', 'lively companion'],
  ])('matches the current message %s', (text, expectation) => {
    expect(chatTone(text, empty, false)).toContain(expectation)
  })

  it('preserves restraint in combat and treats a current loss gently', () => {
    expect(chatTone('哈哈', empty, true, snapshot)).toContain('Stay understated')
    expect(chatTone('哈哈', empty, false, { ...snapshot, combat: true })).toContain('Stay understated')
    expect(chatTone('哈哈', empty, false, { ...snapshot, dead: true })).toContain('Offer quiet support')
  })

  it('resumes an explicit conversation cue for a short reply, without copying an earlier message into a background prompt', () => {
    const dialogue = new CompanionDialogue()
    dialogue.observe(setting, 'owner', '哈哈，private string', now)
    const recent = dialogue.recent(setting, [user, { ...user, id: 'current' }], now, 'current')
    expect(chatTone('对呀！', recent, false)).toContain('small playful aside')
    expect(chatTone('今天几级？', recent, false)).not.toContain('small playful aside')
    expect(chatterTone(recent, snapshot)).toContain('small playful aside')
    expect(chatterTone(recent, snapshot)).not.toContain('private string')
  })

  it('discards a cue after deletion, scope changes, expiry, clock rollback or reset', () => {
    const dialogue = new CompanionDialogue()
    dialogue.observe(setting, 'owner', '哈哈', now)
    expect(dialogue.recent(setting, [], now).previous).toBeUndefined()
    expect(dialogue.recent({ ...setting, personaId: 'other' }, [user], now).previous).toBeUndefined()
    expect(dialogue.recent({ ...setting, sessionId: 'other' }, [user], now).previous).toBeUndefined()
    expect(dialogue.recent({ ...setting, player: { game: 'forever', snapshot } }, [user], now).previous).toBeUndefined()
    for (const value of [{ account: 'other' }, { loginId: 'other' }, { guid: 'other' }]) {
      const player = { game: 'retail', snapshot: { ...snapshot, ...value } } as const
      expect(dialogue.recent({ ...setting, player }, [user], now).previous).toBeUndefined()
    }
    expect(dialogue.recent(setting, [user], now + 900_001).previous).toBeUndefined()
    expect(dialogue.recent(setting, [user], now - 1).previous).toBeUndefined()
    dialogue.reset()
    expect(dialogue.recent(setting, [user], now).previous).toBeUndefined()
  })

  it('avoids follow-up questions and near-identical text despite punctuation and case changes', () => {
    const dialogue = new CompanionDialogue()
    const recent = dialogue.recent(setting, [previous, { ...user, notice: { source: 'timer' } }], now)
    expect(recent.unanswered).toBe(1)
    expect(allowChatter('Ａ GOOD DAY, for fishing!', recent)).toBe(false)
    expect(allowChatter('准备好了吗', recent)).toBe(false)
    expect(allowChatter('Are you there', recent)).toBe(false)
    expect(allowChatter('Let me know', recent)).toBe(false)
    expect(allowChatter('要不要再来', recent)).toBe(false)
    expect(allowChatter('路上有你真好。', recent)).toBe(true)
    expect(allowChatter('要不要再来', dialogue.recent(setting, [previous, user], now))).toBe(true)
    expect(allowChatter('要不要再来', dialogue.recent(setting, [previous], now + 1_800_001))).toBe(true)
  })

  it('keeps fixed alerts out of the unanswered conversation count', () => {
    const event = { ...previous, proactive: { source: 'wow-companion', turnId: 'wow-event:one' } }
    const recent = new CompanionDialogue().recent(setting, [event], now)
    expect(recent.unanswered).toBe(0)
    expect(recent.pendingQuestion).toBe(false)
  })

  it('requires an observed completion to celebrate and avoids teasing after a loss', () => {
    const fact = { kind: 'instance-run', zone: 'Test area', instanceType: 'raid', completed: false, hadDeaths: false } as const
    expect(chatterTone(empty, snapshot, recalled(fact))).not.toContain('Celebrate')
    expect(chatterTone(empty, snapshot, recalled({ ...fact, completed: true }))).toContain('Celebrate')
    expect(chatterTone(empty, snapshot, recalled({ ...fact, completed: true, hadDeaths: true }))).toContain('Offer quiet support')
    expect(chatterTone(empty, snapshot, recalled({ kind: 'outdoor-death', zone: 'Test area' }))).toContain('Offer quiet support')
    expect(chatterTone(empty, snapshot, recalled({ kind: 'level', level: 55 }))).toContain('Celebrate')
    expect(chatterTone(empty, snapshot, recalled({ kind: 'equipped-upgrade', item: 'Test ring' }), true)).toContain('Stay understated')
    expect(chatterTone(empty, { ...snapshot, campfire: true })).toContain('small playful aside')
    expect(chatterTone(empty, { ...snapshot, campfire: true, afk: true })).toContain('Stay understated')
  })
})
