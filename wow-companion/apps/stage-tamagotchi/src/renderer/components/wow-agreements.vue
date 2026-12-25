<script setup lang="ts">
import type { AgreementCommand, AgreementGoal, AgreementResult, AgreementView } from '../../shared/wow-agreements'
import type { MemoryCharacter } from '../../shared/wow-companion-memory'

import { useElectronEventaInvoke } from '@wow-companion/electron-vueuse'
import { Button, FieldSelect, Input } from '@wow-companion/ui'
import { safeParse } from 'valibot'
import { computed, onMounted, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { wowAgreementChange, wowAgreementRead } from '../../shared/eventa/wow-agreements'
import { agreementGoalSchema } from '../../shared/wow-agreements'
import { agreementProgressText } from '../utils/wow-agreements'

const props = defineProps<{ character: MemoryCharacter }>()
const { t } = useI18n()
const read = useElectronEventaInvoke(wowAgreementRead)
const change = useElectronEventaInvoke(wowAgreementChange)
const rows = shallowRef<AgreementView[]>([])
const active = computed(() => rows.value.filter(row => row.status === 'active'))
const finished = computed(() => rows.value.filter(row => row.status !== 'active').sort((a, b) => b.updatedAt - a.updatedAt))
const title = ref('')
const target = ref('')
const kind = ref<'manual' | 'map' | AgreementGoal['kind']>('manual')
const kinds = computed(() => (['manual', 'map', 'level', 'gold', 'item', 'quest', 'profession'] as const)
  .map(value => ({ value, label: t(`wow-agreements.kinds.${value}`) })))
const amount = ref<number>()
const subjectId = ref<number>()
const profession = ref('')
const edit = shallowRef<AgreementView>()
const busy = ref(false)
const ready = ref(false)
const error = ref<AgreementResult | 'error'>()
let draftId = crypto.randomUUID()
let epoch = 0
let timer: ReturnType<typeof setInterval>

const goal = computed(() => {
  if (kind.value === 'manual' || kind.value === 'map')
    return null
  const value = kind.value === 'quest'
    ? { kind: kind.value, questId: subjectId.value }
    : {
        kind: kind.value,
        amount: amount.value,
        ...(kind.value === 'item' && { itemId: subjectId.value }),
        ...(kind.value === 'profession' && { profession: profession.value.trim() }),
      }
  const result = safeParse(agreementGoalSchema, value)
  return result.success ? result.output : undefined
})
const valid = computed(() => !!title.value.trim() && goal.value !== undefined && (kind.value !== 'map' || !!target.value.trim()))

// An item and a quest can share the same number. Never carry one goal's
// identifiers or quantities into another when the player changes the type.
watch(kind, () => {
  target.value = ''
  amount.value = undefined
  subjectId.value = undefined
  profession.value = ''
}, { flush: 'sync' })

async function refresh() {
  const token = ++epoch
  try {
    const result = await read({ ...props.character })
    if (token !== epoch)
      return
    rows.value = result
    ready.value = true
    if (edit.value && !active.value.some(row => row.id === edit.value?.id && row.revision === edit.value?.revision)) {
      fill()
      error.value = 'stale'
    }
    if (error.value === 'error')
      error.value = undefined
  }
  catch {
    if (token === epoch)
      error.value = 'error'
  }
}

function fill(row?: AgreementView) {
  edit.value = row
  title.value = row?.title ?? ''
  const saved = row?.goal
  kind.value = saved?.kind ?? (row?.target ? 'map' : 'manual')
  target.value = row?.target ?? ''
  amount.value = saved && saved.kind !== 'quest' ? saved.amount : undefined
  subjectId.value = saved?.kind === 'item' ? saved.itemId : saved?.kind === 'quest' ? saved.questId : undefined
  profession.value = saved?.kind === 'profession' ? saved.profession : ''
  error.value = undefined
  draftId = crypto.randomUUID()
}

async function submit(operation: AgreementCommand['operation'], row?: AgreementView) {
  const writing = operation === 'edit' || operation === 'create'
  if (busy.value || (writing && !valid.value))
    return
  const token = ++epoch
  busy.value = true
  error.value = undefined
  try {
    const result = await change({ character: { ...props.character }, command: {
      id: row?.id ?? draftId,
      revision: row?.revision ?? null,
      operation,
      title: writing ? title.value.trim() : null,
      target: writing && kind.value === 'map' ? target.value.trim() : null,
      goal: writing ? goal.value : null,
    } })
    if (token !== epoch)
      return
    if (result === 'saved') {
      if (operation === 'create' || edit.value?.id === row?.id)
        fill()
    }
    else {
      error.value = result
    }
  }
  catch {
    if (token === epoch)
      error.value = 'error'
    return
  }
  finally {
    if (token === epoch)
      busy.value = false
  }
  await refresh()
}

watch(() => JSON.stringify([props.character.game, props.character.account, props.character.guid]), () => {
  rows.value = []
  ready.value = false
  busy.value = false
  fill()
  void refresh()
}, { immediate: true, flush: 'sync' })

onMounted(() => {
  timer = setInterval(() => {
    if (!busy.value && document.visibilityState === 'visible')
      void refresh()
  }, 3000)
})
onScopeDispose(() => {
  ++epoch
  clearInterval(timer)
})
</script>

<template>
  <section :aria-label="t('wow-agreements.title')" :class="['min-w-0 pt-3 space-y-3']">
    <p v-if="error" role="alert" :class="['text-sm text-red-700 dark:text-red-300']">
      {{ t(`wow-agreements.${error}`) }}
    </p>
    <Button v-if="!ready && error" size="sm" @click="refresh">
      {{ t('wow-companion.journal.refresh') }}
    </Button>
    <template v-if="ready">
      <p :class="['text-sm font-medium']">
        {{ t('wow-agreements.active', { count: active.length }) }}
      </p>
      <ul :class="['space-y-3']">
        <li v-for="row in active" :key="row.id" :class="['flex flex-wrap items-center gap-2']">
          <div :class="['min-w-0 flex-auto break-words']">
            <p>{{ row.title }}</p>
            <p v-if="row.target || row.goal" :class="['text-sm opacity-80']">
              {{ agreementProgressText(row, t) }}
            </p>
            <p v-if="(row.goal || row.target) && row.canConfirm" :class="['text-xs opacity-75']">
              {{ t('wow-agreements.unavailable') }}
            </p>
          </div>
          <div :class="['flex flex-wrap gap-2']">
            <Button v-if="row.canConfirm ?? (!row.target && !row.goal)" size="sm" :disabled="busy" @click="submit('complete', row)">
              {{ t('wow-agreements.complete') }}
            </Button>
            <Button size="sm" :disabled="busy" @click="fill(row)">
              {{ t('wow-agreements.edit') }}
            </Button>
            <Button size="sm" :disabled="busy" @click="submit('cancel', row)">
              {{ t('wow-agreements.cancel') }}
            </Button>
          </div>
        </li>
      </ul>
      <form v-if="edit || active.length < 3" :class="['grid min-w-0 gap-3']" @submit.prevent="submit(edit ? 'edit' : 'create', edit)">
        <label :class="['grid min-w-0 gap-1 text-sm']">
          {{ t('wow-agreements.text') }}
          <Input v-model="title" maxlength="500" required :disabled="busy" />
        </label>
        <FieldSelect v-model="kind" :label="t('wow-agreements.track')" :options="kinds" layout="vertical" :disabled="busy" />
        <label v-if="kind === 'map'" :class="['grid min-w-0 gap-1 text-sm']">
          {{ t('wow-agreements.destination') }}
          <Input v-model="target" maxlength="160" required :disabled="busy" />
        </label>
        <label v-if="kind === 'item' || kind === 'quest'" :class="['grid min-w-0 gap-1 text-sm']">
          {{ t(kind === 'item' ? 'wow-agreements.item-id' : 'wow-agreements.quest-id') }}
          <Input v-model="subjectId" type="number" min="1" max="2147483647" required :disabled="busy" />
        </label>
        <label v-if="kind === 'profession'" :class="['grid min-w-0 gap-1 text-sm']">
          {{ t('wow-agreements.profession-name') }}
          <Input v-model="profession" maxlength="192" required :disabled="busy" />
        </label>
        <label v-if="kind !== 'manual' && kind !== 'map' && kind !== 'quest'" :class="['grid min-w-0 gap-1 text-sm']">
          {{ t('wow-agreements.amount') }}
          <Input v-model="amount" type="number" min="1" required :disabled="busy" />
        </label>
        <div :class="['flex flex-wrap gap-2']">
          <Button type="submit" size="sm" :disabled="busy || !valid">
            {{ t(edit ? 'wow-agreements.save' : 'wow-agreements.create') }}
          </Button>
          <Button v-if="edit" type="button" size="sm" :disabled="busy" @click="fill()">
            {{ t('wow-agreements.discard') }}
          </Button>
        </div>
      </form>
      <p v-else :class="['text-sm']">
        {{ t('wow-agreements.full') }}
      </p>
      <details v-if="finished.length">
        <summary>{{ t('wow-agreements.history') }}</summary>
        <ul :class="['pt-2 text-sm space-y-1']">
          <li v-for="row in finished" :key="row.id" :class="['break-words']">
            {{ row.title }} · {{ t(`wow-agreements.${row.status}`) }}
            <span v-if="row.target || row.goal" :class="['opacity-75']"> · {{ agreementProgressText(row, t) }}</span>
          </li>
        </ul>
      </details>
    </template>
  </section>
</template>
