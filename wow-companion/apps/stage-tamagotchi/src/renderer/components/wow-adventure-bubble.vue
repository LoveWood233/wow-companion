<script setup lang="ts">
import type { AdventureNotice } from '../../shared/wow-adventure'
import type { CompanionState } from '../../shared/wow-companion'

import { useIntervalFn } from '@vueuse/core'
import { useElectronEventaInvoke } from '@wow-companion/electron-vueuse'
import { computed, onScopeDispose, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { wowAdventureClaim } from '../../shared/eventa/wow-adventure'
import { stageOpaqueAttribute } from '../composables/use-stage-painted-mask'
import { hasFreshCompanionObservation } from '../utils/wow-companion-observation'

const props = defineProps<{ state: CompanionState, quiet: () => boolean, occupied: boolean }>()
const emit = defineEmits<{ open: [] }>()
const { t } = useI18n()
const claim = useElectronEventaInvoke(wowAdventureClaim)
const notice = shallowRef<AdventureNotice>()
const identity = computed(() => {
  const player = props.state.bridge?.snapshot
  return JSON.stringify([props.state.game, player?.account, player?.guid, player?.loginId])
})
let disposed = false
let claiming = false
let expires = 0
let visibleSince = 0
const visible = shallowRef(false)
const message = computed(() => {
  const brief = notice.value
  if (!brief)
    return ''
  const lines: string[] = []
  if (brief.welcome) {
    lines.push(t('wow-adventure.welcome', { count: brief.open }))
    if (brief.previous?.zone && !brief.missing.length)
      lines.push(t('wow-adventure.last', brief.previous))
  }
  const item = brief.missing[0]
  if (item)
    lines.push(t('wow-adventure.short', { name: item.title, count: item.deficit }))
  return lines.join(' ')
})

function clear() {
  notice.value = undefined
  visible.value = false
  visibleSince = 0
}

async function refresh() {
  const state = props.state
  const now = Date.now()
  const player = state.bridge?.snapshot
  if (notice.value && now > expires)
    clear()
  if (disposed || !player?.loginId || !hasFreshCompanionObservation(state, now)
    || player.combat || player.dead || player.afk || state.settings.muted || props.quiet() || props.occupied) {
    visible.value = false
    visibleSince = 0
    return
  }
  if (notice.value) {
    visibleSince ||= now
    visible.value = true
    if (now - visibleSince >= 13000)
      clear()
    return
  }
  if (claiming)
    return
  const key = identity.value
  claiming = true
  try {
    const character = { game: state.game, account: player.account, guid: player.guid }
    const result = await claim({ character, login: player.loginId })
    if (result && !disposed && key === identity.value) {
      notice.value = result
      expires = Date.now() + 60000
      await refresh()
    }
  }
  catch {
    // A closing or reloading window can lose its IPC connection. The next live observation retries.
    clear()
  }
  finally {
    claiming = false
  }
}

watch(identity, clear, { flush: 'sync' })
watch(() => [props.state.settings.muted, props.state.bridge?.snapshot?.combat, props.occupied, props.quiet()], () => void refresh())
useIntervalFn(refresh, 2000, { immediateCallback: true })
onScopeDispose(() => disposed = true)

function open() {
  clear()
  emit('open')
}
</script>

<template>
  <button
    v-if="visible && notice && !occupied" type="button" data-testid="adventure-brief" :[stageOpaqueAttribute]="true"
    :class="[
      'absolute top-[clamp(4.5rem,15%,7.5rem)] right-16 z-40 max-w-[min(22rem,calc(100%-5rem))]',
      'rounded-2xl border border-primary-200 bg-white/95 px-4 py-3 text-left text-sm text-neutral-900 shadow-lg',
      'dark:border-primary-700 dark:bg-neutral-900/95 dark:text-white hover:border-primary-500 [overflow-wrap:anywhere]',
    ]" @click.stop="open" @pointerdown.stop
  >
    <span class="block text-primary-600 font-medium dark:text-primary-300">{{ t('wow-adventure.title') }} ›</span>
    <span aria-live="polite">{{ message }}</span>
  </button>
</template>
