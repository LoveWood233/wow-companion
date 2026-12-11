import type { JournalCommentRequest, JournalPage, JournalPageRequest, JournalReaderCharacter, JournalSaveComment } from '../wow-companion-journal-reader'
import type { JournalRecall, JournalRecallScope, JournalRecallSetting, JournalRecallTicket } from '../wow-companion-journal-recall'
import type { ClaimMemoryNotice, CollectEquipmentMemory, CollectMemory, CompanionMemoryState, EditMemory, ExpireSessionGoals, MemoryCapacity, MemoryCharacter, MemoryEntryAction, MemoryScope, RememberMemory, SelectJournalChat, SetMemoryLimit, SuppressMemory } from '../wow-companion-memory'

import { defineEventa, defineInvokeEventa } from '@moeru/eventa'

export const wowMemoryGet = defineInvokeEventa<CompanionMemoryState, MemoryScope>('eventa:invoke:wow-memory:get')
export const wowMemoryGetCapacity = defineInvokeEventa<MemoryCapacity, Pick<MemoryScope, 'personaId'>>('eventa:invoke:wow-memory:get-capacity')
export const wowMemorySetLimit = defineInvokeEventa<CompanionMemoryState, SetMemoryLimit>('eventa:invoke:wow-memory:set-limit')
export const wowMemoryClaimNotice = defineInvokeEventa<boolean, ClaimMemoryNotice>('eventa:invoke:wow-memory:claim-notice')
export const wowMemoryActivate = defineInvokeEventa<void, { personaId: string | null }>('eventa:invoke:wow-memory:activate')
export const wowMemorySelectChat = defineInvokeEventa<boolean, SelectJournalChat>('eventa:invoke:wow-memory:select-chat')
export interface JournalChatCharacter {
  character: MemoryCharacter
  name: string
  realm: string
}
export const wowMemoryJournalCharacters = defineInvokeEventa<JournalChatCharacter[]>('eventa:invoke:wow-memory:journal-characters')
export const wowJournalListCharacters = defineInvokeEventa<JournalReaderCharacter[]>('eventa:invoke:wow-journal:list-characters')
export const wowJournalReadPage = defineInvokeEventa<JournalPage, JournalPageRequest>('eventa:invoke:wow-journal:read-page')
export const wowJournalGetComment = defineInvokeEventa<string | null, JournalCommentRequest>('eventa:invoke:wow-journal:get-comment')
export const wowJournalSaveComment = defineInvokeEventa<string | null, JournalSaveComment>('eventa:invoke:wow-journal:save-comment')
export const wowJournalGetRecall = defineInvokeEventa<JournalRecall | null, JournalRecallScope>('eventa:invoke:wow-journal:get-recall')
export const wowJournalCheckRecall = defineInvokeEventa<boolean, JournalRecallTicket>('eventa:invoke:wow-journal:check-recall')
export const wowJournalMarkRecall = defineInvokeEventa<boolean, JournalRecallTicket>('eventa:invoke:wow-journal:mark-recall')
export const wowJournalSetRecallEnabled = defineInvokeEventa<boolean, JournalRecallSetting>('eventa:invoke:wow-journal:set-recall-enabled')
export const wowMemoryRemember = defineInvokeEventa<CompanionMemoryState, RememberMemory>('eventa:invoke:wow-memory:remember')
export const wowMemoryEdit = defineInvokeEventa<CompanionMemoryState, EditMemory>('eventa:invoke:wow-memory:edit')
export const wowMemoryCollect = defineInvokeEventa<CompanionMemoryState, CollectMemory>('eventa:invoke:wow-memory:collect')
export const wowMemoryCollectEquipment = defineInvokeEventa<CompanionMemoryState, CollectEquipmentMemory>('eventa:invoke:wow-memory:collect-equipment')
export const wowMemorySuppress = defineInvokeEventa<CompanionMemoryState, SuppressMemory>('eventa:invoke:wow-memory:suppress')
export const wowMemoryForget = defineInvokeEventa<CompanionMemoryState, MemoryEntryAction>('eventa:invoke:wow-memory:forget')
export const wowMemoryExpireGoals = defineInvokeEventa<CompanionMemoryState, ExpireSessionGoals>('eventa:invoke:wow-memory:expire-goals')
export const wowMemoryClear = defineInvokeEventa<void>('eventa:invoke:wow-memory:clear')
export const wowMemoryCleared = defineEventa('eventa:event:wow-memory:cleared')
