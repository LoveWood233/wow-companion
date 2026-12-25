import type { BlueBrief, BluePersonal, BluePlayer, BlueReport, BlueView } from '../wow-blue-posts'

import { defineEventa, defineInvokeEventa } from '@moeru/eventa'

export type BlueAction = { type: 'accept' | 'dismiss' | 'week' | 'ready' } | { type: 'link', url: string }
export const wowBlueRead = defineInvokeEventa<BlueReport, { view: BlueView }>('eventa:invoke:wow-blue-posts:read')
export const wowBlueAction = defineInvokeEventa<void, BlueAction>('eventa:invoke:wow-blue-posts:action')
export const wowBluePlayer = defineInvokeEventa<BlueBrief | null, BluePlayer | null>('eventa:invoke:wow-blue-posts:player')
export const wowBluePersonal = defineEventa<BluePersonal | null>('eventa:event:wow-blue-posts:personal')
