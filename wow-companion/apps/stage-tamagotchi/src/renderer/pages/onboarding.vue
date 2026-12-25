<script setup lang="ts">
import { useElectronEventaInvoke } from '@wow-companion/electron-vueuse'
import { OnboardingScreen } from '@wow-companion/stage-ui/components'
import { useOnboardingStore } from '@wow-companion/stage-ui/stores/onboarding'
import { GhostButton, useTheme } from '@wow-companion/ui'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import { electronOnboardingClose } from '../../shared/eventa'

const { t } = useI18n()
const onboardingStore = useOnboardingStore()
const { isDark } = useTheme()
const closeWindow = useElectronEventaInvoke(electronOnboardingClose)

const bgClass = computed(() => isDark.value ? 'bg-[#0f0f0f]' : 'bg-white')

async function handleSkipped() {
  await onboardingStore.markSetupSkipped()
  await closeWindow()
}

async function handleConfigured() {
  await onboardingStore.markSetupCompleted()
  await closeWindow()
}
</script>

<template>
  <!-- Same flex/min-h-0 chain as OnboardingDialog so model step grid scrolls inside the viewport (not the whole page). -->
  <div
    :class="['onboarding-root h-full min-h-0 w-full', 'flex flex-col overflow-hidden overscroll-none', bgClass]"
  >
    <div :class="['min-h-8 w-full flex-shrink-0 select-none drag-region', bgClass]" />
    <div :class="['mx-8 mb-8 mt-2', 'min-h-0 flex flex-1 flex-col']">
      <OnboardingScreen @skipped="handleSkipped" @configured="handleConfigured" />
      <GhostButton :class="['mt-2 shrink-0 self-center']" :label="t('settings.dialogs.onboarding.skipForNow')" @click="handleSkipped" />
    </div>
  </div>
</template>

<style scoped>
.onboarding-root {
  scrollbar-width: none;
}

.onboarding-root::-webkit-scrollbar {
  display: none;
}
</style>

<route lang="yaml">
meta:
  layout: plain
</route>
