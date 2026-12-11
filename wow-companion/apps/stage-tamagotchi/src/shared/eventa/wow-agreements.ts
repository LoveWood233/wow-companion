import type { Agreement, AgreementCommand, AgreementResult } from '../wow-agreements'
import type { MemoryCharacter } from '../wow-companion-memory'

import { defineInvokeEventa } from '@moeru/eventa'

export const wowAgreementRead = defineInvokeEventa<Agreement[], MemoryCharacter>('eventa:invoke:wow-agreement:read')
export const wowAgreementChange = defineInvokeEventa<AgreementResult, { character: MemoryCharacter, command: AgreementCommand }>('eventa:invoke:wow-agreement:change')
