import { describe, expect, it } from 'vitest'

import { fetchBlueChina } from './wow-blue-cn'

const origin = 'https://wow.blizzard.cn'
const since = Date.parse('2026-12-10T00:00:00+08:00')
const until = Date.parse('2026-12-13T17:00:00+08:00')
const latest = Date.parse('2026-12-12T11:24:00+08:00')

function news(path: string, title: string, time: number) {
  return `<a href="${path}"><div class="list-title">${title}</div><div class="list-desc">列表摘要</div><div class="list-time" data-timestamp="${time}"></div></a>`
}
function forever(path: string, title: string, time: number) {
  return `<a data-href="${path}" data-timestamp="${time}" data-title="${title}" class="news-item" href="${path}"></a>`
}

function fetchFixture(pages: Record<string, string>) {
  const requests: string[] = []
  return fetchBlueChina({
    since,
    until,
    async get(url) {
      requests.push(url)
      const data = pages[url.slice(origin.length)]
      if (!data)
        throw new Error('Page unavailable')
      return data
    },
  }).then(batch => ({ ...batch, requests }))
}

const old = news('/news/12/', '历史活动', since - 1)
const oldForever = forever('/news/98/', '邀请好友', since - 1)
const fixes = '<p>2026年12月12日</p><p><strong>职业</strong></p><ul><li>法师<ul><li>法术伤害提高&#49;0%。</li></ul></li></ul>'
const detail = (body: string) => `<div class="detail">${body}</div><div>其他新闻</div>`

describe('china official updates', () => {
  it('discovers new Forever threads, groups repeated days and preserves section headings across edits', async () => {
    const pages = {
      '/news/': old,
      '/forever/': forever('/news/800/', '“无限”在线修正——12月12日', latest),
      '/news/800/index.html': detail(`<p>引言</p>${fixes}
        <p>2026年12月11日</p><div>副本<br>修复了 &ldquo;几率&rdquo; 问题。</div>
        <p>2026年12月11日</p><p>任务</p><script>alert(1)</script><p>调整奖励。</p>
        <p>2026年12月9日</p><p>过期调整</p>`),
    }
    const first = await fetchFixture(pages)
    expect(first.complete).toBe(true)
    expect(first.posts).toHaveLength(2)
    expect(first.posts[0]).toMatchObject({ game: 'forever', lines: ['职业', '法师', '法术伤害提高10%。'], publishedAt: latest })
    expect(first.posts[1]).toMatchObject({
      title: '“无限”在线修正——12月11日',
      publishedAt: Date.parse('2026-12-11T00:00:00+08:00'),
      lines: ['副本', '修复了 “几率” 问题。', '任务', '调整奖励。'],
    })
    const next = await fetchFixture({
      ...pages,
      '/forever/': forever('/news/800/', '“无限”在线修正——12月13日', until),
      '/news/800/index.html': detail(`<p>2026年12月13日</p><p>补充</p>${fixes}`),
    })
    expect(next.posts[1].id).toBe(first.posts[0].id)
    expect(next.requests).not.toContain(`${origin}/news/24315281/index.html`)
  })

  it('paginates to the time boundary, deduplicates and follows only official article paths', async () => {
    const entry = '/news/20261213/40565_1322759.html'
    const result = await fetchFixture({
      '/news/': [
        '<input id="total-pages" value="3">',
        news('/news/810/', '稍后', until + 1),
        news(entry, '正式服处罚公告', until),
        news('https://untrusted.invalid/news/4/', '站外', latest),
        news('/h5/20260423/lucky/', '活动返场', latest),
        news('/news/600/', '团队副本公告', latest),
      ].join(''),
      '/news/index_2.html': news('/news/9/', '怀旧服更新', since) + old,
      '/forever/': forever(`${origin}/news/600/index.html`, '团队副本公告', latest),
      '/news/600/index.html': detail('开放'),
      '/news/24315281/index.html': detail(fixes),
      '/news/9/index.html': detail('维护'),
      [entry]: detail('公告'),
    })
    expect(result.complete).toBe(true)
    expect(result.posts.map(item => item.game)).toEqual(['retail', 'general', 'forever', 'forever', 'classic'])
    expect(result.posts.find(item => item.title === '活动返场')?.lines).toEqual(['列表摘要'])
    expect(result.requests.sort()).toEqual(['/news/', '/forever/', '/news/index_2.html', '/news/600/index.html', '/news/9/index.html', '/news/24315281/index.html', entry].map(path => origin + path).sort())
  })

  it('marks broken detail pages incomplete and only keeps standalone synopses', async () => {
    const result = await fetchFixture({
      '/news/': news('/news/1/', '维护公告', latest) + news('/news/2/', '《魔兽世界》在线修正——12月12日', latest) + old,
      '/forever/': oldForever,
      '/news/1/index.html': '<div class="detail">截断',
      '/news/2/index.html': detail('没有日期的介绍'),
      '/news/24315281/index.html': detail('<p>2026年11月31日</p>错误日期'),
    })
    expect(result.complete).toBe(false)
    expect(result.posts).toMatchObject([{ title: '维护公告', lines: ['列表摘要'] }])
  })

  it('preserves the independent Forever source if pagination fails', async () => {
    const result = await fetchFixture({
      '/news/': `<input id="total-pages" value="2">${news('/h5/season/', '赛季', latest)}`,
      '/forever/': oldForever,
      '/news/24315281/index.html': detail(fixes),
    })
    expect(result.complete).toBe(false)
    expect(result.posts).toHaveLength(2)
    expect(result.posts.find(post => post.game === 'forever')?.lines).toContain('法师')
  })
})
