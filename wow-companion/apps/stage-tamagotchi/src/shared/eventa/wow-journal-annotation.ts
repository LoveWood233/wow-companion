import type { JournalAnnotationChange } from '../wow-companion-memory'

import { defineInvokeEventa } from '@moeru/eventa'

export const wowJournalSetAnnotation = defineInvokeEventa<boolean, JournalAnnotationChange>('eventa:invoke:wow-journal:set-annotation')
