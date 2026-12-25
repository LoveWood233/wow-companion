import type { InferOutput } from 'valibot'

import type { BlueArticle, BlueFeed, BlueRequest } from './wow-blue-source'

import { array, boolean, integer, maxLength, minValue, nullish, number, object, optional, parse, pipe, safeParse, string, unknown } from 'valibot'

import { blueParagraphs, blueText } from './wow-blue-cn-html'

const forums = 'https://us.forums.blizzard.com/en/wow'
const news = 'https://worldofwarcraft.blizzard.com/en-us/news'
const positiveID = pipe(number(), integer(), minValue(1))
const tracker = object({ posts: array(unknown()) })
const trackerPost = object({
  id: positiveID,
  topic_id: positiveID,
  post_number: positiveID,
  topic_title: string(),
  topic_slug: pipe(string(), maxLength(512)),
  created_at: string(),
  category_id: optional(positiveID),
  excerpt: nullish(string()),
  truncated: optional(boolean()),
})
const discussion = object({
  post_stream: object({
    posts: array(object({ id: positiveID, topic_id: positiveID, post_number: positiveID, cooked: string() })),
  }),
})

type TrackerPost = InferOutput<typeof trackerPost>
interface ForumItem {
  row: TrackerPost
  article: BlueArticle
}

function edition(title: string, category?: number): BlueArticle['game'] {
  // These public US forum categories identify replies with titles such as “Server issues”.
  // Source: https://us.forums.blizzard.com/en/wow/site.json
  if (category && [346, 347, 348, 349, 352].includes(category))
    return 'forever'
  if (category && [172, 197, 199, 200, 201, 254, 296, 335, 350].includes(category))
    return 'classic'
  if (/\b(?:WoW|World of Warcraft):?\s+Forever\b/i.test(title))
    return 'forever'
  if (/\b(?:classic|season of discovery|hardcore|bcca)\b/i.test(title))
    return 'classic'
  if (category === 353 || category === 17 || /\b(?:midnight|the war within)\b/i.test(title))
    return 'retail'
  return 'general'
}

function recentFirst(a: BlueArticle, b: BlueArticle) {
  return b.publishedAt - a.publishedAt || a.id.localeCompare(b.id)
}

function inRange({ since, until }: BlueRequest, date: number) {
  return date >= since && date <= until
}

// Discourse quotes can contain other quotes. Exclude the entire quoted block, including the player name.
function officialLines(html: string) {
  let depth = 0
  let start = 0
  let body = ''
  for (const tag of html.matchAll(/<\/?(?:aside|blockquote)\b[^>]*>/gi)) {
    if (tag[0][1] === '/') {
      if (depth > 0 && --depth === 0)
        start = tag.index + tag[0].length
    }
    else if (depth++ === 0) {
      body += html.slice(start, tag.index)
    }
  }
  if (!depth)
    body += html.slice(start)
  return blueParagraphs(`<div class="detail">${body}</div>`)
}

function forumArticle(row: TrackerPost, publishedAt: number): BlueArticle {
  // Build links from the validated IDs and a single slug, never from an arbitrary URL in the JSON.
  const slug = row.topic_slug && !/[./\\?#]/.test(row.topic_slug) ? `${encodeURIComponent(row.topic_slug)}/` : ''
  return {
    id: String(row.id),
    title: blueText(row.topic_title),
    publishedAt,
    url: `${forums}/t/${slug}${row.topic_id}/${row.post_number}`,
    game: edition(row.topic_title, row.category_id),
    // The plain-text preview of a reply can include a player's quoted claim.
    lines: row.post_number === 1 ? (row.excerpt ?? '').split('\n').map(blueText).filter(Boolean) : [],
  }
}

function interrupted(error: unknown) {
  return error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError' || error.message.includes('429'))
}

// Keep concurrency below the public Discourse rate limit. An aborted startup or a throttle stops the queue.
async function enrich<T>(jobs: Iterable<T>, load: (job: T) => Promise<boolean>) {
  const queue = jobs[Symbol.iterator]()
  let complete = true
  let stopped = false
  async function worker() {
    while (!stopped) {
      const task = queue.next()
      if (task.done)
        break
      try {
        if (!await load(task.value))
          complete = false
      }
      catch (error) {
        complete = false
        if (interrupted(error))
          stopped = true
      }
    }
  }
  await Promise.all([worker(), worker(), worker()])
  return complete
}

async function fullPosts(request: BlueRequest, items: ForumItem[]) {
  const topics = new Map<number, ForumItem[]>()
  for (const item of items) {
    if (!item.row.truncated && item.row.post_number === 1 && item.article.lines.length)
      continue
    const topic = topics.get(item.row.topic_id)
    if (topic)
      topic.push(item)
    else
      topics.set(item.row.topic_id, [item])
  }
  const groups: ForumItem[][] = []
  for (const thread of topics.values()) {
    // The API serves up to 20 explicit post IDs in one topic.
    for (let offset = 0; offset < thread.length; offset += 20)
      groups.push(thread.slice(offset, offset + 20))
  }
  const priority = (group: ForumItem[]) => Number(/hotfix|class|tuning|adjustment|balance|patch/i.test(group[0].article.title))
  groups.sort((a, b) => priority(b) - priority(a))
  return enrich(groups, async (group) => {
    const topic = group[0].row.topic_id
    const ids = new URLSearchParams()
    for (const item of group)
      ids.append('post_ids[]', String(item.row.id))
    const raw = await request.get(`${forums}/t/${topic}/posts.json?${ids.toString()}`)
    const { post_stream: stream } = parse(discussion, JSON.parse(raw))
    let complete = true
    for (const item of group) {
      // Never include a nearby player reply or another staff post from the same topic.
      const post = stream.posts.find(p => p.id === item.row.id && p.topic_id === topic && p.post_number === item.row.post_number)
      if (post)
        item.article.lines = officialLines(post.cooked)
      else
        complete = false
    }
    return complete
  })
}

/** Read staff posts and replies from the US tracker. Only server-issued post IDs advance its cursor. */
export const fetchBlueForums: BlueFeed = async (request) => {
  const entries = new Map<number, ForumItem>()
  let before = Number.POSITIVE_INFINITY
  let complete = true
  let exhausted = false
  let stopped = false
  // Collect the tracker first. If a detail request fails, its staff excerpt still links to the exact post.
  for (let page = 0; page < 100; page++) {
    const url = `${forums}/g/blizzard-tracker/posts.json${page ? `?before_post_id=${before}` : ''}`
    try {
      const { posts } = parse(tracker, JSON.parse(await request.get(url)))
      if (!posts.length) {
        exhausted = page > 0
        break
      }
      let cursor = before
      let oldest = Number.POSITIVE_INFINITY
      for (const raw of posts) {
        const row = safeParse(trackerPost, raw)
        if (!row.success || !Number.isFinite(Date.parse(row.output.created_at))) {
          complete = false
          continue
        }
        const data = row.output
        const publishedAt = Date.parse(data.created_at)
        cursor = Math.min(cursor, data.id)
        oldest = Math.min(oldest, publishedAt)
        if (inRange(request, publishedAt) && !entries.has(data.id))
          entries.set(data.id, { row: data, article: forumArticle(data, publishedAt) })
      }
      if (oldest < request.since) {
        exhausted = true
        break
      }
      if (cursor >= before)
        break
      before = cursor
    }
    catch (error) {
      stopped = interrupted(error)
      break
    }
  }
  const items = [...entries.values()]
  const details = !stopped && await fullPosts(request, items)
  return { posts: items.map(item => item.article).sort(recentFirst), complete: complete && exhausted && details }
}

function newsListings(html: string) {
  const cards: BlueArticle[] = []
  let complete = true
  let oldest = Number.POSITIVE_INFINITY
  for (const match of html.matchAll(/<article\s+class="NewsBlog\b[^"]*"[^>]*>([\s\S]*?)<\/article>/gi)) {
    const card = match[1]
    const title = blueText(card.match(/<div class="NewsBlog-title">([\s\S]*?)<\/div>/i)?.[1] ?? '')
    const link = /\bhref="(?:\/en-us)?\/news\/(\d+)(\/[\w%-]+)?"/i.exec(card)
    const stamp = card.match(/iso8601(?:&quot;|"):(?:&quot;|")([^"&]+)/i)?.[1]
    const publishedAt = Date.parse(stamp ?? '')
    if (!link || !title || !Number.isFinite(publishedAt)) {
      complete = false
      continue
    }
    oldest = Math.min(oldest, publishedAt)
    // Exclude fiction, store bundles and promotions. Keep maintenance, policy, gameplay and community notices.
    if (/\b(?:bundle|short story|comic|twitch drop|in the shop|wow weekly)\b/i.test(title))
      continue
    const synopsis = blueText(card.match(/<p class="NewsBlog-desc\b[^"]*">([\s\S]*?)<\/p>/i)?.[1] ?? '')
    cards.push({
      id: link[1],
      url: `${news}/${link[1]}${link[2] ?? ''}`,
      title,
      game: edition(title),
      publishedAt,
      lines: synopsis ? [synopsis] : [],
    })
  }
  return { cards, complete, oldest }
}

const hotfixTitle = /\bhotfix(?:es)?\s*[:–—-]/i
const hotfixHeading = /^(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),\s+\d{4}$/i

function dailyChanges(card: BlueArticle, lines: string[]) {
  // A single URL can span months. The site supplies a publication instant for the most recent update only.
  const days = new Map<number, BlueArticle>()
  let current: BlueArticle | undefined
  for (const line of lines) {
    const date = hotfixHeading.exec(line)
    if (!date) {
      current?.lines.push(line)
      continue
    }
    const day = Date.parse(`${line} 00:00:00 GMT`)
    if (!Number.isFinite(day) || new Date(day).getUTCDate() !== Number(date[1]))
      throw new Error('Invalid hotfix day')
    const dayKey = new Date(day).toISOString().slice(0, 10)
    const latest = day <= card.publishedAt && card.publishedAt - day < 48 * 3600000 && days.size === 0
    current = days.get(day) ?? {
      ...card,
      id: `${card.id}/${dayKey}`,
      title: `${card.title.split(hotfixTitle)[0]}Hotfixes: ${line}`,
      // Align date-only entries with the archive's Beijing calendar boundaries.
      publishedAt: latest ? card.publishedAt : Date.parse(`${dayKey}T00:00:00+08:00`),
      lines: [],
    }
    days.set(day, current)
  }
  return [...days.values()].filter(article => article.lines.length)
}

/** Read Blizzard's World of Warcraft announcements and split rolling hotfix articles by date. */
export const fetchBlueNews: BlueFeed = async (request) => {
  const entries = new Map<string, BlueArticle>()
  const posts: BlueArticle[] = []
  let exhausted = false
  let complete = true
  let stopped = false
  let previousOldest = Number.POSITIVE_INFINITY
  for (let page = 1; page <= 100; page++) {
    try {
      // The first page advertises page 3 as rel=next. Page 2 is a distinct set of articles.
      const html = await request.get(news + (page === 1 ? '' : `?page=${page}`))
      const listing = newsListings(html)
      if (listing.oldest >= previousOldest)
        break
      previousOldest = listing.oldest
      if (!listing.complete)
        complete = false
      for (const card of listing.cards) {
        if (inRange(request, card.publishedAt) || (card.publishedAt > request.until && hotfixTitle.test(card.title)))
          entries.set(card.id, card)
      }
      if (listing.oldest < request.since || !/<link rel="next"/i.test(html)) {
        exhausted = true
        break
      }
    }
    catch (error) {
      stopped = interrupted(error)
      break
    }
  }
  const details = !stopped && await enrich(entries.values(), async (card) => {
    const rolling = hotfixTitle.test(card.title)
    const lines = blueParagraphs(await request.get(card.url))
    const updates = rolling ? dailyChanges(card, lines) : [{ ...card, lines }]
    if (!updates.length || !lines.length)
      return false
    posts.push(...updates.filter(item => inRange(request, item.publishedAt)))
    return true
  })
  if (!details) {
    const fetched = new Set(posts.map(post => post.id))
    for (const card of entries.values()) {
      if (!fetched.has(card.id) && !hotfixTitle.test(card.title) && card.lines.length)
        posts.push(card)
    }
  }
  return { posts: posts.sort(recentFirst), complete: complete && exhausted && details }
}
