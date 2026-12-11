<script setup lang="ts">
import type { Agreement, AgreementCommand, AgreementResult } from '../../shared/wow-agreements'
import type { MemoryCharacter } from '../../shared/wow-companion-memory'

import { useElectronEventaInvoke } from '@wow-companion/electron-vueuse'
import { Button } from '@wow-companion/ui'
import { computed, onMounted, onScopeDispose, ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'

import { wowAgreementChange, wowAgreementRead } from '../../shared/eventa/wow-agreements'

const props = defineProps<{ character: MemoryCharacter }>()
const { t } = useI18n()
const read = useElectronEventaInvoke(wowAgreementRead)
const change = useElectronEventaInvoke(wowAgreementChange)
const rows = shallowRef<Agreement[]>([])
const active = computed(() => rows.value.filter(row => row.status === 'active'))
const finished = computed(() => rows.value.filter(row => row.status !== 'active').sort((a, b) => b.updatedAt - a.updatedAt))
const title = ref('')
const target = ref('')
const edit = shallowRef<Agreement>()
const busy = ref(false)
const ready = ref(false)
const error = ref<AgreementResult | 'error'>()
let draftId = crypto.randomUUID()
let epoch = 0
let timer: ReturnType<typeof setInterval>

async function refresh() {
  const token = ++epoch
  try {
    const result = await read(props.character)
    if (token === epoch) {
      rows.value = result
      ready.value = true
      if (error.value === 'error')
        error.value = undefined
    }
  }
  catch {
    if (token === epoch)
      error.value = 'error'
  }
}

function fill(row?: Agreement) {
  edit.value = row
  title.value = row?.title ?? ''
  target.value = row?.target ?? ''
  error.value = undefined
  draftId = crypto.randomUUID()
}

async function submit(operation: AgreementCommand['operation'], row?: Agreement) {
  if (busy.value)
    return
  busy.value = true
  error.value = undefined
  try {
    const result = await change({ character: props.character, command: {
      id: row?.id ?? draftId,
      revision: row?.revision ?? null,
      operation,
      title: title.value.trim() || null,
      target: target.value.trim() || null,
    } })
    if (result === 'saved') {
      if (operation === 'create' || edit.value?.id === row?.id)
        fill()
    }
    else {
      error.value = result
    }
    await refresh()
  }
  catch {
    error.value = 'error'
  }
  finally { busy.value = false }
}

onMounted(() => {
  void refresh()
  timer = setInterval(() => {
    if (!busy.value && document.visibilityState === 'visible')
      void refresh()
  }, 10_000)
})
onScopeDispose(() => {
  ++epoch
  clearInterval(timer)
})
</script>

<template>
  <section :aria-label="t('wow-agreements.title')" class="pt-3 space-y-3">
    <p v-if="error" role="alert" class="text-sm text-red-700 dark:text-red-300">
      {{ t(`wow-agreements.${error}`) }}
    </p>
    <Button v-if="!ready && error" size="sm" @click="refresh">
      {{ t('wow-companion.journal.refresh') }}
    </Button>
    <template v-if="ready">
      <p class="text-sm font-medium">
        {{ t('wow-agreements.active', { count: active.length }) }}
      </p>
      <ul class="space-y-2">
        <li v-for="row in active" :key="row.id" class="flex flex-wrap items-center gap-2">
          <div class="min-w-0 flex-1 break-words">
            {{ row.title }} <span v-if="row.target" class="text-sm opacity-70">· {{ row.target }}</span>
          </div>
          <Button v-if="!row.target" size="sm" :disabled="busy" @click="submit('complete', row)">
            {{ t('wow-agreements.complete') }}
          </Button>
          <Button size="sm" :disabled="busy" @click="fill(row)">
            {{ t('wow-agreements.edit') }}
          </Button>
          <Button size="sm" :disabled="busy" @click="submit('cancel', row)">
            {{ t('wow-agreements.cancel') }}
          </Button>
        </li>
      </ul>
      <form v-if="edit || active.length < 3" class="grid gap-2" @submit.prevent="submit(edit ? 'edit' : 'create', edit)">
        <label class="grid gap-1 text-sm">
          {{ t('wow-agreements.text') }}
          <input v-model="title" maxlength="500" required class="border rounded-lg bg-transparent px-2 py-1.5">
        </label>
        <label class="grid gap-1 text-sm">
          {{ t('wow-agreements.map') }}
          <input v-model="target" maxlength="160" class="border rounded-lg bg-transparent px-2 py-1.5">
        </label>
        <div class="flex gap-2">
          <Button type="submit" size="sm" :disabled="busy || !title.trim()">
            {{ t(edit ? 'wow-agreements.save' : 'wow-agreements.create') }}
          </Button>
          <Button v-if="edit" type="button" size="sm" @click="fill()">
            {{ t('wow-agreements.discard') }}
          </Button>
        </div>
      </form>
      <p v-else class="text-sm">
        {{ t('wow-agreements.full') }}
      </p>
      <details v-if="finished.length">
        <summary>{{ t('wow-agreements.history') }}</summary>
        <ul class="pt-2 text-sm space-y-1">
          <li v-for="row in finished" :key="row.id" class="break-words">
            {{ row.title }} · {{ t(`wow-agreements.${row.status}`) }}
          </li>
        </ul>
      </details>
    </template>
  </section>
</template>
