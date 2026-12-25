import type { BlueArticle, BlueFeed, BlueRequest } from './wow-blue-source'

import { blueParagraphs, blueText } from './wow-blue-cn-html'

const origin = 'https://wow.blizzard.cn'
const rolling = /在线修正|热修复?(?:汇总|列表|记录|——)/

function articleGame(title: string, forever: boolean): BlueArticle['game'] {
  if (forever || title.includes('无限'))
    return 'forever'
  if (/怀旧服|经典旧世|熊猫人之谜|泰坦重铸/.test(title))
    return 'classic'
  if (/至暗之夜|地心之战|正式服|奇闻之境|世界之核的回响|^\d+\.\d+|^《魔兽世界》在线修正/.test(title))
    return 'retail'
  return 'general'
}

// The general news archive is paginated. The Forever landing page also publishes
// separate updates that the general archive omits. Both use epoch milliseconds.
function readListing(html: string, forever: boolean) {
  const posts: BlueArticle[] = []
  let complete = true
  let oldest = Infinity
  for (const match of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const [, attrs, content] = match
    const titleHtml = forever
      ? attrs.match(/\bdata-title="([^"]+)"/)?.[1]
      : content.match(/<div class="list-title">([\s\S]*?)<\/div>/)?.[1]
    if (!titleHtml)
      continue
    const link = attrs.match(/(?:^|\s)(?:data-)?href="([^"]+)"/)?.[1]
    const time = (forever ? attrs : content).match(/\bdata-timestamp="(\d{13})"/)?.[1]
    if (!link || !time) {
      complete = false
      continue
    }
    const publishedAt = Number(time)
    oldest = Math.min(oldest, publishedAt)
    const title = blueText(titleHtml)
    if (!title) {
      complete = false
      continue
    }
    // Exclude commerce and fiction, but keep service, gameplay, event and policy announcements.
    if (/短篇故事|漫画《|联名借记卡|礼包.*上架|典藏年卡.*上架/.test(title))
      continue
    const path = blueText(link).replace(/^https:\/\/wow\.blizzard\.cn\//i, '/').split(/[?#]/)[0]
    // Never follow a page-provided host, redirect or script URL. Only news details
    // are fetched. Campaigns use the official synopsis from the listing.
    if (!/^\/(?:news\/[\w/-]+(?:\.html|\/)|h5\/[\w/-]+(?:\.html|\/))$/.test(path))
      continue
    const url = origin + path.replace(/^(\/news\/\d+)\/$/, '$1/index.html')
    const description = forever
      ? attrs.match(/\bdata-comment="([^"]+)"/)?.[1]
      : content.match(/<div class="list-desc">([\s\S]*?)<\/div>/)?.[1]
    const lines = description ? [blueText(description)] : []
    posts.push({ id: url.slice(origin.length + 1), title, url, publishedAt, lines, game: articleGame(title, forever) })
  }
  return { posts, oldest, complete: complete && Number.isFinite(oldest) }
}

async function archive({ get, since }: BlueRequest) {
  const posts: BlueArticle[] = []
  let pages = 1
  for (let page = 1; page <= pages; page++) {
    try {
      const html = await get(page === 1 ? `${origin}/news/` : `${origin}/news/index_${page}.html`)
      const rows = readListing(html, false)
      posts.push(...rows.posts)
      if (!rows.complete)
        return { posts, complete: false }
      if (rows.oldest < since)
        break
      if (page === 1) {
        pages = Number(html.match(/\bid="total-pages"\s+value="(\d{1,4})"/)?.[1])
        if (!Number.isInteger(pages) || pages < 1 || pages > 250)
          return { posts, complete: false }
      }
    }
    catch {
      // Keep already fetched pages available without advancing the source checkpoint.
      return { posts, complete: false }
    }
  }
  return { posts, complete: true }
}

const day = 86400000
const chinaOffset = 8 * 3600000

function dailyPosts(post: BlueArticle, lines: string[]) {
  const byDay = new Map<number, BlueArticle>()
  let current: BlueArticle | undefined
  for (const line of lines) {
    const date = /^(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日$/.exec(line)
    if (!date) {
      current?.lines.push(line)
      continue
    }
    const [, year, month, dateOfMonth] = date.map(Number)
    const calendar = new Date(Date.UTC(year, month - 1, dateOfMonth))
    if (calendar.getUTCMonth() + 1 !== month || calendar.getUTCDate() !== dateOfMonth)
      throw new Error('Invalid hotfix date')
    // Only the latest section has an exact publication time in the listing.
    // Older headings use midnight in Shanghai. The day key survives the next edit.
    const midnight = calendar.getTime() - chinaOffset
    const publishedAt = post.publishedAt >= midnight && post.publishedAt < midnight + day ? post.publishedAt : midnight
    const title = `${post.title.replace(/[—-]+\s*\d+月\d+日.*$/, '')}——${month}月${dateOfMonth}日`
    current = byDay.get(midnight) ?? { ...post, title, id: `${post.id}/${midnight}`, publishedAt, lines: [] }
    byDay.set(midnight, current)
  }
  return [...byDay.values()].filter(entry => entry.lines.length)
}

/** Read the official China news archive and the separate Forever feed. */
export const fetchBlueChina: BlueFeed = async (request) => {
  const [news, forever] = await Promise.all([
    archive(request),
    request.get(`${origin}/forever/`).then(html => readListing(html, true)).catch(() => ({ posts: [], complete: false })),
  ])
  let complete = news.complete && forever.complete
  const items = new Map<string, BlueArticle>()
  const within = (post: BlueArticle) => post.publishedAt >= request.since && post.publishedAt <= request.until
  for (const post of [...news.posts, ...forever.posts]) {
    if (within(post) || rolling.test(post.title))
      items.set(post.url, post)
  }
  // Forever only shows four recent headlines. Keep its known rolling thread
  // available when it drops off the page. Prefer a newly listed thread.
  if (![...items.values()].some(post => post.game === 'forever' && rolling.test(post.title))) {
    const id = 'news/24315281/index.html'
    const url = `${origin}/${id}`
    items.set(url, { id, url, title: '《魔兽世界》：“无限”在线修正', game: 'forever', publishedAt: 0, lines: [] })
  }
  const posts: BlueArticle[] = []
  const queue = items.values()
  async function loadDetails() {
    for (const post of queue) {
      if (post.url.startsWith(`${origin}/h5/`)) {
        posts.push(post)
        continue
      }
      try {
        const lines = blueParagraphs(await request.get(post.url))
        if (!lines.length)
          throw new Error('Empty official article')
        if (rolling.test(post.title)) {
          const updates = dailyPosts(post, lines)
          if (!updates.length)
            throw new Error('Missing hotfix headings')
          posts.push(...updates.filter(within))
        }
        else {
          posts.push({ ...post, lines })
        }
      }
      catch {
        complete = false
        // A synopsis is useful for a standalone announcement. A rolling article
        // lacks reliable dates without its body and must be retried instead.
        if (!rolling.test(post.title) && post.lines.length)
          posts.push(post)
      }
    }
  }
  await Promise.all([loadDetails(), loadDetails(), loadDetails()])
  posts.sort((a, b) => b.publishedAt - a.publishedAt || a.id.localeCompare(b.id))
  return { posts, complete }
}
