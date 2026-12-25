<script setup lang="ts">
import { useAnalytics } from '@wow-companion/stage-ui/composables/use-analytics'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import ControlButtonTooltip from './control-button-tooltip.vue'
import ControlButton from './control-button.vue'

import { useControlsIslandStore } from '../../../stores/controls-island'

interface Props {
  iconClass?: string
  buttonStyle?: string
}

const props = withDefaults(defineProps<Props>(), {
  iconClass: 'size-5',
})

const uiStore = useControlsIslandStore()
const enabled = computed(() => uiStore.fadeOnHoverEnabled)
const { t } = useI18n()
const { trackControlsIslandAction } = useAnalytics()

function setFadeOnHoverEnabled(value: boolean) {
  if (value)
    uiStore.enableFadeOnHover()
  else
    uiStore.disableFadeOnHover()

  trackControlsIslandAction({
    action: value ? 'enable_fade_on_hover' : 'disable_fade_on_hover',
  })
}
</script>

<template>
  <ControlButtonTooltip>
    <ControlButton
      :button-style="props.buttonStyle"
      :aria-label="enabled ? t('tamagotchi.stage.controls-island.fade-on-hover.disable') : t('tamagotchi.stage.controls-island.fade-on-hover.enable')"
      :class="{ 'border-primary-300/70 shadow-[0_10px_24px_rgba(0,0,0,0.22)]': enabled }"
      @click="setFadeOnHoverEnabled(!enabled)"
    >
      <Transition name="fade" mode="out-in">
        <div v-if="enabled" i-ph:eye :class="props.iconClass" text="primary-700 dark:primary-300" />
        <div v-else i-ph:eye-slash :class="props.iconClass" text="neutral-800 dark:neutral-300" />
      </Transition>
    </ControlButton>

    <template #tooltip>
      {{ enabled ? t('tamagotchi.stage.controls-island.fade-on-hover.disable') : t('tamagotchi.stage.controls-island.fade-on-hover.enable') }}
    </template>
  </ControlButtonTooltip>
</template>
