import { describe, expect, it, vi } from 'vitest'

import { fetchBlueForums, fetchBlueNews } from './wow-blue-global'

const dates = { since: Date.parse('2026-12-10T00:00:00Z'), until: Date.parse('2026-12-12T16:00:00Z') }
const old = '2026-12-09T23:59:59+08:00'
const time = '2026-12-12T02:02:03Z'

function trackerPost(id: number, date = time) {
  return {
    id,
    topic_id: 12,
    post_number: 1,
    category_id: 347,
    created_at: date,
    topic_title: 'Warrior &amp; priest tuning',
    topic_slug: 'warrior-priest',
    excerpt: 'Developer preview',
  }
}

describe('uS Blizzard staff tracker', () => {
  it('paginates by ID and reads only the listed staff posts, excluding quoted players', async () => {
    const get = vi.fn(async (url: string) => {
      if (url.endsWith('/posts.json')) {
        return JSON.stringify({ posts: [
          trackerPost(6, '2026-12-12T16:00:01Z'),
          { ...trackerPost(5), post_number: 3 },
          { ...trackerPost(4, '2026-12-10T00:00:00Z'), truncated: true },
        ] })
      }
      if (url.endsWith('?before_post_id=4'))
        return JSON.stringify({ posts: [trackerPost(4), trackerPost(3, old)] })
      if (!url.includes('/t/12/posts.json?post_ids%5B%5D=5&post_ids%5B%5D=4'))
        throw new Error('Unexpected detail query')
      return JSON.stringify({ post_stream: { posts: [
        { id: 4, topic_id: 12, post_number: 1, cooked: '<h2>Warrior</h2><p>More damage</p>' },
        { id: 77, topic_id: 12, post_number: 2, cooked: '<p>Player comment</p>' },
        { id: 5, topic_id: 12, post_number: 3, cooked: '<p>Thanks!</p><aside class="quote"><blockquote>User speculation</blockquote></aside><p>Fixed &amp; live</p>' },
      ] } })
    })
    const batch = await fetchBlueForums({ ...dates, get })
    expect(batch.complete).toBe(true)
    expect(get).toHaveBeenCalledTimes(3)
    expect(batch.posts.map(p => p.id)).toEqual(['5', '4'])
    expect(batch.posts[0]).toMatchObject({
      game: 'forever',
      title: 'Warrior & priest tuning',
      url: 'https://us.forums.blizzard.com/en/wow/t/warrior-priest/12/3',
      lines: ['Thanks!', 'Fixed & live'],
    })
    expect(batch.posts[1].lines).toEqual(['Warrior', 'More damage'])
  })

  it('keeps a safe link without quoted claims if reading a staff reply fails', async () => {
    const get = vi.fn(async (url: string) => {
      if (url.includes('blizzard-tracker')) {
        return JSON.stringify({ posts: [
          { ...trackerPost(9), post_number: 3, topic_slug: '../foreign', excerpt: 'User speculation' },
          trackerPost(1, old),
        ] })
      }
      throw new Error('HTTP 429')
    })
    const batch = await fetchBlueForums({ ...dates, get })
    expect(batch.complete).toBe(false)
    expect(batch.posts[0].url).toBe('https://us.forums.blizzard.com/en/wow/t/12/3')
    expect(batch.posts[0].lines).toEqual([])
    expect(get).toHaveBeenCalledTimes(2)
  })

  it('does not report full coverage for repeated pages or malformed rows', async () => {
    const get = vi.fn(async () => JSON.stringify({ posts: [trackerPost(4), { id: 2 }] }))
    const batch = await fetchBlueForums({ ...dates, get })
    expect(batch.complete).toBe(false)
    expect(batch.posts).toHaveLength(1)
    expect(get).toHaveBeenCalledTimes(2)
  })
})

function listing(title: string, href: string, date = time) {
  return `<article class="NewsBlog"><div class="NewsBlog-title">${title}</div>`
    + `<p class="NewsBlog-desc">Short &amp; sweet</p>`
    + `<div data-props="{&quot;iso8601&quot;:&quot;${date}&quot;}"></div>`
    + `<a class="Link NewsBlog-link" href="${href}"></a></article>`
}

describe('woW news and rolling hotfixes', () => {
  it('reads page 2, splits hotfixes by date and preserves the latest precise publication time', async () => {
    const get = vi.fn(async (url: string) => {
      if (url.endsWith('/news'))
        return `${listing('WoW: Forever Hotfixes - December 11, 2026', '/news/123/hotfixes')}<link rel="next" href="/en-us/news?page=3">`
      if (url.endsWith('?page=2'))
        return listing('Developer interview', '/en-us/news/22/interview', '2026-12-10T01:00:00Z') + listing('Old', '/news/2/old', old)
      if (url.endsWith('/123/hotfixes')) {
        return '<div class="detail"><p>Intro</p><p><strong>December 11, 2026</strong></p>'
          + '<h2>Classes</h2><ul><li>Priest</li><li>Damage up 5%</li></ul>'
          + '<h2>December 10, 2026</h2><p>Quests</p><p>Updated</p>'
          + '<h2>December 9, 2026</h2><p>Old data</p></div>'
      }
      if (url.endsWith('/22/interview'))
        return '<div class="detail"><p>Q&amp;A</p><script>unrelated</script></div><p>Site footer</p>'
      throw new Error('Unexpected URL')
    })
    const since = Date.parse('2026-12-10T00:00:00+08:00')
    const batch = await fetchBlueNews({ ...dates, since, get })
    expect(batch.complete).toBe(true)
    expect(get).toHaveBeenCalledTimes(4)
    expect(batch.posts.map(p => p.id)).toEqual(['123/2026-12-11', '22', '123/2026-12-10'])
    expect(batch.posts[0]).toMatchObject({
      game: 'forever',
      publishedAt: Date.parse(time),
      lines: ['Classes', 'Priest', 'Damage up 5%'],
    })
    expect(batch.posts[1].lines).toEqual(['Q&A'])
    expect(batch.posts[2].publishedAt).toBe(since)
    expect(batch.posts[2].lines).toEqual(['Quests', 'Updated'])
  })

  it('preserves available summaries on throttle and never follows foreign links', async () => {
    const get = vi.fn(async (url: string) => {
      if (url.endsWith('/news'))
        return `${listing('Developer interview', '/news/22/interview') + listing('Outside', 'https://example.org/news/3')}<link rel="next" href="/news?page=3">`
      throw new Error('HTTP 429')
    })
    const batch = await fetchBlueNews({ ...dates, get })
    expect(batch.complete).toBe(false)
    expect(batch.posts).toHaveLength(1)
    expect(batch.posts[0].lines).toEqual(['Short & sweet'])
    expect(get).toHaveBeenCalledTimes(2)
  })

  it('rejects a rolling article without recognizable dates instead of treating its archive as new', async () => {
    const get = async (url: string) => url.endsWith('/news')
      ? listing('Hotfixes: December 11, 2026', '/news/123/hotfixes')
      : '<div class="detail"><p>Undated older fixes</p></div>'
    expect(await fetchBlueNews({ ...dates, get })).toEqual({ complete: false, posts: [] })
  })
})
