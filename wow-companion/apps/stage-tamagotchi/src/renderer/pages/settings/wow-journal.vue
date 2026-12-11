<script setup lang="ts">
import type { JournalEntry, JournalPage, JournalReaderCharacter } from '../../../shared/wow-companion-journal-reader'
import type { JournalAnnotation, MemoryCharacter } from '../../../shared/wow-companion-memory'

import { getElectronEventaContext, useElectronEventaInvoke } from '@wow-companion/electron-vueuse'
import { Button, FieldCheckbox, FieldSelect } from '@wow-companion/ui'
import { is } from 'valibot'
import { computed, inject, nextTick, onScopeDispose, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { routeLocationKey } from 'vue-router'

import WowAgreements from '../../components/wow-agreements.vue'
import WowJournalAnnotation from '../../components/wow-journal-annotation.vue'
import WowJournalEntryVoice from '../../components/wow-journal-entry-voice.vue'

import { wowJournalListCharacters, wowJournalReadPage, wowJournalSetRecallEnabled, wowMemoryCleared } from '../../../shared/eventa/wow-companion-memory'
import { wowJournalResolve } from '../../../shared/eventa/wow-journal-question'
import { affinityRequirement } from '../../../shared/wow-companion-memory'
import { journalReferenceSchema } from '../../../shared/wow-journal-question'

const { t, locale } = useI18n()
const key = 'wow-companion.journal'
const memory = 'wow-companion.memory'
const listCharacters = useElectronEventaInvoke(wowJournalListCharacters)
const readPage = useElectronEventaInvoke(wowJournalReadPage)
const saveRecall = useElectronEventaInvoke(wowJournalSetRecallEnabled)
const characters = shallowRef<JournalReaderCharacter[]>([])
const selected = ref('')
const agreementsOpen = ref(false)
const journal = shallowRef<JournalPage | null>(null)
const busy = ref(true)
const failed = ref(false)
const favoritesOnly = ref(false)
const missingReference = ref(false)
const route = inject(routeLocationKey, null)
const resolveReference = useElectronEventaInvoke(wowJournalResolve)
const journalPanel = useTemplateRef<HTMLDivElement>('journalPanel')
const pendingRecall = ref(new Set<string>())
const failedRecall = ref(new Set<string>())
let request = 0

function characterKey(character: MemoryCharacter) {
  return JSON.stringify([character.game, character.account, character.guid])
}

const active = computed(() => characters.value.find(row => characterKey(row.character) === selected.value))
const displayName = computed(() => active.value?.name || t(`${key}.unknown-character`))
const options = computed(() => characters.value.map(row => ({
  value: characterKey(row.character),
  label: [row.name || t(`${key}.unknown-character`), row.realm, t(`${memory}.game.${row.character.game}`)].filter(Boolean).join(' · '),
})))
const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'long' }))
const timeFormat = computed(() => new Intl.DateTimeFormat(locale.value, { timeStyle: 'short' }))
const dates = computed(() => journal.value?.days.map(day => ({
  value: day,
  label: dateFormat.value.format(new Date(`${day}T12:00:00`)),
})) ?? [])
const nextLevel = computed(() => journal.value?.progress && affinityRequirement(journal.value.progress.level))

function recallKey(entry: JournalEntry) {
  return JSON.stringify([selected.value, entry.id, entry.revision])
}

async function toggleFavorites() {
  favoritesOnly.value = !favoritesOnly.value
  journal.value = null
  await load()
}

function annotationSaved(character: MemoryCharacter, id: string, revision: string, value: JournalAnnotation) {
  if (!journal.value || characterKey(character) !== selected.value)
    return
  if (favoritesOnly.value && !value.favorite) {
    void load()
    return
  }
  journal.value = { ...journal.value, rows: journal.value.rows.map(entry =>
    entry.id === id && entry.revision === revision ? { ...entry, annotation: value } : entry) }
}

async function setRecall(entry: JournalEntry, enabled: boolean) {
  const player = active.value
  const id = recallKey(entry)
  if (!player || entry.recallEnabled === undefined || pendingRecall.value.has(id))
    return
  pendingRecall.value.add(id)
  failedRecall.value.delete(id)
  try {
    const saved = await saveRecall({ character: player.character, id: entry.id, revision: entry.revision, enabled })
    if (!saved) {
      failedRecall.value.add(id)
      return
    }
    if (!journal.value || selected.value !== characterKey(player.character))
      return
    journal.value = {
      ...journal.value,
      rows: journal.value.rows.map(row => row.id === entry.id && row.revision === entry.revision ? { ...row, recallEnabled: enabled } : row),
    }
  }
  catch {
    failedRecall.value.add(id)
  }
  finally {
    pendingRecall.value.delete(id)
  }
}

async function load(day?: string, after?: string, focus?: string) {
  if (!active.value)
    return
  const current = ++request
  failed.value = false
  busy.value = true
  const previous = journal.value
  if (previous && !after && day !== previous.day)
    journal.value = { ...previous, day: day ?? null, rows: [], next: null }
  try {
    const result = await readPage({ character: active.value.character, day, after, ...(favoritesOnly.value ? { favoritesOnly: true } : {}), ...(focus ? { focus } : {}) })
    if (current !== request)
      return
    journal.value = after && previous ? { ...result, rows: [...previous.rows, ...result.rows] } : result
    if (focus) {
      await nextTick()
      if (current !== request)
        return
      const article = journalPanel.value?.querySelector<HTMLElement>(`[data-journal-entry="${focus}"]`)
      missingReference.value = !article
      article?.focus()
      article?.scrollIntoView({ block: 'nearest' })
    }
  }
  catch {
    if (current === request)
      failed.value = true
  }
  finally {
    if (current === request)
      busy.value = false
  }
}

async function selectCharacter(value: string | undefined) {
  if (!value)
    return
  selected.value = value
  journal.value = null
  await load()
}

async function refresh(reference?: string) {
  const current = ++request
  busy.value = true
  failed.value = false
  missingReference.value = false
  try {
    const result = await listCharacters()
    if (current !== request)
      return
    characters.value = result
    if (reference) {
      const anchor = is(journalReferenceSchema, reference) ? await resolveReference(reference) : null
      if (current !== request)
        return
      if (anchor && result.some(item => characterKey(item.character) === characterKey(anchor.character))) {
        selected.value = characterKey(anchor.character)
        favoritesOnly.value = false
        journal.value = null
        await load(anchor.day, undefined, anchor.id)
        return
      }
      missingReference.value = true
    }
    if (active.value)
      await load(journal.value?.day ?? undefined)
    else if (result[0])
      await selectCharacter(characterKey(result[0].character))
    else
      journal.value = null
  }
  catch {
    if (current === request)
      failed.value = true
  }
  finally {
    if (current === request)
      busy.value = false
  }
}

function heading(entry: JournalEntry) {
  return t(`${key}.headings.${entry.fact.kind === 'instance-run' ? entry.fact.instanceType : entry.fact.kind}`)
}

const stopCleared = getElectronEventaContext().on(wowMemoryCleared, () => {
  journal.value = null
  characters.value = []
  selected.value = ''
  void refresh()
})
watch(() => route?.query.ref, value => void refresh(typeof value === 'string' ? value : undefined), { immediate: true })
onScopeDispose(() => {
  request++
  stopCleared()
})
</script>

<template>
  <div ref="journalPanel" :class="['mx-auto min-w-0 w-full max-w-3xl space-y-4 pb-6']" :aria-busy="busy">
    <p v-if="missingReference" role="status" class="text-sm">
      {{ t('wow-journal-voice.annotations.missing') }}
    </p>
    <div :class="['flex flex-wrap items-end gap-3']">
      <FieldSelect
        v-if="options.length" :model-value="selected" :options="options" layout="vertical"
        :class="['min-w-0 flex-[1_1_13rem]']" select-class="[&>div:first-child]:truncate"
        :label="t(`${memory}.affinity.character`)" @update:model-value="selectCharacter"
      />
      <FieldSelect
        v-if="dates.length && !favoritesOnly" :model-value="journal?.day ?? undefined" :options="dates" layout="vertical"
        :class="['min-w-0 flex-[1_1_10rem]']"
        :label="t(`${key}.day`)" @update:model-value="value => load(value)"
      />
      <Button size="sm" :disabled="busy" @click="refresh()">
        {{ t(`${key}.refresh`) }}
      </Button>
      <Button v-if="active" size="sm" :aria-pressed="favoritesOnly" :disabled="busy" @click="toggleFavorites">
        {{ t('wow-journal-voice.annotations.filter') }}
      </Button>
    </div>
    <p v-if="failed" role="alert" :class="['rounded-xl bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950/40 dark:text-red-200']">
      {{ t(`${key}.error`) }}
    </p>
    <p v-if="busy" role="status" :class="['text-sm text-neutral-500 dark:text-neutral-400']">
      {{ t(`${key}.loading`) }}
    </p>
    <p v-else-if="!failed && !characters.length" :class="['rounded-xl bg-neutral-100 p-4 dark:bg-neutral-800']">
      {{ t(`${key}.empty-characters`) }}
    </p>
    <template v-if="active && journal">
      <div>
        <Button type="button" size="sm" :aria-expanded="agreementsOpen" @click="agreementsOpen = !agreementsOpen">
          {{ t('wow-agreements.title') }}
        </Button>
        <WowAgreements v-if="agreementsOpen" :key="selected" :character="active.character" />
      </div>
      <div v-if="journal.progress" :class="['flex flex-wrap items-center gap-x-3 gap-y-1 text-sm']">
        <span :class="['font-medium text-primary-700 dark:text-primary-300']">
          {{ t(`${memory}.affinity.level`, { level: journal.progress.level }) }}
        </span>
        <span v-if="nextLevel">
          {{ t(`${memory}.affinity.progress`, { count: journal.progress.interactions, required: nextLevel.interactions }) }}
        </span>
        <span v-else>{{ t(`${memory}.affinity.maximum`) }}</span>
        <span v-if="nextLevel && journal.progress.interactions >= nextLevel.interactions && journal.progress.characterLevel < nextLevel.characterLevel">
          {{ t(`${memory}.affinity.gate`, { level: nextLevel.characterLevel }) }}
        </span>
      </div>
      <p v-if="!journal.rows.length && !busy && !failed">
        {{ t(favoritesOnly ? 'wow-journal-voice.annotations.empty' : `${key}.empty-day`) }}
      </p>
      <ol v-if="journal.rows.length" :class="['flex flex-col gap-4']">
        <li v-for="entry in journal.rows" :key="recallKey(entry)">
          <article
            :data-journal-entry="entry.id" tabindex="-1"
            :class="[
              'min-w-0 space-y-3 rounded-xl border p-4 [overflow-wrap:anywhere]',
              entry.fact.kind === 'promotion'
                ? 'border-primary-300 bg-primary-50 dark:border-primary-700 dark:bg-primary-950/40'
                : 'border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900',
            ]"
          >
            <header :class="['flex flex-wrap items-baseline justify-between gap-2']">
              <h2 :class="['text-base font-semibold']">
                {{ heading(entry) }}
              </h2>
              <time :datetime="new Date(entry.occurredAt).toISOString()" :class="['text-xs text-neutral-600 tabular-nums dark:text-neutral-400']">
                {{ favoritesOnly ? dateFormat.format(entry.occurredAt) : '' }} {{ timeFormat.format(entry.occurredAt) }}
              </time>
            </header>
            <WowJournalEntryVoice :entry="entry" :character="active.character" :character-name="displayName" />
            <dl v-if="entry.fact.kind === 'selected-chat'" :class="['space-y-1 border-l-2 border-neutral-200 pl-3 text-sm dark:border-neutral-700']">
              <dt :class="['font-medium']">
                {{ displayName }}
              </dt>
              <dd :class="['whitespace-pre-wrap']">
                {{ entry.fact.userText }}
              </dd>
              <dt :class="['pt-1 font-medium']">
                {{ t(`${key}.companion`) }}
              </dt>
              <dd :class="['whitespace-pre-wrap']">
                {{ entry.fact.assistantText }}
              </dd>
            </dl>
            <div v-if="entry.fact.kind === 'instance-run' && entry.fact.equipment.length" :class="['text-sm']">
              <h3 :class="['mb-1 font-medium']">
                {{ t(`${key}.worn-gear`) }}
              </h3>
              <ul :class="['space-y-1']">
                <li v-for="item in entry.fact.equipment" :key="item.slot" :class="['flex flex-wrap items-baseline gap-x-2']">
                  <span :class="['text-neutral-600 dark:text-neutral-400']">{{ t(`wow-companion.equipment-swaps.slots.${item.slot}`) }}</span>
                  <span>{{ item.name || t(`${memory}.facts.unknown-equipment`, { id: item.itemID }) }}</span>
                </li>
              </ul>
            </div>
            <FieldCheckbox
              v-if="entry.recallEnabled !== undefined" :model-value="entry.recallEnabled"
              :label="t(`${key}.allow-recall`)" :disabled="busy || pendingRecall.has(recallKey(entry))"
              @update:model-value="enabled => setRecall(entry, enabled)"
            />
            <p v-if="failedRecall.has(recallKey(entry))" role="alert" :class="['text-sm text-red-700 dark:text-red-300']">
              {{ t(`${key}.recall-save-error`) }}
            </p>
            <WowJournalAnnotation :entry="entry" :character="active.character" @saved="annotationSaved" />
          </article>
        </li>
      </ol>
      <Button v-if="journal.next" :disabled="busy" @click="load(journal.day ?? undefined, journal.next)">
        {{ t(favoritesOnly ? 'wow-journal-voice.annotations.more' : `${key}.more`) }}
      </Button>
    </template>
  </div>
</template>

<route lang="yaml">
meta:
  layout: settings
  titleKey: wow-companion.journal.title
  subtitleKey: settings.title
  descriptionKey: wow-companion.journal.description
  icon: i-solar:book-bookmark-bold-duotone
  settingsEntry: true
  order: 13.1
  stageTransition:
    name: slide
</route>
