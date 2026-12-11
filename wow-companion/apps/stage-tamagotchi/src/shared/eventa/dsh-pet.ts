import type { DshPetConfigure, DshPetLibraryState } from '../dsh-pet-library'
import type { DshPetClassSelection } from '../wow-class-pets'

import { defineEventa, defineInvokeEventa } from '@moeru/eventa'

export const dshPetGet = defineInvokeEventa<DshPetLibraryState, void>('eventa:invoke:dsh-pet:get')
export const dshPetConfigure = defineInvokeEventa<DshPetLibraryState, DshPetConfigure>('eventa:invoke:dsh-pet:configure')
export const dshPetSelectClass = defineInvokeEventa<DshPetLibraryState, DshPetClassSelection>('eventa:invoke:dsh-pet:select-class')
export const dshPetChanged = defineEventa<DshPetLibraryState>('eventa:event:dsh-pet:changed')
