export type BlueSource = 'china' | 'forums' | 'news'
export type BlueView = 'startup' | 'week'
export interface BluePlayer {
  name: string
  token: string
  game: 'forever' | 'retail'
}
export interface BluePersonal extends BluePlayer {
  source: BlueSource
  url: string
  publishedAt: number
  changes: string[]
}
export interface BlueBrief {
  personal: BluePersonal
  fingerprint: string
  startedAt: number
}
export interface BlueEntry {
  id: string
  source: BlueSource
  title: string
  url: string
  publishedAt: number
  game: 'forever' | 'retail' | 'classic' | 'general'
  category: 'class' | 'game' | 'other'
  summary: string
  hotfix: boolean
  classChanges?: { token: string, text: string }[]
}

export interface BlueReport {
  personal?: BluePersonal
  since: number
  until: number
  entries: BlueEntry[]
  unavailable: BlueSource[]
  updatedAt: number | null
}
