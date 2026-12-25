<script setup lang="ts">
import type { AdventureAction, AdventurePage } from '../../shared/wow-adventure'
import type { MemoryCharacter } from '../../shared/wow-companion-memory'

import { useElectronEventaInvoke } from '@wow-companion/electron-vueuse'
import { Button, FieldInput, FieldSelect } from '@wow-companion/ui'
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { wowItemStorageQuery } from '../../shared/eventa/wow-companion-item-storage'

const props = defineProps<{ character: MemoryCharacter, rows: AdventurePage['supplies'], saving: boolean }>()
const emit = defineEmits<{ change: [action: AdventureAction] }>()
const { t } = useI18n()
const query = useElectronEventaInvoke(wowItemStorageQuery)
const available = shallowRef<Array<{ value: string, label: string }>>([])
const item = ref('')
const title = ref('')
const minimum = ref('5')
let generation = 0

const valid = computed(() => /^[1-9]\d{0,9}$/.test(item.value) && Number(item.value) <= 2147483647
  && /^[1-9]\d{0,5}$/.test(minimum.value) && title.value.trim() && title.value.length <= 96
  && (props.rows.length < 30 || props.rows.some(row => row.itemID === Number(item.value))))

async function loadOptions() {
  const request = ++generation
  const results = new Map<number, string>()
  try {
    for (let offset = 0; offset < 1000; offset += 100) {
      const page = await query({ ...props.character, scope: 'bags', offset, limit: 100 })
      if (generation !== request)
        return
      for (const row of page.rows) {
        if (row.item.name)
          results.set(row.item.itemID, row.item.name)
      }
      if (offset + 100 >= page.total)
        break
    }
    available.value = [...results].map(([id, name]) => ({ value: String(id), label: name })).sort((a, b) => a.label.localeCompare(b.label))
  }
  catch {
    // A missing local catalogue does not prevent the player from entering an item ID.
    available.value = []
  }
}
watch(() => JSON.stringify(props.character), () => void loadOptions(), { immediate: true })
onScopeDispose(() => generation++)

function choose(value?: string) {
  if (!value)
    return
  item.value = value
  const rule = props.rows.find(row => row.itemID === Number(value))
  title.value = rule?.title ?? available.value.find(row => row.value === value)?.label.slice(0, 96) ?? ''
  minimum.value = String(rule?.minimum ?? 5)
}

function save() {
  if (valid.value)
    emit('change', { type: 'supply', itemID: Number(item.value), title: title.value.trim(), minimum: Number(minimum.value) })
}
</script>

<template>
  <section data-testid="adventure-supplies">
    <h2 class="flex items-center gap-2 font-semibold">
      <span class="i-solar:bag-bold-duotone" />{{ t('wow-adventure.supplies') }}
    </h2>
    <p class="text-sm text-neutral-500 dark:text-neutral-400">
      {{ t('wow-adventure.supplyHint') }}
    </p>
    <div v-for="row in rows" :key="row.itemID" class="flex flex-wrap items-center gap-2">
      <div class="mr-auto min-w-0">
        <p>{{ row.title }} · {{ row.count ?? '?' }} / {{ row.minimum }}</p>
        <p v-if="row.count === null" class="text-sm opacity-70">
          {{ t('wow-adventure.unavailable') }}
        </p>
        <p v-else-if="row.count < row.minimum" class="text-sm text-amber-700 dark:text-amber-300">
          {{ t('wow-adventure.short', { name: row.title, count: row.minimum - row.count }) }}
        </p>
      </div>
      <Button size="sm" :disabled="saving" @click="choose(String(row.itemID))">
        {{ t('wow-agreements.edit') }}
      </Button>
      <Button size="sm" :disabled="saving" @click="emit('change', { type: 'forget', itemID: row.itemID })">
        {{ t('wow-adventure.remove') }}
      </Button>
    </div>
    <form class="space-y-3" @submit.prevent="save">
      <FieldSelect
        v-if="available.length" :options="available" :model-value="item" layout="vertical"
        :label="t('wow-adventure.fromBag')" @update:model-value="choose"
      />
      <div class="grid gap-3 sm:grid-cols-3">
        <FieldInput v-model="item" :label="t('wow-adventure.item')" />
        <FieldInput v-model="title" :label="t('wow-adventure.name')" />
        <FieldInput v-model="minimum" :label="t('wow-adventure.minimum')" />
      </div>
      <Button type="submit" :disabled="saving || !valid">
        {{ t('wow-adventure.save') }}
      </Button>
    </form>
  </section>
</template>
