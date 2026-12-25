<script setup lang="ts">
import type { AdventureAction, AdventurePage } from '../../../shared/wow-adventure'
import type { JournalReaderCharacter } from '../../../shared/wow-companion-journal-reader'
import type { MemoryCharacter } from '../../../shared/wow-companion-memory'

import { useIntervalFn } from '@vueuse/core'
import { getElectronEventaContext, useElectronEventaInvoke } from '@wow-companion/electron-vueuse'
import { Button, FieldCheckbox, FieldInput, FieldSelect } from '@wow-companion/ui'
import { computed, inject, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { routeLocationKey } from 'vue-router'

import WowAdventureSupplies from '../../components/wow-adventure-supplies.vue'
import WowAgreements from '../../components/wow-agreements.vue'

import { wowAdventureChange, wowAdventureRead } from '../../../shared/eventa/wow-adventure'
import { wowJournalListCharacters, wowMemoryCleared } from '../../../shared/eventa/wow-companion-memory'

const { t, locale } = useI18n()
const list = useElectronEventaInvoke(wowJournalListCharacters)
const read = useElectronEventaInvoke(wowAdventureRead)
const change = useElectronEventaInvoke(wowAdventureChange)
const route = inject(routeLocationKey, null)
const people = shallowRef<JournalReaderCharacter[]>([])
const selected = ref('')
const page = shallowRef<AdventurePage>()
const busy = ref(false)
const saving = ref(false)
const failed = ref(false)
const draft = ref('')
const daily = ref(false)
const period = ref(0)
const weekday = ref('4')
const resetTime = ref('07:00')
const card = ['rounded-2xl border border-neutral-200 p-4 space-y-3 dark:border-neutral-700']
const heading = ['text-base font-semibold flex items-center gap-2']
const subtle = ['text-sm text-neutral-500 dark:text-neutral-400']
let sequence = 0

function key(person: MemoryCharacter) {
  return JSON.stringify([person.game, person.account, person.guid])
}
const options = computed(() => people.value.map(row => ({
  value: key(row.character),
  label: [row.name, row.realm, t(`wow-companion.memory.game.${row.character.game}`)].filter(Boolean).join(' · '),
})))
const active = computed(() => people.value.find(row => key(row.character) === selected.value))
const report = computed(() => page.value?.reports[period.value])
const days = computed(() => Array.from({ length: 7 }, (_, index) => ({
  value: String(index),
  label: new Intl.DateTimeFormat(locale.value, { weekday: 'long', timeZone: 'UTC' }).format(Date.UTC(2023, 0, 1 + index)),
})))
const progress = computed(() => page.value?.tasks.filter(task => task.done).length ?? 0)
const resetValid = computed(() => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(resetTime.value))

function time(at: number) {
  return new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })
    .format(at + (page.value?.offset ?? 0) * 60000)
}

async function refresh(reloadList = false, background = false) {
  const request = ++sequence
  if (!background)
    busy.value = true
  try {
    if (reloadList) {
      const rows = await list()
      if (request !== sequence)
        return
      people.value = rows
      const preferred = rows.find(row => row.online && row.character.game === route?.query.game)
      if (!active.value && rows.length)
        selected.value = key((preferred ?? rows[0]!).character)
    }
    if (!active.value) {
      failed.value = false
      page.value = undefined
      return
    }
    const result = await read(active.value.character)
    if (request !== sequence)
      return
    if (!page.value || !background) {
      weekday.value = String(result.fallback.weekday)
      resetTime.value = [result.fallback.hour, result.fallback.minute].map(n => String(n).padStart(2, '0')).join(':')
    }
    page.value = result
    failed.value = false
  }
  catch {
    if (request === sequence) {
      failed.value = true
      page.value = undefined
    }
  }
  finally {
    if (request === sequence)
      busy.value = false
  }
}

function select(value?: string) {
  if (!value || value === selected.value)
    return
  selected.value = value
  draft.value = ''
  daily.value = false
  period.value = 0
  page.value = undefined
  void refresh()
}

async function save(action: AdventureAction) {
  const row = active.value
  if (!row || saving.value)
    return
  saving.value = true
  try {
    await change({ character: row.character, action })
    if (row !== active.value)
      return
    if (action.type === 'add')
      draft.value = ''
    failed.value = false
    await refresh()
  }
  catch {
    failed.value = true
  }
  finally {
    saving.value = false
  }
}

function saveReset() {
  if (!resetValid.value)
    return
  void save({ type: 'fallback', weekday: Number(weekday.value), hour: Number(resetTime.value.slice(0, 2)), minute: Number(resetTime.value.slice(3)) })
}

function reset() {
  people.value = []
  selected.value = ''
  page.value = undefined
  draft.value = ''
  daily.value = false
  period.value = 0
  void refresh(true)
}

const stop = getElectronEventaContext().on(wowMemoryCleared, reset)
watch(() => route?.query.game, reset, { immediate: true })
useIntervalFn(() => {
  if (!saving.value && !busy.value && document.visibilityState === 'visible')
    void refresh(true, true)
}, 10000)
onScopeDispose(() => {
  sequence++
  stop()
})
</script>

<template>
  <div data-testid="adventure-page" :class="['mx-auto w-full max-w-3xl pb-6 space-y-4 [overflow-wrap:anywhere]']">
    <div class="flex flex-wrap items-end gap-3">
      <FieldSelect
        v-if="options.length" :model-value="selected" :options="options" layout="vertical"
        :class="['min-w-0 flex-[1_1_13rem]']" :disabled="saving" :label="t('wow-companion.memory.affinity.character')"
        @update:model-value="select"
      />
      <Button size="sm" :disabled="busy || saving" @click="refresh(true)">
        {{ t('wow-adventure.refresh') }}
      </Button>
    </div>
    <p v-if="failed" role="alert" class="text-sm text-red-600 dark:text-red-300">
      {{ t('wow-adventure.failed') }}
    </p>
    <p v-if="!page && !failed" role="status" :class="subtle">
      {{ busy ? t('wow-companion.memory.loading') : t('wow-adventure.empty') }}
    </p>
    <template v-if="page && active">
      <header :class="['rounded-2xl bg-primary-50 p-4 dark:bg-primary-950/50', 'space-y-1']">
        <p :class="subtle">
          {{ page.today }} · {{ t(active.online ? 'wow-adventure.live' : 'wow-adventure.offline') }}
        </p>
        <h2 class="text-xl font-semibold">
          {{ t('wow-adventure.tasks') }} · {{ progress }} / {{ page.tasks.length }}
        </h2>
        <p v-if="page.previous">
          {{ t('wow-adventure.last', page.previous) }}
        </p>
        <p v-if="page.current.level" :class="subtle">
          {{ t('wow-adventure.current', page.current) }}
        </p>
      </header>
      <section :class="card">
        <h2 :class="heading">
          <span class="i-solar:checklist-bold-duotone" />{{ t('wow-adventure.tasks') }}
        </h2>
        <div v-for="task in page.tasks" :key="task.id" class="flex items-center gap-2">
          <FieldCheckbox
            :class="['min-w-0 flex-1', task.done && 'opacity-65 line-through']" placement="left"
            :label="task.daily ? `${task.title} · ${t('wow-adventure.daily')}` : task.title"
            :model-value="task.done" :disabled="saving"
            @update:model-value="value => save({ type: 'check', id: task.id, day: page!.today, done: value })"
          />
          <Button size="sm" :disabled="saving" @click="save({ type: 'remove', id: task.id })">
            {{ t('wow-adventure.remove') }}
          </Button>
        </div>
        <form class="flex flex-wrap items-end gap-3" @submit.prevent="save({ type: 'add', title: draft, daily })">
          <FieldInput v-model="draft" :class="['min-w-0 flex-[1_1_13rem]']" :label="t('wow-adventure.new')" :disabled="saving" />
          <FieldCheckbox v-model="daily" :label="t('wow-adventure.daily')" />
          <Button type="submit" :disabled="saving || !draft.trim() || draft.length > 96 || page.tasks.length >= 60">
            {{ t('wow-adventure.add') }}
          </Button>
        </form>
      </section>
      <section :class="card">
        <h2 :class="heading">
          <span class="i-solar:flag-bold-duotone" />{{ t('wow-agreements.title') }}
        </h2>
        <WowAgreements :key="selected" :character="active.character" />
      </section>
      <WowAdventureSupplies :key="selected" :class="card" :character="active.character" :rows="page.supplies" :saving="saving" @change="save" />
      <section :class="card">
        <h2 :class="heading">
          <span class="i-solar:calendar-bold-duotone" />{{ t('wow-adventure.calendar') }}
        </h2>
        <p v-if="!page.calendar" :class="subtle">
          {{ t('wow-adventure.unavailable') }}
        </p>
        <p v-else-if="!page.calendar.items.length" :class="subtle">
          {{ t('wow-adventure.noEvents') }}
        </p>
        <p v-for="(event, index) in page.calendar?.items" :key="index" class="text-sm">
          {{ t(`wow-companion.fixed-notices.${event.action}`, { title: event.title, when: event.when.slice(-5) }) }}
        </p>
        <p v-for="entry in page.lockouts" :key="entry.id" class="text-sm">
          {{ entry.name }} · {{ time(entry.resetAt * 1000) }}
        </p>
      </section>
      <section v-if="report" :class="card" data-testid="weekly-report">
        <div class="flex flex-wrap items-center gap-2">
          <h2 :class="[...heading, 'mr-auto']">
            <span class="i-solar:book-bookmark-bold-duotone" />{{ t('wow-adventure.weekly') }}
          </h2>
          <Button v-for="(name, i) in ['this', 'previous']" :key="name" size="sm" :aria-pressed="period === i" :disabled="period === i" @click="period = i">
            {{ t(`wow-adventure.${name}`) }}
          </Button>
        </div>
        <p class="font-medium">
          {{ time(report.start) }} — {{ time(report.end - 1) }}
        </p>
        <p :class="subtle">
          {{ t(page.useServerReset ? 'wow-adventure.server' : 'wow-adventure.estimated') }} · UTC{{ page.offset >= 0 ? '+' : '' }}{{ page.offset / 60 }}
        </p>
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div v-for="(value, metric) in { levels: report.levels, runs: report.runs, completed: report.completed.length, favorites: report.favorites }" :key="metric" :class="['rounded-xl bg-neutral-100 p-3 dark:bg-neutral-800']">
            <p :class="subtle">
              {{ t(`wow-adventure.${metric}`) }}
            </p>
            <strong class="text-xl">{{ value }}</strong>
          </div>
        </div>
        <p v-if="report.completed.length">
          {{ report.completed.join(' · ') }}
        </p>
        <p>{{ t('wow-adventure.gold') }} · {{ report.netCopper === null ? '—' : (report.netCopper / 10000).toLocaleString(locale, { maximumFractionDigits: 4, signDisplay: 'exceptZero' }) }}</p>
        <p>{{ t('wow-adventure.maps') }} · {{ report.maps.join(' · ') || '—' }}</p>
        <p>{{ t('wow-adventure.gear') }} · {{ report.gear.join(' · ') || '—' }}</p>
        <RouterLink to="/settings/wow-journal" class="inline-block text-sm text-primary-600 dark:text-primary-300">
          {{ t('wow-companion.journal.title') }} ›
        </RouterLink>
        <details>
          <summary class="cursor-pointer text-sm">
            {{ t('wow-adventure.configure') }}
          </summary>
          <form class="mt-3 flex flex-wrap items-end gap-3" @submit.prevent="saveReset">
            <FieldSelect v-model="weekday" :options="days" layout="vertical" :label="t('wow-adventure.day')" />
            <FieldInput v-model="resetTime" :label="t('wow-adventure.time')" placeholder="07:00" />
            <Button type="submit" :disabled="saving || !resetValid">
              {{ t('wow-adventure.save') }}
            </Button>
          </form>
        </details>
      </section>
    </template>
  </div>
</template>

<route lang="yaml">
meta:
  layout: settings
  titleKey: wow-adventure.title
  subtitleKey: settings.title
  descriptionKey: wow-adventure.description
  icon: i-solar:calendar-bold-duotone
  settingsEntry: true
  order: 12.9
  stageTransition:
    name: slide
</route>
