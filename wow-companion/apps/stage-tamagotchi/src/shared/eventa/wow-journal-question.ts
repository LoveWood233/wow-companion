import type { MilestoneNotice } from '../wow-companion-memory'
import type { JournalAnchor, JournalAnswer, JournalQuery } from '../wow-journal-question'

import { defineInvokeEventa } from '@moeru/eventa'

export const wowJournalQuery = defineInvokeEventa<JournalAnswer[], JournalQuery>('eventa:invoke:wow-journal:query')
export const wowJournalResolve = defineInvokeEventa<JournalAnchor | null, string>('eventa:invoke:wow-journal:resolve')
export const wowJournalClaimMilestone = defineInvokeEventa<boolean, MilestoneNotice>('eventa:invoke:wow-journal:claim-milestone')
