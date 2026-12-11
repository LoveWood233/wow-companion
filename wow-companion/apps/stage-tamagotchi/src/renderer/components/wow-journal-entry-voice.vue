<script setup lang="ts">
import type { JournalCommentRequest, JournalEntry } from '../../shared/wow-companion-journal-reader'
import type { MemoryCharacter } from '../../shared/wow-companion-memory'

import { useElectronEventaInvoke } from '@wow-companion/electron-vueuse'
import { categorizeResponse } from '@wow-companion/stage-ui/composables/response-categoriser'
import { sha256Hex } from '@wow-companion/stage-ui/libs/file-transfer/transfer'
import { useLLM } from '@wow-companion/stage-ui/stores/ai/chat-llm/llm'
import { useConsciousnessStore } from '@wow-companion/stage-ui/stores/modules/consciousness'
import { useWowCompanionCardStore } from '@wow-companion/stage-ui/stores/modules/wow-companion-card'
import { Button } from '@wow-companion/ui'
import { computed, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { wowJournalGetComment, wowJournalSaveComment } from '../../shared/eventa/wow-companion-memory'
import { journalResponseEvent, useWowEventPreferencesStore } from '../stores/wow-companion-event-preferences'
import { journalCommentTurns, journalNarrative } from '../utils/wow-journal-voice'

const props = defineProps<{ entry: JournalEntry, character: MemoryCharacter, characterName: string }>()
const { t, locale } = useI18n()
const chat = useConsciousnessStore()
const cards = useWowCompanionCardStore()
const eventPreferences = useWowEventPreferencesStore()
const llm = useLLM()
const getComment = useElectronEventaInvoke(wowJournalGetComment)
const saveComment = useElectronEventaInvoke(wowJournalSaveComment)
const narrative = computed(() => journalNarrative(props.entry.fact, t))
const voice = computed(() => {
  const card = cards.activeCard
  return [card?.systemPrompt, card?.description, card?.personality].filter(Boolean).join('\n\n')
})
const responseMode = computed(() => {
  const event = journalResponseEvent(props.entry.fact)
  return event ? eventPreferences.mode(props.character, event) : 'voice'
})
const identity = computed(() => JSON.stringify([
  props.character.game,
  props.character.account,
  props.character.guid,
  props.entry.id,
  props.entry.revision,
  locale.value,
  cards.activeCardId,
  voice.value,
  responseMode.value,
]))
const request = shallowRef<JournalCommentRequest>()
const comment = shallowRef('')
const phase = shallowRef<'loading' | 'ready' | 'writing' | 'failed'>('loading')
let control: AbortController

watch(identity, async (_, _before, cleanup) => {
  control = new AbortController()
  const current = control
  cleanup(() => current.abort())
  phase.value = 'loading'
  comment.value = ''
  request.value = undefined
  try {
    const style = [cards.activeCardId, voice.value]
    if (responseMode.value !== 'voice')
      style.push(responseMode.value)
    const personaKey = await sha256Hex(new Blob([JSON.stringify(style)]))
    if (current.signal.aborted)
      return
    const key = { character: { ...props.character }, id: props.entry.id, revision: props.entry.revision, locale: locale.value, personaKey }
    request.value = key
    const saved = await getComment(key)
    if (!current.signal.aborted) {
      comment.value = saved ?? ''
      phase.value = 'ready'
    }
  }
  catch {
    if (!current.signal.aborted)
      phase.value = 'failed'
  }
}, { immediate: true, flush: 'sync' })

async function write() {
  const key = request.value
  if (!key || comment.value || phase.value === 'writing' || phase.value === 'loading' || !chat.activeProvider || !chat.activeModel)
    return
  phase.value = 'writing'
  const current = control
  const signal = AbortSignal.any([current.signal, AbortSignal.timeout(60000)])
  const model = chat.activeModel
  const providerId = chat.activeProvider
  try {
    const saved = await getComment(key)
    signal.throwIfAborted()
    if (saved) {
      comment.value = saved
    }
    else {
      const provider = await chat.getChatProviderInstance(providerId)
      signal.throwIfAborted()
      let reply = ''
      await llm.stream(model, provider, journalCommentTurns(key.locale, voice.value, props.characterName, narrative.value, props.entry.fact, responseMode.value), {
        providerId,
        maxTokens: 180,
        supportsTools: false,
        taskTools: [],
        abortSignal: signal,
        onStreamEvent(event) {
          if (event.type === 'text-delta')
            reply += event.text
        },
      })
      signal.throwIfAborted()
      reply = categorizeResponse(reply).speech.trim()
      if (!reply || reply.includes('<') || reply.length > 2000)
        throw new Error('journal-comment-unavailable')
      const persisted = await saveComment({ ...key, text: reply })
      if (!persisted)
        throw new Error('journal-entry-changed')
      signal.throwIfAborted()
      comment.value = persisted
    }
    phase.value = 'ready'
  }
  catch {
    if (!current.signal.aborted)
      phase.value = 'failed'
  }
}
</script>

<template>
  <p class="m-0 break-words text-sm leading-relaxed">
    {{ narrative }}
  </p>
  <p v-if="comment" class="my-2 border-s-2 border-primary-400 ps-3 text-sm leading-relaxed">
    <span class="mb-1 block text-xs text-neutral-500 dark:text-neutral-400">{{ t('wow-journal-voice.caption') }}</span>
    <span class="whitespace-pre-wrap break-words">{{ comment }}</span>
  </p>
  <template v-else>
    <p v-if="entry.fact.kind === 'selected-chat' && chat.activeProvider && chat.activeModel" class="my-1 text-xs text-neutral-500 dark:text-neutral-400">
      {{ t('wow-journal-voice.excerpt') }}
    </p>
    <Button
      variant="secondary" size="sm" class="self-start"
      :disabled="!request || !chat.activeModel || !chat.activeProvider || phase === 'loading' || phase === 'writing'"
      @click="write"
    >
      {{ t(phase === 'writing' ? 'wow-journal-voice.writing' : 'wow-journal-voice.ask') }}
    </Button>
    <p v-if="phase === 'failed' || (phase === 'ready' && (!chat.activeProvider || !chat.activeModel))" role="status" class="my-1 text-xs text-neutral-500 dark:text-neutral-400">
      {{ t(phase === 'failed' ? 'wow-journal-voice.failed' : 'wow-journal-voice.model') }}
    </p>
  </template>
</template>
