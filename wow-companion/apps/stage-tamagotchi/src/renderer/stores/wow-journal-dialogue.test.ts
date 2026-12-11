import type { UserInput } from '@wow-companion/stage-ui/stores/chat/user-input'

import type { JournalReaderCharacter } from '../../shared/wow-companion-journal-reader'
import type { MemoryCharacter } from '../../shared/wow-companion-memory'
import type { JournalAnswer, JournalQuery } from '../../shared/wow-journal-question'

import { describe, expect, it, vi } from 'vitest'

import { JournalDialogue } from './wow-journal-dialogue'

const current: MemoryCharacter = { game: 'forever', account: 'owner', guid: 'character-live' }
const other: MemoryCharacter = { game: 'retail', account: 'owner', guid: 'offline' }
const named = (character: MemoryCharacter, realm: string): JournalReaderCharacter => ({ character, name: '小鹿', realm, online: character === current, updatedAt: 1 })
const facts: JournalAnswer[] = ['a', 'b'].map((letter, index) => ({
  id: letter.repeat(64),
  reference: `${'f'.repeat(64)}.${letter.repeat(64)}`,
  revision: 'c'.repeat(64),
  day: `2026-12-${10 + index}`,
  occurredAt: index,
  fact: { kind: 'raid', label: '山巅' },
}))

function harness(active: MemoryCharacter | undefined = current) {
  const previous: { user?: string, assistant?: string, journalRef?: string } = {}
  const io = {
    active: vi.fn<() => MemoryCharacter | undefined>(() => active),
    previous: () => previous,
    list: vi.fn(async () => [named(current, '雾'), named(other, '火')]),
    resolve: vi.fn(async () => ({ character: current, id: facts[0]!.id, day: facts[0]!.day })),
    search: vi.fn(async (query: JournalQuery) => facts.filter(row => !query.id || row.id === query.id).map(row => ({ ...row, ...(query.includeNote && row.id === query.id ? { note: '只给这条手记的私人批注' } : {}) }))),
    suppress: vi.fn(async () => true),
  }
  const engine = new JournalDialogue(io)
  async function turn(text: string, id: string, overrides: Partial<UserInput> = {}) {
    const [tool] = await engine.tools({ text, personaId: 'friend', sessionId: 'conversation', turnId: id, messageId: id, signal: new AbortController().signal, ...overrides })
    return async (operation: string, args: Record<string, unknown> = {}) => JSON.parse(String(await tool!.execute({
      operation,
      characterName: null,
      realm: null,
      game: null,
      kind: null,
      term: '',
      day: null,
      oldest: false,
      id: null,
      quote: text,
      ...args,
    }, { messages: [], toolCallId: 'journal' })))
  }
  return { io, engine, turn, previous }
}

describe('owner questions about character journals', () => {
  it('projects facts from the current player and requires a name for a disconnected character', async () => {
    const h = harness()
    const result = await (await h.turn('我以前去过山巅吗？', 'one'))('search', { kind: 'raid', term: '山巅' })
    expect(result.entries).toHaveLength(2)
    expect(result.entries[0]).not.toHaveProperty('revision')
    expect(h.io.search.mock.lastCall?.[0].character).toEqual(current)
    h.io.active.mockReturnValue(undefined)
    expect((await (await h.turn('我去过山巅吗？', 'two'))('search')).ok).toBe(false)
    const named = await (await h.turn('看看正式服小鹿的手记', 'three'))('search', { characterName: '小鹿', game: 'retail' })
    expect(named.ok).toBe(true)
    expect(h.io.search.mock.lastCall?.[0].character).toEqual(other)
    expect((await (await h.turn('随便聊聊', 'four'))('search', { characterName: '小鹿' })).ok).toBe(false)
  })

  it('asks about duplicate names and accepts a real disambiguating follow-up without repeating the name', async () => {
    const h = harness()
    const first = await (await h.turn('小鹿去过山巅吗？', 'one'))('search', { characterName: '小鹿', game: 'retail', realm: '火' })
    expect(first.candidates).toHaveLength(2)
    expect(JSON.stringify(first)).not.toContain(other.guid)
    expect(h.io.search).not.toHaveBeenCalled()
    h.previous.user = 'one'
    const follow = await (await h.turn('第二个', 'two'))('search')
    expect(follow.ok).toBe(true)
    expect(h.io.search.mock.lastCall?.[0].character).toEqual(other)
  })

  it('requires the owner to distinguish multiple entries before exposing a note or silencing an entry', async () => {
    const h = harness()
    const turn = await h.turn('我在山巅时写了什么批注？以后别再提山巅了。', 'one')
    await turn('search', { term: '山巅' })
    for (const operation of ['read-note', 'stop-recall'])
      expect((await turn(operation, { id: facts[0]!.id, term: '山巅' })).ok).toBe(false)
    expect(h.io.search).toHaveBeenCalledTimes(1)
    expect(h.io.suppress).not.toHaveBeenCalled()
    h.previous.user = 'one'
    const read = await (await h.turn('读一下第二条的批注', 'two'))('read-note')
    expect(read.entries[0].note).toContain('私人批注')
    expect(h.io.search.mock.lastCall?.[0]).toMatchObject({ character: current, includeNote: true, id: facts[1]!.id })
    h.previous.user = 'two'
    const refuse = await h.turn('不要读我的批注', 'three')
    expect((await refuse('read-note')).ok).toBe(false)
    expect((await refuse('stop-recall')).ok).toBe(false)
  })

  it('can stop only the immediately preceding proactive recall in the same persona and character', async () => {
    const h = harness()
    await (await h.turn('山巅发生过什么？', 'earlier'))('search', { term: '山巅' })
    h.previous.user = 'earlier'
    h.previous.assistant = 'proactive'
    h.engine.delivered({ character: current, id: facts[1]!.id, session: 'conversation', persona: 'friend', message: 'proactive' })
    const stop = await h.turn('别再提这件事。', 'one')
    expect((await stop('stop-recall', { id: facts[0]!.id })).ok).toBe(false)
    expect((await stop('stop-recall')).recallDisabled).toBe(true)
    expect(h.io.suppress).toHaveBeenCalledWith({ character: current, id: facts[1]!.id, revision: facts[1]!.revision, enabled: false })
    h.previous.assistant = 'intervening-reply'
    expect((await (await h.turn('刚才是哪条？', 'two'))('last-spoken')).ok).toBe(false)
    h.previous.assistant = 'proactive'
    expect((await (await h.turn('刚才是哪条？', 'three', { personaId: 'another' }))('last-spoken')).ok).toBe(false)
  })

  it('resolves persisted journal links after restart and never returns them for another character', async () => {
    const h = harness()
    h.previous.journalRef = facts[0]!.reference
    const recall = await (await h.turn('刚才说的是哪条手记？', 'one'))('last-spoken')
    expect(recall.entries[0].reference).toBe(facts[0]!.reference)
    h.io.active.mockReturnValue(other)
    expect((await (await h.turn('刚才说的是哪条？', 'two'))('last-spoken')).ok).toBe(false)
  })

  it('drops a pending query after clearing memories and prevents a concurrently changed character from being suppressed', async () => {
    const h = harness()
    h.previous.assistant = 'proactive'
    h.engine.delivered({ character: current, id: facts[0]!.id, session: 'conversation', persona: 'friend', message: 'proactive' })
    h.io.search.mockImplementationOnce(async () => {
      h.io.active.mockReturnValue(other)
      return facts
    })
    expect((await (await h.turn('别再提这件事。', 'one'))('stop-recall')).ok).toBe(false)
    expect(h.io.suppress).not.toHaveBeenCalled()
    const stale = await h.turn('我到过哪里？', 'two')
    h.engine.reset()
    expect((await stale('search')).ok).toBe(false)
  })
})
