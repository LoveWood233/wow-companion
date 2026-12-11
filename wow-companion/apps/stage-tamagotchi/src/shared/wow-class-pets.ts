import type { InferOutput } from 'valibot'

import { picklist, strictObject } from 'valibot'

/** Wire class tokens identify local animation folders independently of the game language. */
export const wowClassPetDefinitions = [
  { token: 'WARRIOR', directory: 'warrior', name: '战士' },
  { token: 'HUNTER', directory: 'hunter', name: '猎人' },
  { token: 'MAGE', directory: 'mage', name: '法师' },
  { token: 'ROGUE', directory: 'rogue', name: '盗贼' },
  { token: 'PALADIN', directory: 'paladin', name: '圣骑士' },
  { token: 'WARLOCK', directory: 'warlock', name: '术士' },
  { token: 'PRIEST', directory: 'priest', name: '牧师' },
  { token: 'DRUID', directory: 'druid', name: '德鲁伊' },
  { token: 'SHAMAN', directory: 'shaman', name: '萨满' },
  { token: 'DEATHKNIGHT', directory: 'deathknight', name: '死亡骑士' },
  { token: 'MONK', directory: 'monk', name: '武僧' },
  { token: 'DEMONHUNTER', directory: 'demonhunter', name: '恶魔猎手' },
  { token: 'EVOKER', directory: 'evoker', name: '唤魔师' },
] as const

export const dshPetClassSelectionSchema = strictObject({
  classToken: picklist(wowClassPetDefinitions.map(definition => definition.token)),
})
export type DshPetClassSelection = InferOutput<typeof dshPetClassSelectionSchema>
