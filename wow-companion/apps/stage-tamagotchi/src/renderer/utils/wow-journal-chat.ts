import type { ChatHistoryItem } from '@wow-companion/stage-ui/types/chat'

import { getChatHistoryItemCopyText } from '@wow-companion/stage-ui/components/scenarios/chat/utils'

/** The confirmation shows exactly what the local journal stores, including its length limit. */
export function journalExchange(messages: readonly ChatHistoryItem[], indices: ReadonlyMap<string, number>, replyId: string) {
  const index = indices.get(replyId)
  if (index === undefined)
    return
  const reply = messages[index]
  if (reply?.role !== 'assistant' || reply.proactive || reply.interrupted)
    return

  // Older histories lack a turn link. Only offer the adjacent pair for explicit review.
  const user = reply.sourceUserMessageId
    ? messages[indices.get(reply.sourceUserMessageId) ?? -1]
    : messages[index - 1]
  if (user?.role !== 'user' || user.notice || !user.id)
    return
  const userText = (getChatHistoryItemCopyText(user).trim() || user.audioTranscripts?.join('\n').trim())?.slice(0, 2000).toWellFormed()
  const assistantText = (reply.categorization?.speech ?? getChatHistoryItemCopyText(reply)).trim().slice(0, 2000).toWellFormed()
  if (userText && assistantText)
    return { messageId: user.id, userText, assistantText }
}
