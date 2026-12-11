<script setup lang="ts">
import { Button, FieldRange, SettingsCard } from '@wow-companion/ui'
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import DshPetStage from '../../../components/dsh-pet-stage.vue'

import { useDshPetStore } from '../../../stores/dsh-pet'

const pet = useDshPetStore()
const { t } = useI18n()
const tn = (key: string) => t(`dsh-pet.${key}`)
const percentage = ref(100)
const previewError = ref(false)
const scale = computed(() => percentage.value / 100)
watch(() => pet.scale, value => percentage.value = Math.round(value * 100), { immediate: true })
watch(() => pet.pack?.baseUrl, () => previewError.value = false)

function saveScale() {
  return pet.configure({ scale: scale.value })
}

onMounted(() => pet.initialize())
</script>

<template>
  <div :class="['min-w-0 flex flex-col gap-5 pb-12']" :aria-busy="pet.busy">
    <p :class="['text-sm leading-relaxed text-neutral-600 dark:text-neutral-300']">
      {{ tn('description') }}
    </p>
    <SettingsCard>
      <h2 :class="['text-lg font-semibold']">
        {{ tn('preview') }}
      </h2>
      <div :class="['relative h-72 min-w-0 overflow-hidden rounded-2xl bg-neutral-100/70 dark:bg-neutral-800/50']">
        <DshPetStage
          v-if="pet.pack"
          :pack="pet.pack"
          :scale="scale"
          :class="['h-full w-full']"
          @reset="previewError = false"
          @error="previewError = true"
        />
      </div>
      <p v-if="pet.pack" :class="['text-sm']">{{ pet.pack.name }} · {{ pet.pack.files.length }} {{ tn('animations') }}</p>
      <p v-else-if="pet.initialized" role="status">{{ tn('missing') }}</p>
      <p v-if="previewError" role="alert" :class="['text-sm text-red-600 dark:text-red-400']">
        {{ tn('preview-error') }}
      </p>
      <FieldRange v-model="percentage" :min="50" :max="200" :step="5" :label="tn('scale')" :format-value="value => `${value}%`" />
      <div :class="['flex justify-end']">
        <Button :disabled="pet.busy" @click="saveScale">
          {{ tn('save') }}
        </Button>
      </div>
      <p v-if="pet.failed" role="alert" :class="['text-sm text-red-600 dark:text-red-400']">
        {{ tn('operation-error') }}
      </p>
    </SettingsCard>
  </div>
</template>

<route lang="yaml">
meta:
  layout: settings
  titleKey: dsh-pet.title
  subtitleKey: settings.title
  descriptionKey: dsh-pet.description
  icon: i-solar:cat-bold-duotone
  settingsEntry: true
  order: 4
  stageTransition:
    name: slide
    pageSpecificAvailable: true
</route>
