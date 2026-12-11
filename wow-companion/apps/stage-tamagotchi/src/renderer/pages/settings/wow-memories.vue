<script setup lang="ts">
import type { GameVersion } from '../../../shared/wow-companion'
import type { MemoryCharacter } from '../../../shared/wow-companion-memory'

import { useIntervalFn } from '@vueuse/core'
import { useWowCompanionCardStore } from '@wow-companion/stage-ui/stores/modules/wow-companion-card'
import { FieldSelect } from '@wow-companion/ui'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import WowCompanionMemories from '../../components/wow-companion-memories.vue'
import WowEventPreferences from '../../components/wow-event-preferences.vue'

import { useWowCompanionStore } from '../../stores/wow-companion'
import { useWowCompanionMemoriesStore } from '../../stores/wow-companion-memories'
import { hasFreshCompanionObservation } from '../../utils/wow-companion-observation'

const memories = useWowCompanionMemoriesStore()
const cards = useWowCompanionCardStore()
const companion = useWowCompanionStore()
const { t } = useI18n()
const games: GameVersion[] = ['forever', 'retail']
const selected = ref('current')
const live = computed(() => {
  const player = companion.currentPlayer
  if (!player?.snapshot.account || !player.snapshot.guid)
    return
  const state = companion.profiles[player.game].state
  if (hasFreshCompanionObservation(state, Date.now())
    && state.bridge.snapshot.account === player.snapshot.account && state.bridge.snapshot.guid === player.snapshot.guid) {
    return player
  }
})
const characters = computed(() => games.flatMap(game => companion.profiles[game].state.levelHistory.characters.map(row => ({
  character: { game, account: row.account, guid: row.guid },
  key: JSON.stringify([game, row.account, row.guid]),
  label: [row.name || row.guid, row.realm, t(`wow-companion.memory.game.${game}`)].filter(Boolean).join(' · '),
}))))
const options = computed(() => [
  { value: 'current', label: [t('wow-companion.memory.affinity.current'), live.value?.snapshot.name].filter(Boolean).join(' · ') },
  ...characters.value.map(row => ({ value: row.key, label: row.label })),
])
const character = computed<MemoryCharacter | undefined>(() => {
  if (selected.value !== 'current')
    return characters.value.find(row => row.key === selected.value)?.character
  const player = live.value
  return player ? { game: player.game, account: player.snapshot.account, guid: player.snapshot.guid } : undefined
})
const scopeKey = computed(() => JSON.stringify([cards.activeCardId, character.value?.game, character.value?.account, character.value?.guid]))
watch(scopeKey, () => {
  memories.selectScope(cards.activeCardId, character.value)
  void memories.refresh()
}, { immediate: true, flush: 'sync' })
watch([() => live.value?.snapshot.level, () => live.value?.snapshot.map], () => {
  if (selected.value === 'current' && live.value)
    void memories.refresh()
})
useIntervalFn(() => {
  for (const game of games)
    void companion.refresh(game)
}, 5_000, { immediateCallback: true })
</script>

<template>
  <div :class="['mx-auto w-full max-w-3xl']">
    <FieldSelect
      v-model="selected" :class="['mb-4']" layout="vertical"
      :label="t('wow-companion.memory.affinity.character')" :options="options"
    />
    <WowEventPreferences :character="character" :login="selected === 'current' ? live?.snapshot.loginId : undefined" />
    <WowCompanionMemories
      :key="scopeKey"
      :persona-id="memories.personaId"
      :persona-name="cards.activeCard?.name || memories.personaId"
      :state="memories.state"
      :loading="memories.loading"
      :error="memories.error"
      :actions="memories"
    />
  </div>
</template>

<route lang="yaml">
meta:
  layout: settings
  titleKey: wow-companion.memory.title
  subtitleKey: settings.title
  descriptionKey: wow-companion.memory.description
  icon: i-solar:notebook-bold-duotone
  settingsEntry: true
  order: 13
  stageTransition:
    name: slide
</route>
