import type { AdventureChange, AdventureNotice, AdventurePage } from '../wow-adventure'
import type { MemoryCharacter } from '../wow-companion-memory'

import { defineInvokeEventa } from '@moeru/eventa'

export const wowAdventureRead = defineInvokeEventa<AdventurePage, MemoryCharacter>('eventa:invoke:wow-adventure:read')
export const wowAdventureChange = defineInvokeEventa<void, AdventureChange>('eventa:invoke:wow-adventure:change')
export const wowAdventureClaim = defineInvokeEventa<AdventureNotice | null, { character: MemoryCharacter, login: string }>('eventa:invoke:wow-adventure:claim')
