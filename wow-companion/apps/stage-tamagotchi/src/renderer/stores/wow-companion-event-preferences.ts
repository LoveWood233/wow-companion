import type { ResponseEvent } from '../../shared/wow-companion-journal-recall'
import type { MemoryCharacter } from '../../shared/wow-companion-memory'

import { useEventListener } from '@vueuse/core'
import { defineStore } from 'pinia'
import { ref } from 'vue'

import { responseEvents } from '../../shared/wow-companion-journal-recall'

export { journalResponseEvent, type ResponseEvent, responseEvents } from '../../shared/wow-companion-journal-recall'

export const responseModes = ['voice', 'caption', 'silent'] as const
export type ResponseMode = typeof responseModes[number]

function scopeKey(character: MemoryCharacter | null) {
  return character ? JSON.stringify([character.game, character.account, character.guid]) : 'global'
}

const preferencesKey = 'settings/wow-chatter/event-mode/'
const quietKey = 'wow-companion/temporary-quiet/'

/** Each event and character has a separate storage key so writes from different windows cannot replace unrelated choices. */
export const useWowEventPreferencesStore = defineStore('wow-event-preferences', () => {
  const revision = ref(0)
  useEventListener(window, 'storage', (event) => {
    if (!event.key || event.key.startsWith(preferencesKey) || event.key.startsWith(quietKey))
      revision.value++
  })
  function read(key: string) {
    void revision.value
    return localStorage.getItem(key)
  }
  function write(key: string, value: string | null) {
    if (value === null)
      localStorage.removeItem(key)
    else
      localStorage.setItem(key, value)
    revision.value++
  }
  function configured(character: MemoryCharacter | null, event: ResponseEvent): ResponseMode | undefined {
    const value = read(`${preferencesKey + scopeKey(character)}/${event}`)
    return responseModes.find(mode => mode === value)
  }
  function mode(character: MemoryCharacter, event: ResponseEvent) {
    return configured(character, event) ?? configured(null, event) ?? 'voice'
  }
  function setMode(character: MemoryCharacter | null, event: ResponseEvent, value: ResponseMode | 'inherit') {
    write(`${preferencesKey + scopeKey(character)}/${event}`, value === 'inherit' ? null : value)
  }
  function quiet(character: MemoryCharacter, loginId?: string, now = Date.now()) {
    if (!loginId)
      return false
    const raw = read(quietKey + scopeKey(character))
    if (!raw)
      return false
    try {
      const record = JSON.parse(raw)
      return record?.login === loginId && (record.until === null || (typeof record.until === 'number' && now < record.until))
    }
    catch { return false }
  }
  function setQuiet(character: MemoryCharacter, login: string, minutes: number | 'login' | 'resume') {
    if (!login || (typeof minutes === 'number' && (!Number.isSafeInteger(Date.now() + minutes * 60_000) || !Number.isInteger(minutes) || minutes < 1)))
      return false
    write(quietKey + scopeKey(character), minutes === 'resume' ? null : JSON.stringify({ login, until: minutes === 'login' ? null : Date.now() + minutes * 60_000 }))
    return true
  }

  function recallFilter(character: MemoryCharacter) {
    const silentEvents = responseEvents.filter(event => mode(character, event) === 'silent')
    return silentEvents.length ? { silentEvents } : {}
  }
  return { configured, mode, setMode, quiet, setQuiet, recallFilter, revision }
})
