<script setup lang="ts">
import type { BlueEntry, BluePersonal, BlueReport, BlueSource } from '../../shared/wow-blue-posts'

import { useIntervalFn, useTimeoutFn } from '@vueuse/core'
import { getElectronEventaContext, useElectronEventaInvoke } from '@wow-companion/electron-vueuse'
import { Button, GhostButton, Select } from '@wow-companion/ui'
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'

import { wowBlueAction, wowBluePersonal, wowBlueRead } from '../../shared/eventa/wow-blue-posts'

const { t, locale } = useI18n()
const tn = (key: string) => t(`wow-companion.blue-posts.${key}`)
const route = useRoute()
const view = computed(() => route.query.view === 'prompt' || route.query.view === 'startup' ? route.query.view : 'week')
const read = useElectronEventaInvoke(wowBlueRead)
const action = useElectronEventaInvoke(wowBlueAction)
const report = shallowRef<BlueReport>()
const personalUpdate = shallowRef<BluePersonal | null>()
const expanded = ref(false)
const previewCount = 2
const failed = ref(false)
const linkError = ref(false)
const attempt = ref(0)

const promptSeconds = 5
const remaining = ref(promptSeconds)
const answered = ref(false)
const tick = useIntervalFn(() => remaining.value--, 1000, { immediate: false })
const timeout = useTimeoutFn(() => answer('dismiss'), promptSeconds * 1000, { immediate: false })
const hasHotfix = computed(() => report.value?.entries.some(entry => entry.hotfix))

function stopCountdown() {
  tick.pause()
  timeout.stop()
}

async function answer(type: 'accept' | 'dismiss') {
  if (answered.value)
    return

  answered.value = true
  stopCountdown()
  await action({ type })
}

const categories = ['class', 'game', 'other'] as const
const categoryFilters = ['all', ...categories] as const
const category = ref<BlueEntry['category'] | 'all'>('all')
const edition = ref<BlueEntry['game'] | 'all'>('all')
const source = ref<BlueSource | 'all'>('all')
const editionOptions = computed(() => (['all', 'forever', 'retail', 'classic', 'general'] as const)
  .map(value => ({ value, label: tn(`edition.${value}`) })))
const sourceOptions = computed(() => (['all', 'china', 'news', 'forums'] as const)
  .map(value => ({ value, label: tn(`source.${value}`) })))

function resetFilters() {
  category.value = 'all'
  edition.value = 'all'
  source.value = 'all'
}

function matches(post: Pick<BlueEntry, 'source' | 'game'>, group: BlueEntry['category']) {
  return (category.value === 'all' || category.value === group)
    && (source.value === 'all' || source.value === post.source)
    && (edition.value === 'all' || edition.value === post.game)
}

const personal = computed(() => {
  // A live null clears the character, even if the report arrives later with an older snapshot.
  const current = personalUpdate.value === undefined ? report.value?.personal : personalUpdate.value
  if (current?.changes.length && matches(current, 'class'))
    return current
})

watch(personal, () => {
  expanded.value = false
})

watch([view, attempt], async ([mode], _, onCleanup) => {
  let cancelled = false
  personalUpdate.value = undefined
  const unsubscribe = mode === 'prompt'
    ? undefined
    : getElectronEventaContext().on(wowBluePersonal, ({ body }) => {
        if (!cancelled)
          personalUpdate.value = body ?? null
      })
  onCleanup(() => {
    cancelled = true
    unsubscribe?.()
    stopCountdown()
  })
  report.value = undefined
  failed.value = false
  linkError.value = false
  answered.value = false
  remaining.value = promptSeconds
  resetFilters()

  try {
    const result = await read({ view: mode === 'prompt' ? 'startup' : mode })
    if (cancelled)
      return

    report.value = result
    if (mode !== 'prompt')
      return
    if (!result.entries.length)
      return answer('dismiss')

    // The native window stays hidden until its text has rendered. Loading time
    // must never consume the reader's five seconds.
    await nextTick()
    if (cancelled)
      return
    await action({ type: 'ready' })
    if (!cancelled && !answered.value) {
      tick.resume()
      timeout.start()
    }
  }
  catch {
    if (cancelled)
      return
    if (mode === 'prompt')
      return answer('dismiss')
    failed.value = true
  }
}, { immediate: true })

const timeZone = 'Asia/Shanghai'
const dayFormat = computed(() => new Intl.DateTimeFormat(locale.value, { timeZone, dateStyle: 'full' }))
const stamp = computed(() => new Intl.DateTimeFormat(locale.value, { timeZone, dateStyle: 'medium', timeStyle: 'short' }))
const unavailable = computed(() => new Intl.ListFormat(locale.value).format(
  report.value?.unavailable.map(name => tn(`source.${name}`)) ?? [],
))
const days = computed(() => {
  const grouped = new Map<string, BlueEntry[]>()
  const entries = (report.value?.entries ?? []).filter(entry => matches(entry, entry.category))

  for (const entry of entries.sort((a, b) => b.publishedAt - a.publishedAt)) {
    const date = dayFormat.value.format(entry.publishedAt)
    if (!grouped.has(date))
      grouped.set(date, [])
    grouped.get(date)?.push(entry)
  }
  return Array.from(grouped, ([date, rows]) => ({
    date,
    sections: categories.map(key => ({ key, posts: rows.filter(row => row.category === key) }))
      .filter(section => section.posts.length),
  }))
})

async function openOriginal(url: string) {
  linkError.value = false
  try {
    await action({ type: 'link', url })
  }
  catch {
    linkError.value = true
  }
}
</script>

<template>
  <main
    :class="[
      'h-dvh flex flex-col overflow-hidden',
      'bg-white text-neutral-900 dark:bg-neutral-900 dark:text-neutral-100',
    ]"
  >
    <section
      v-if="view === 'prompt' && report"
      role="dialog" aria-labelledby="question"
      :class="['h-full flex flex-col justify-between gap-2 px-5 py-4']"
      @keydown.esc="answer('dismiss')"
    >
      <header :class="['flex items-center gap-2 text-sm font-semibold', 'text-primary-700 dark:text-primary-300']">
        <span :class="['i-solar:bell-bold-duotone text-xl']" />
        {{ tn('title') }}
        <span :class="['ml-auto text-xs font-normal tabular-nums', 'text-neutral-500 dark:text-neutral-400']">
          {{ t('wow-companion.blue-posts.prompt.countdown', { seconds: remaining }) }}
        </span>
      </header>
      <h1 id="question" :class="['font-medium leading-snug']">
        {{ tn(hasHotfix ? 'prompt.hotfix' : 'prompt.updates') }}
      </h1>
      <div :class="['flex items-center gap-2']">
        <span :class="['mr-auto text-sm text-neutral-600 dark:text-neutral-400']">
          {{ t('wow-companion.blue-posts.total', report.entries.length) }}
        </span>
        <Button variant="primary" color="primary" :class="['min-w-18']" :disabled="answered" @click="answer('accept')">
          {{ tn('prompt.accept') }}
        </Button>
        <Button :class="['min-w-18']" :disabled="answered" @click="answer('dismiss')">
          {{ tn('prompt.dismiss') }}
        </Button>
      </div>
    </section>
    <div v-else-if="failed" role="alert" :class="['m-auto flex flex-col items-center gap-3']">
      {{ tn('error') }}
      <Button icon="i-solar:refresh-line-duotone" @click="attempt++">
        {{ tn('retry') }}
      </Button>
    </div>
    <p v-else-if="!report" role="status" :class="['m-auto flex items-center gap-2']">
      <span class="i-svg-spinners:ring-resize" />{{ tn('loading') }}
    </p>
    <template v-else>
      <header :class="['flex flex-col gap-3 px-6 py-4', 'border-b border-neutral-200 dark:border-neutral-800']">
        <div :class="['flex flex-wrap items-center gap-3']">
          <h1 :class="['flex items-center gap-2 text-xl font-semibold']">
            <span :class="['i-solar:document-text-bold-duotone text-2xl', 'text-primary-600 dark:text-primary-300']" />
            {{ tn(view) }}
          </h1>
          <span :class="['text-sm text-neutral-600 dark:text-neutral-400']">
            {{ t('wow-companion.blue-posts.total', report.entries.length) }}
          </span>
          <Button v-if="view === 'startup'" size="sm" :class="['ml-auto']" icon="i-solar:calendar-bold-duotone" @click="action({ type: 'week' })">
            {{ tn('week') }}
          </Button>
        </div>
        <p :class="['text-xs text-neutral-600 dark:text-neutral-400']">
          {{ stamp.formatRange(report.since, report.until) }} · {{ tn('timezone') }}
          <span v-if="report.updatedAt"> · {{ t('wow-companion.blue-posts.updated', { time: stamp.format(report.updatedAt) }) }}</span>
        </p>
        <div v-if="report.entries.length" :class="['flex flex-wrap items-center gap-2']">
          <div :class="['mr-auto flex flex-wrap gap-1']">
            <GhostButton
              v-for="item in categoryFilters" :key="item"
              :active="category === item" :aria-pressed="category === item" @click="category = item"
            >
              {{ tn(`category.${item}`) }}
            </GhostButton>
          </div>
          <div class="w-46">
            <Select v-model="edition" :options="editionOptions" />
          </div>
          <div class="w-54">
            <Select v-model="source" :options="sourceOptions" />
          </div>
        </div>
        <div v-if="unavailable" role="status" :class="['flex items-center gap-2 text-sm', 'text-amber-800 dark:text-amber-300']">
          <span class="i-solar:shield-warning-bold-duotone shrink-0" />
          {{ t('wow-companion.blue-posts.unavailable', { sources: unavailable }) }}
          <GhostButton v-if="view === 'week'" size="sm" :class="['ml-auto']" icon="i-solar:refresh-line-duotone" @click="attempt++">
            {{ tn('retry') }}
          </GhostButton>
        </div>
        <p v-if="linkError" role="alert" :class="['text-sm text-red-700 dark:text-red-300']">
          {{ tn('link-error') }}
        </p>
      </header>
      <div
        :key="[category, edition, source].join(':')"
        :class="['min-h-0 flex-1 overflow-y-auto px-6 py-5', 'bg-neutral-50 dark:bg-neutral-950']"
      >
        <section
          v-if="personal"
          aria-labelledby="personal-heading"
          :class="[
            'mb-5 select-text break-words rounded-xl border px-4 py-3',
            'border-primary-200 bg-primary-50 dark:border-primary-800 dark:bg-primary-900/20',
          ]"
        >
          <div :class="['flex flex-wrap items-center gap-2']">
            <h2 id="personal-heading" :class="['flex items-center gap-2 font-semibold', 'text-primary-800 dark:text-primary-200']">
              <span class="i-solar:shield-star-bold-duotone" />{{ tn('personal.title') }}
            </h2>
            <span :class="['text-sm font-medium']">{{ personal.name }} · {{ tn(`personal.classes.${personal.token}`) }}</span>
            <GhostButton size="sm" :class="['ml-auto']" icon="i-solar:square-arrow-right-up-line-duotone" @click="openOriginal(personal.url)">
              {{ tn('original') }}
            </GhostButton>
          </div>
          <p :class="['mt-1 text-xs text-neutral-600 dark:text-neutral-400']">
            {{ dayFormat.format(personal.publishedAt) }} · {{ tn(`edition.${personal.game}`) }} · {{ tn(`source.${personal.source}`) }}
          </p>
          <ul id="personal-changes" :class="['mt-2 list-disc pl-5 text-sm leading-relaxed']">
            <li v-for="(change, index) in expanded ? personal.changes : personal.changes.slice(0, previewCount)" :key="index" class="whitespace-pre-line">
              {{ change }}
            </li>
          </ul>
          <GhostButton
            v-if="personal.changes.length > previewCount"
            size="sm" :class="['mt-2']" :aria-expanded="expanded" aria-controls="personal-changes"
            :icon="expanded ? 'i-solar:alt-arrow-up-linear' : 'i-solar:alt-arrow-down-linear'" @click="expanded = !expanded"
          >
            {{ expanded ? tn('personal.collapse') : t('wow-companion.blue-posts.personal.expand', { count: personal.changes.length }) }}
          </GhostButton>
        </section>
        <div v-if="!days.length && !personal" :class="['flex flex-col items-center gap-3 py-12', 'text-sm text-neutral-600 dark:text-neutral-400']">
          <template v-if="report.entries.length">
            {{ tn('no-match') }}
            <Button @click="resetFilters">
              {{ tn('reset') }}
            </Button>
          </template>
          <template v-else>
            {{ tn(unavailable ? 'missing' : 'empty') }}
          </template>
        </div>
        <section v-for="day in days" :key="day.date" :class="['mb-7 last:mb-0']">
          <h2 :class="['flex items-center gap-2 text-lg font-semibold']">
            <span class="i-solar:calendar-bold-duotone" />{{ day.date }}
          </h2>
          <div v-for="section in day.sections" :key="section.key" :class="['mt-3 flex flex-col gap-2']">
            <h3 :class="['text-sm font-semibold', 'text-primary-700 dark:text-primary-300']">
              {{ tn(`category.${section.key}`) }}
            </h3>
            <article
              v-for="post in section.posts" :key="post.id"
              :class="[
                'select-text break-words rounded-xl border px-4 py-3',
                'border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900',
              ]"
            >
              <div :class="['flex flex-wrap items-center gap-2 text-xs', 'text-neutral-600 dark:text-neutral-400']">
                <span v-if="post.hotfix" :class="['rounded-md px-2 py-1 font-medium', 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200']">
                  {{ tn('hotfix') }}
                </span>
                {{ tn(`edition.${post.game}`) }} · {{ tn(`source.${post.source}`) }}
                <GhostButton
                  size="sm" :class="['ml-auto']" :aria-label="`${tn('original')} · ${post.title}`"
                  icon="i-solar:square-arrow-right-up-line-duotone" @click="openOriginal(post.url)"
                >
                  {{ tn('original') }}
                </GhostButton>
              </div>
              <h4 :class="['mt-1 font-semibold']">
                {{ post.title }}
              </h4>
              <p v-if="post.summary && post.summary !== post.title" :class="['mt-2 whitespace-pre-line text-sm leading-relaxed', 'text-neutral-700 dark:text-neutral-300']">
                {{ post.summary }}
              </p>
            </article>
          </div>
        </section>
      </div>
    </template>
  </main>
</template>

<route lang="yaml">
meta:
  layout: plain
  titleKey: wow-companion.blue-posts.title
</route>
