<script setup lang="ts">
import { useElectronEventaInvoke } from '@wow-companion/electron-vueuse'
import { Button } from '@wow-companion/ui'
import { safeParse } from 'valibot'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import { electronOpenSettings } from '../../../shared/eventa'
import { journalReferenceSchema } from '../../../shared/wow-journal-question'

const props = defineProps<{ result?: unknown }>()
const { t } = useI18n()
const open = useElectronEventaInvoke(electronOpenSettings)
const links = computed(() => {
  try {
    const payload = typeof props.result === 'string' ? JSON.parse(props.result) : props.result
    if (!Array.isArray(payload?.entries))
      return []
    return payload.entries.flatMap((row: { reference?: string, day?: string, fact?: { label?: string } }) =>
      safeParse(journalReferenceSchema, row.reference).success && typeof row.day === 'string'
        ? [{ reference: row.reference!, day: row.day, label: row.fact?.label || '' }]
        : [])
  }
  catch { return [] }
})
</script>

<template>
  <div v-if="links.length" class="flex flex-wrap gap-2">
    <Button v-for="link in links" :key="link.reference" size="sm" @click="open({ route: `/settings/wow-journal?ref=${link.reference}` })">
      {{ t('wow-companion.journal.title') }} · {{ link.day }} {{ link.label }}
    </Button>
  </div>
</template>
