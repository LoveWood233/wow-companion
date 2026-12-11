<script setup lang="ts">
import type { JournalEntry } from '../../shared/wow-companion-journal-reader'
import type { JournalAnnotation, MemoryCharacter } from '../../shared/wow-companion-memory'

import { useElectronEventaInvoke } from '@wow-companion/electron-vueuse'
import { Button, FieldCheckbox } from '@wow-companion/ui'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { wowJournalSetAnnotation } from '../../shared/eventa/wow-journal-annotation'
import { emptyJournalAnnotation } from '../../shared/wow-companion-memory'

const props = defineProps<{ entry: JournalEntry, character: MemoryCharacter }>()
const emit = defineEmits<{ saved: [character: MemoryCharacter, id: string, revision: string, value: JournalAnnotation] }>()
const { t } = useI18n()
const key = 'wow-journal-voice.annotations'
const setAnnotation = useElectronEventaInvoke(wowJournalSetAnnotation)
const annotation = computed(() => props.entry.annotation ?? emptyJournalAnnotation)
const draft = ref('')
const draftBase = ref<JournalAnnotation>(emptyJournalAnnotation)
const editing = ref(false)
const busy = ref(false)
const failed = ref(false)
const length = computed(() => Array.from(draft.value).length)

function edit() {
  draftBase.value = { ...annotation.value }
  draft.value = annotation.value.note
  editing.value = true
}

async function save(value: JournalAnnotation, expected: JournalAnnotation = annotation.value) {
  if (busy.value)
    return
  const { entry, character } = props
  busy.value = true
  failed.value = false
  try {
    const saved = await setAnnotation({ character: { ...character }, id: entry.id, revision: entry.revision, expected: { ...expected }, value })
    if (saved) {
      editing.value = false
      emit('saved', character, entry.id, entry.revision, value)
    }
    else {
      failed.value = true
    }
  }
  catch {
    failed.value = true
  }
  finally {
    busy.value = false
  }
}

function saveNote(note: string) {
  // Permission refers to the text the player approved. Editing a note makes the replacement private.
  const previous = draftBase.value
  return save({ ...previous, note, allowNoteRecall: previous.note === note && previous.allowNoteRecall }, previous)
}
</script>

<template>
  <div class="border-t border-neutral-200 pt-3 space-y-2 dark:border-neutral-700">
    <div class="flex flex-wrap items-center gap-2">
      <Button size="sm" :aria-pressed="annotation.favorite" :disabled="busy || editing" @click="save({ ...annotation, favorite: !annotation.favorite })">
        <span aria-hidden="true">{{ annotation.favorite ? '★' : '☆' }}</span>
        {{ t(`${key}.favorite`) }}
      </Button>
      <Button v-if="!editing" size="sm" :disabled="busy" @click="edit">
        {{ t(`${key}.${annotation.note ? 'edit' : 'add'}`) }}
      </Button>
    </div>
    <template v-if="editing">
      <label class="block text-sm space-y-1">
        <span>{{ t(`${key}.note`) }}</span>
        <textarea v-model="draft" :disabled="busy" rows="3" class="block w-full border rounded-lg bg-transparent p-2" :aria-invalid="length > 500" />
      </label>
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-xs tabular-nums" :class="length > 500 && 'text-red-700 dark:text-red-300'">{{ length }} / 500</span>
        <Button size="sm" :disabled="busy || length > 500" @click="saveNote(draft.trim())">
          {{ t(`${key}.save`) }}
        </Button>
        <Button size="sm" :disabled="busy" @click="editing = false">
          {{ t(`${key}.cancel`) }}
        </Button>
        <Button v-if="annotation.note" size="sm" :disabled="busy" @click="saveNote('')">
          {{ t(`${key}.remove`) }}
        </Button>
      </div>
    </template>
    <p v-else-if="annotation.note" class="whitespace-pre-wrap text-sm">
      {{ annotation.note }}
    </p>
    <FieldCheckbox
      v-if="!editing && annotation.note && entry.recallEnabled !== undefined"
      :model-value="annotation.allowNoteRecall" :disabled="busy" :label="t(`${key}.share`)"
      @update:model-value="allowNoteRecall => save({ ...annotation, allowNoteRecall })"
    />
    <p v-if="failed" role="alert" class="text-sm text-red-700 dark:text-red-300">
      {{ t(`${key}.failed`) }}
    </p>
  </div>
</template>
