<script setup lang="ts">
import type { MemoryCharacter } from '../../shared/wow-companion-memory'
import type { ResponseEvent } from '../stores/wow-companion-event-preferences'

import { useNow } from '@vueuse/core'
import { Button, FieldSelect, SettingsCard } from '@wow-companion/ui'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { responseEvents, responseModes, useWowEventPreferencesStore } from '../stores/wow-companion-event-preferences'

const props = defineProps<{ character?: MemoryCharacter, login?: string }>()
const { t } = useI18n()
const settings = useWowEventPreferencesStore()
const all = ref(false)
const now = useNow({ interval: 1000 })
const text = (key: string) => t(`wow-companion.event-preferences.${key}`)
const scope = computed(() => all.value ? null : props.character)
const modes = computed(() => ['inherit', ...responseModes].map(value => ({ value, label: text(value) })))
const quiet = computed(() => props.character && settings.quiet(props.character, props.login, now.value.getTime()))

function change(event: ResponseEvent, value?: string) {
  const mode = value === 'inherit' ? 'inherit' : responseModes.find(mode => mode === value)
  if (scope.value !== undefined && mode)
    settings.setMode(scope.value, event, mode)
}
</script>

<template>
  <SettingsCard>
    <section class="space-y-3">
      <h2 class="text-base font-semibold">
        {{ text('title') }}
      </h2>
      <FieldSelect
        :model-value="all ? 'all' : 'current'" :label="text('scope')" layout="vertical"
        :options="['current', 'all'].map(value => ({ value, label: text(value) }))"
        @update:model-value="all = $event === 'all'"
      />
      <div v-if="scope !== undefined" class="grid gap-3 sm:grid-cols-2">
        <FieldSelect
          v-for="event in responseEvents" :key="event" :label="text(event)" layout="vertical"
          :model-value="settings.configured(scope, event) ?? 'inherit'" :options="modes" @update:model-value="change(event, $event)"
        />
      </div>
      <div v-if="character && login" class="flex flex-wrap items-center gap-2">
        <span class="text-sm">{{ text(quiet ? 'paused' : 'active') }}</span>
        <Button size="sm" @click="settings.setQuiet(character, login, 30)">
          {{ text('half-hour') }}
        </Button>
        <Button size="sm" @click="settings.setQuiet(character, login, 'login')">
          {{ text('this-login') }}
        </Button>
        <Button v-if="quiet" size="sm" @click="settings.setQuiet(character, login, 'resume')">
          {{ text('resume') }}
        </Button>
      </div>
    </section>
  </SettingsCard>
</template>
