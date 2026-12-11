import type { ChatHistoryItem } from '@wow-companion/stage-ui/types/chat'

import { describe, expect, it } from 'vitest'

import { journalExchange } from './wow-journal-chat'

const user: ChatHistoryItem = { id: 'user', role: 'user', content: 'A remembered question.' }
const reply: ChatHistoryItem = { id: 'answer', role: 'assistant', sourceUserMessageId: 'user', content: 'An answer.', slices: [], tool_results: [] }

function preview(messages: ChatHistoryItem[]) {
  return journalExchange(messages, new Map(messages.map((message, index) => [message.id!, index])), 'answer')
}

describe('character journal conversation excerpts', () => {
  it('follows the original turn and never reassigns a deleted question', () => {
    const later: ChatHistoryItem = { ...user, id: 'later', content: 'A different question.' }
    expect(preview([user, later, reply])?.userText).toBe(user.content)
    expect(preview([later, reply])).toBeUndefined()
  })

  it('allows an adjacent older exchange for explicit review and excludes notices and interrupted replies', () => {
    const unlinked = { ...reply, sourceUserMessageId: undefined }
    expect(preview([user, unlinked])?.messageId).toBe('user')
    expect(preview([{ ...user, notice: { source: 'system' } }, unlinked])).toBeUndefined()
    expect(preview([user, { ...reply, interrupted: true }])).toBeUndefined()
    expect(preview([user, { ...reply, proactive: { turnId: 'system', source: 'notice' } }])).toBeUndefined()
  })

  it('keeps only visible excerpts and excludes reasoning, tool data and attachments', () => {
    const multimodal: ChatHistoryItem = { ...user, content: [{ type: 'text', text: 'x'.repeat(2400) }, { type: 'image_url', image_url: { url: 'data:image/png;base64,private' } }] }
    expect(preview([multimodal, { ...reply, categorization: { speech: 'Visible text.', reasoning: 'private' } }]))
      .toEqual({ messageId: 'user', userText: 'x'.repeat(2000), assistantText: 'Visible text.' })
  })
})
