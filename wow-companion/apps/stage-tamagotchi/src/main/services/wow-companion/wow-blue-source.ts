import type { BlueEntry } from '../../../shared/wow-blue-posts'

export interface BlueRequest {
  since: number
  until: number
  get: (url: string) => Promise<string>
}

export interface BlueArticle {
  id: string
  title: string
  url: string
  publishedAt: number
  lines: string[]
  game?: BlueEntry['game']
}

export interface BlueBatch {
  posts: BlueArticle[]
  complete: boolean
}
export type BlueFeed = (request: BlueRequest) => Promise<BlueBatch>
