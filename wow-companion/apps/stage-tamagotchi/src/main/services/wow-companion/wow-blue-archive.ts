import type { BlueEntry, BlueReport, BlueSource } from '../../../shared/wow-blue-posts'
import type { BlueBatch, BlueFeed, BlueRequest } from './wow-blue-source'

import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import { array, boolean, check, finite, maxLength, minValue, number, object, optional, parse, picklist, pipe, string } from 'valibot'

import { digestArticle } from './wow-blue-digest'
import { isBlueUrl } from './wow-blue-transport'

const sources = ['china', 'forums', 'news'] as const
const day = 86400000
const timestamp = pipe(number(), finite(), minValue(0))
const archiveSchema = object({
  checkpoints: object({ china: timestamp, forums: timestamp, news: timestamp }),
  updatedAt: timestamp,
  articles: array(object({
    key: string(),
    signature: string(),
    partial: optional(boolean()),
    entries: array(object({
      id: string(),
      title: pipe(string(), maxLength(240)),
      source: picklist(sources),
      url: pipe(string(), check(isBlueUrl)),
      publishedAt: timestamp,
      game: picklist(['retail', 'classic', 'forever', 'general']),
      category: picklist(['class', 'game', 'other']),
      summary: pipe(string(), maxLength(780)),
      hotfix: boolean(),
      classChanges: optional(pipe(array(object({
        token: pipe(string(), maxLength(32)),
        text: pipe(string(), maxLength(1000)),
      })), maxLength(200))),
    })),
  })),
})

interface ArticleRecord {
  key: string
  signature: string
  partial?: boolean
  entries: BlueEntry[]
}

interface Archive {
  checkpoints: Record<BlueSource, number>
  updatedAt: number
  articles: ArticleRecord[]
}

function midnight(ms: number) {
  const offset = 8 * 3600000
  return Math.floor((ms + offset) / day) * day - offset
}

function weekStart(ms: number) {
  return midnight(ms) - 6 * day
}

async function restore(path: string, until: number): Promise<Archive> {
  const since = weekStart(until)
  try {
    const state = parse(archiveSchema, JSON.parse(await readFile(path, 'utf8')))
    for (const source of sources) {
      if (state.checkpoints[source] > until)
        state.checkpoints[source] = since
    }
    return state
  }
  catch {
    return { checkpoints: { china: since, forums: since, news: since }, updatedAt: 0, articles: [] }
  }
}

async function persist(path: string, data: Archive) {
  const temp = `${path}.${randomUUID()}.tmp`
  await mkdir(dirname(path), { recursive: true })
  try {
    await writeFile(temp, JSON.stringify(data), 'utf8')
    await rename(temp, path)
  }
  finally {
    await rm(temp, { force: true })
  }
}

function recent(entries: BlueEntry[], since: number, until: number) {
  return entries.filter(entry => entry.publishedAt >= since && entry.publishedAt <= until)
    .sort((a, b) => b.publishedAt - a.publishedAt || a.id.localeCompare(b.id))
}

/** The weekly browser never advances the per-source startup checkpoints. */
export function createBlueArchive(options: {
  path: string
  feeds: Record<BlueSource, BlueFeed>
  get: () => BlueRequest['get']
  now?: () => number
}) {
  const now = options.now ?? Date.now
  const startedAt = now()
  let cached: BlueReport
  let pending: Promise<BlueReport> | undefined

  async function fetchSource(source: BlueSource, since: number, until: number): Promise<BlueBatch> {
    try {
      return await options.feeds[source]({ since, until, get: options.get() })
    }
    catch {
      return { complete: false, posts: [] }
    }
  }

  async function start(): Promise<BlueReport> {
    const until = startedAt
    const state = await restore(options.path, until)
    const since = Math.min(...Object.values(state.checkpoints))
    const week = weekStart(until)
    const archive = new Map(state.articles.map(item => [item.key, item]))
    const entries: BlueEntry[] = []
    const unavailable: BlueSource[] = []
    // Re-read the boundary day. Official rolling posts can lack an exact time,
    // or acquire extra paragraphs after the first publication.
    // Rebuild missing class details from the original articles. A short summary
    // cannot tell us which specs changed. Keep the original notification cursor.
    const scanFrom = sources.map((source) => {
      const missing = state.articles.some(row => row.entries.some(entry =>
        entry.source === source && entry.publishedAt >= week && entry.category === 'class' && !entry.classChanges))
      const boundary = midnight(state.checkpoints[source])
      return missing ? Math.min(week, boundary) : boundary
    })
    const batches = await Promise.all(sources.map((source, index) => fetchSource(source, scanFrom[index], until)))
    for (const [index, source] of sources.entries()) {
      const batch = batches[index]
      if (!batch.complete)
        unavailable.push(source)
      for (const article of batch.posts) {
        if (!isBlueUrl(article.url) || article.publishedAt > until || article.publishedAt < scanFrom[index])
          continue
        const key = `${source}:${article.id}`
        const previous = archive.get(key)
        const signature = createHash('sha256').update(JSON.stringify(article.lines)).digest('hex')
        const same = previous?.signature === signature
        // A truncated forum excerpt during a partial outage is not a new edit.
        if (previous && !batch.complete)
          continue
        const precise = previous?.entries[0]?.publishedAt
        const record = { key, signature, partial: !batch.complete, entries: digestArticle(source, article) }
        if (precise && article.publishedAt === midnight(article.publishedAt)) {
          for (const entry of record.entries)
            entry.publishedAt = precise
        }
        archive.set(key, record)
        // Completing a previously shown excerpt updates the browser silently.
        if (same || previous?.partial || article.publishedAt < midnight(state.checkpoints[source]))
          continue
        if (previous || article.publishedAt >= state.checkpoints[source] || article.publishedAt === midnight(article.publishedAt))
          entries.push(...record.entries)
      }
      if (batch.complete)
        state.checkpoints[source] = until
    }
    if (unavailable.length < sources.length || entries.length)
      state.updatedAt = until
    // Failed scans retain their partial results until the backlog is complete.
    state.articles = [...archive.values()].filter(record => record.entries.some(item => item.publishedAt >= Math.min(week, midnight(state.checkpoints[item.source]))))
    const updatedAt = state.updatedAt || null
    cached = { since: week, until, updatedAt, unavailable, entries: recent(state.articles.flatMap(record => record.entries), week, until) }
    await persist(options.path, state).catch(error => console.warn('[blue-posts] Cache write failed', error))
    return { since, until, updatedAt, unavailable, entries: recent(entries, midnight(since), until) }
  }

  async function refresh(until: number): Promise<BlueReport> {
    const since = weekStart(until)
    const batches = await Promise.all(sources.map(source => fetchSource(source, since, until)))
    const items = new Map(cached.entries.map(item => [item.id, item]))
    const unavailable: BlueSource[] = []
    let updatedAt = cached.updatedAt
    for (const [index, source] of sources.entries()) {
      const batch = batches[index]
      if (!batch.complete)
        unavailable.push(source)
      if (batch.complete || batch.posts.length)
        updatedAt = until
      for (const article of batch.posts) {
        if (!isBlueUrl(article.url))
          continue
        const key = `${source}:${article.id}:`
        const previous = items.get(`${key}class`) ?? items.get(`${key}game`) ?? items.get(`${key}other`)
        if (previous && !batch.complete)
          continue
        for (const category of ['class', 'game', 'other'])
          items.delete(key + category)
        for (const entry of digestArticle(source, article)) {
          if (previous && entry.publishedAt === midnight(entry.publishedAt))
            entry.publishedAt = previous.publishedAt
          items.set(entry.id, entry)
        }
      }
    }
    cached = { since, until, updatedAt, unavailable, entries: recent([...items.values()], since, until) }
    return cached
  }

  const startup = start()
  return {
    startup,
    async startupCandidates() {
      const changes = await startup
      const entries = new Map(cached.entries.map(entry => [entry.id, entry]))
      for (const entry of changes.entries)
        entries.set(entry.id, entry)
      return [...entries.values()]
    },
    async week() {
      await startup
      const until = now()
      if (cached.since === weekStart(until) && until - cached.until < 120000 && !cached.unavailable.length)
        return cached
      pending ??= refresh(until).finally(() => {
        pending = undefined
      })
      return pending
    },
  }
}
