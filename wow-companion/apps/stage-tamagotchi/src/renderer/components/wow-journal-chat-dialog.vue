<script setup lang="ts">
import type { JournalChatCharacter } from '../../shared/eventa/wow-companion-memory'
import type { SelectJournalChat } from '../../shared/wow-companion-memory'

import { useElectronEventaInvoke } from '@wow-companion/electron-vueuse'
import { Button, FieldSelect } from '@wow-companion/ui'
import { DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { computed, onMounted, ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'

import { wowMemoryJournalCharacters, wowMemorySelectChat } from '../../shared/eventa/wow-companion-memory'

const props = defineProps<{ exchange: Omit<SelectJournalChat, 'character'> }>()
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
const key = 'wow-companion.memory.chat-journal'
const readCharacters = useElectronEventaInvoke(wowMemoryJournalCharacters)
const selectChat = useElectronEventaInvoke(wowMemorySelectChat)
const characters = shallowRef<JournalChatCharacter[]>([])
const selected = ref('')
const busy = ref(true)
const notice = ref<'' | 'unavailable' | 'failed' | 'bound' | 'saved' | 'duplicate'>('')
const options = computed(() => characters.value.map(row => ({
  value: JSON.stringify([row.character.game, row.character.account, row.character.guid]),
  label: [row.name, row.realm, t(`wow-companion.memory.game.${row.character.game}`)].filter(Boolean).join(' · '),
})))

onMounted(async () => {
  try {
    characters.value = await readCharacters()
    if (options.value.length === 1)
      selected.value = options.value[0]!.value
    if (!options.value.length)
      notice.value = 'unavailable'
  }
  catch { notice.value = 'failed' }
  finally { busy.value = false }
})

async function save() {
  const target = characters.value[options.value.findIndex(item => item.value === selected.value)]
  if (!target || busy.value || notice.value)
    return
  busy.value = true
  try {
    const inserted = await selectChat({ ...props.exchange, character: target.character })
    notice.value = inserted ? 'saved' : 'duplicate'
  }
  catch (error) {
    notice.value = String(error).includes('memory-chat-already-bound') ? 'bound' : 'failed'
  }
  finally { busy.value = false }
}
</script>

<template>
  <DialogRoot open @update:open="open => !open && emit('close')">
    <DialogPortal>
      <DialogOverlay :class="['fixed inset-0 z-9998 bg-black/40']" />
      <DialogContent :class="['fixed left-1/2 top-1/2 z-9999 max-h-[90dvh] w-[calc(100vw-2rem)] max-w-lg overflow-auto rounded-2xl p-4 shadow-xl outline-none -translate-x-1/2 -translate-y-1/2', 'bg-white text-neutral-900 dark:bg-neutral-900 dark:text-neutral-100']">
        <DialogTitle :class="['text-lg font-semibold']">
          {{ t(`${key}.action`) }}
        </DialogTitle>
        <DialogDescription :class="['my-2 text-sm']">
          {{ t(`${key}.preview`) }}
        </DialogDescription>
        <dl :class="['my-3 max-h-[35dvh] overflow-y-auto rounded-lg bg-neutral-100 p-3 text-sm dark:bg-neutral-800']">
          <dt :class="['font-semibold']">
            {{ t('stage.chat.message.character-name.you') }}
          </dt>
          <dd :class="['mb-2 whitespace-pre-wrap break-words']">
            {{ exchange.userText }}
          </dd>
          <dt :class="['font-semibold']">
            {{ t('stage.chat.message.character-name.wow-companion') }}
          </dt>
          <dd :class="['whitespace-pre-wrap break-words']">
            {{ exchange.assistantText }}
          </dd>
        </dl>
        <FieldSelect v-if="options.length" v-model="selected" :disabled="busy || !!notice" :label="t('wow-companion.memory.affinity.character')" :options="options" />
        <p v-if="notice" role="status" :class="['mt-2 text-sm']">
          {{ t(`${key}.${notice}`) }}
        </p>
        <div :class="['mt-3 flex flex-wrap justify-end gap-2']">
          <Button @click="emit('close')">
            {{ t(`${key}.close`) }}
          </Button>
          <Button v-if="!notice" variant="primary" color="primary" :disabled="busy || !selected" @click="save">
            {{ t(`${key}.action`) }}
          </Button>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
