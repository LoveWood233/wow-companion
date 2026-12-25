import type { BlueSource } from '../../../shared/wow-blue-posts'
import type { BlueArticle, BlueFeed } from './wow-blue-source'

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createBlueArchive } from './wow-blue-archive'
import { createBlueGet, isBlueUrl } from './wow-blue-transport'

const day = 86400000
const date = (d: number, h = 0) => Date.UTC(2026, 11, d, h - 8)
function post(id: string, publishedAt: number, text = '战士的伤害提高 5%。'): BlueArticle {
  return { id, publishedAt, lines: [text], title: '无限服在线修正', url: 'https://wow.blizzard.cn/news/123/index.html' }
}

describe('official post archive', () => {
  let dir: string
  let path: string
  let now: number
  let posts: BlueArticle[]
  let complete: boolean
  let feeds: Record<BlueSource, BlueFeed>
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'blue-posts-'))
    path = join(dir, 'archive.json')
    now = date(10, 12)
    complete = true
    posts = []
    feeds = {
      china: vi.fn<BlueFeed>(async () => ({ posts, complete })),
      forums: async () => ({ posts: [], complete: true }),
      news: async () => ({ posts: [], complete: true }),
    }
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })
  function launch() {
    return createBlueArchive({ path, feeds, now: () => now, get: () => async () => '' })
  }

  it('reindexes a previous digest from the original article without creating a new alert', async () => {
    posts = [post('last-week', date(8))]
    await launch().startup
    const saved = await readFile(path, 'utf8')
    await writeFile(path, JSON.stringify(JSON.parse(saved), (key, value) => key === 'classChanges' ? undefined : value))
    now += 20000
    const run = launch()
    const entries = await run.startupCandidates()
    expect(entries[0]?.classChanges?.[0].token).toBe('WARRIOR')
    expect((await run.startup).entries).toEqual([])
    expect(feeds.china).toHaveBeenLastCalledWith(expect.objectContaining({ since: date(4) }))
    await launch().startup
    expect(feeds.china).toHaveBeenLastCalledWith(expect.objectContaining({ since: date(10) }))
  })

  it('starts with seven Beijing dates, handles broken cache, omits future posts, reuses recent scans', async () => {
    await writeFile(path, 'invalid')
    posts = [post('before', date(4) - 1), post('first', date(4)), post('last', now), post('future', now + 1)]
    const run = launch()
    expect((await run.startup).entries.map(item => item.id)).toEqual(['china:last:class', 'china:first:class'])
    expect(await run.week()).toMatchObject({ since: date(4), until: now, unavailable: [] })
    expect(feeds.china).toHaveBeenCalledTimes(1)
  })

  it('restarts after several days, retains exact timestamps and distinguishes a same-day edit from a duplicate', async () => {
    posts = [post('old', date(10, 8))]
    await launch().startup
    const since = now
    now = date(13, 15)
    posts = [post('old', date(10)), post('new', date(10, 20)), post('today', date(13, 12))]
    const run = launch()
    const report = await run.startup
    expect(report.since).toBe(since)
    expect(report.entries.map(row => row.id)).toEqual(['china:today:class', 'china:new:class'])
    expect((await run.week()).entries.at(-1)?.publishedAt).toBe(date(10, 8))
    expect((await launch().startup).entries).toEqual([])
    posts = [post('today', date(13, 12), '战士的伤害提高 8%。')]
    expect((await launch().startup).entries[0].summary).toContain('8%')
    expect((await launch().startup).entries).toEqual([])
  })

  it('keeps separate failed and partial checkpoints and recovers a gap longer than the weekly report', async () => {
    const since = now
    await launch().startup
    now += 10 * day
    complete = false
    feeds.forums = async () => {
      throw new Error('network')
    }
    posts = [post('old', date(11))]
    const first = await launch().startup
    expect(first.unavailable).toEqual(['china', 'forums'])
    expect(first.entries).toHaveLength(1)
    complete = true
    now += day
    posts.push(post('gap', date(12)), post('recent', date(20)))
    const run = launch()
    const report = await run.startup
    expect(report.since).toBe(since)
    expect(report.entries.map(row => row.id)).toEqual(['china:recent:class', 'china:gap:class'])
    expect((await run.week()).entries.map(row => row.id)).toEqual(['china:recent:class'])
    expect((await launch().startup).entries).toEqual([])
  })

  it('refreshes the menu across midnight, coalesces requests and never consumes the next startup alert', async () => {
    now = date(11) - 2000
    posts = [post('old', date(4))]
    const run = launch()
    await run.startup
    now += 3000
    posts = [post('new', date(11))]
    const reports = await Promise.all([run.week(), run.week()])
    expect(reports[0].entries.map(row => row.id)).toEqual(['china:new:class'])
    expect(feeds.china).toHaveBeenCalledTimes(2)
    expect((await run.startup).entries[0].id).toBe('china:old:class')
    expect((await launch().startup).entries[0].id).toBe('china:new:class')
  })

  it('fills a partial reply without a second notification when the source recovers', async () => {
    complete = false
    posts = [post('reply', date(10), '战士的伤害提高…')]
    expect((await launch().startup).entries).toHaveLength(1)
    complete = true
    posts = [post('reply', date(10), '战士的伤害提高 5%。')]
    const run = launch()
    expect((await run.startup).entries).toEqual([])
    expect((await run.week()).entries[0].summary).toContain('5%')
  })

  it('shows cached entries offline without prompting again and can retry', async () => {
    posts = [post('existing', date(10))]
    await launch().startup
    now += 300000
    const saved = feeds.china
    feeds.china = async () => {
      throw new Error('offline')
    }
    const run = launch()
    expect((await run.startup).entries).toEqual([])
    expect((await run.week()).entries).toHaveLength(1)
    feeds.china = saved
    expect((await run.week()).unavailable).toEqual([])
  })
})

describe('official transport', () => {
  it('restricts requests and links to the official endpoints', async () => {
    const fetcher = vi.fn(async () => new Response('中文'))
    const get = createBlueGet(fetcher, new AbortController().signal)
    for (const invalid of ['http://wow.blizzard.cn/news/', 'https://wow.blizzard.cn:8080/news/', 'https://wow.blizzard.cn.example.org/news/', 'https://user@wow.blizzard.cn/news/', 'file:///news/', 'https://wow.blizzard.cn/news/../login']) {
      expect(isBlueUrl(invalid)).toBe(false)
      await expect(get(invalid)).rejects.toThrow()
    }
    expect(fetcher).not.toHaveBeenCalled()
    const url = 'https://us.forums.blizzard.com/en/wow/g/blizzard-tracker/posts.json'
    expect(await get(url)).toBe('中文')
    expect(fetcher).toHaveBeenCalledWith(url, expect.objectContaining({ credentials: 'omit', redirect: 'error' }))
  })

  it('bounds responses and respects cancellation and throttling', async () => {
    const url = 'https://worldofwarcraft.blizzard.com/en-us/news'
    const controller = new AbortController()
    const get = createBlueGet(vi.fn()
      .mockResolvedValueOnce(new Response('x'.repeat(5 * 1024 * 1024 + 1)))
      .mockResolvedValueOnce(new Response('', { status: 429 })), controller.signal)
    await expect(get(url)).rejects.toThrow('Oversized')
    await expect(get(url)).rejects.toThrow('HTTP 429')
    controller.abort()
    await expect(get(url)).rejects.toThrow()
  })
})
