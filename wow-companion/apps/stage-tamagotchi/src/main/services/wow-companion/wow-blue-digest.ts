import type { BlueEntry, BlueSource } from '../../../shared/wow-blue-posts'
import type { BlueArticle } from './wow-blue-source'

import { classChangeDetails, collectClassChanges } from './wow-blue-class-extract'

const hotfix = /在线修正|热修|紧急修复|\bhotfix(?:es|ed)?\b/i
const classes = /职业(?:改动|调整|平衡|改进|更新)|天赋|专精|战士|法师|恶魔猎手|猎人|潜行者|盗贼|德鲁伊|圣骑士|死亡骑士|萨满(?:祭司)?|牧师|术士|武僧|唤魔师|\b(?:class(?:es)?|talents?|specs?|specializations?|warriors?|mages?|(?:demon )?hunters?|rogues?|druids?|paladins?|death knights?|shamans?|priests?|warlocks?|monks?|evokers?)\b/i
const gameplay = /改动|调整|修复|修正|更新|游戏|补丁|维护|按键绑定|界面设置|服务器|地下城|副本|团队|任务|物品|装备|平衡|战场|赛季|活动|竞技场|坐骑|专业|宠物|问题|玩法|\b(?:gameplay|changes?|updates?|realms?|maintenance|tuning|bug|issues?|items?|dungeons?|raids?|quests?|pvp|pve|balance|season|event|patch|fixed|fixes|adjustments?)\b/i
const classHeader = /^(?:各?职业(?:改动|调整|平衡|改进|更新)?|天赋|专精|战士|法师|恶魔猎手|猎人|潜行者|盗贼|德鲁伊|圣骑士|死亡骑士|萨满(?:祭司)?|牧师|术士|武僧|唤魔师|魔巫|杀戮者|审判官|witch|slayer|inquisitor|class(?:es| changes| tuning| adjustments)?|talents?|warriors?|mages?|(?:demon )?hunters?|rogues?|druids?|paladins?|death knights?|shamans?|priests?|warlocks?|monks?|evokers?)$/i
const gameHeader = /^(?:地下城(?:[和及与]团队副本)?|团队副本(?:[和及与]地下城)?|副本|物品(?:和法术)?|任务|玩家对战|专业(?:技能)?|成就|游戏性|游戏系统|综合|通用|竞技场|战场|怪物|敌人|生物|世界|角色|种族|(?:用户)?界面(?:和易用性)?|宠物对战|坐骑|节日|阵营|其他|系统|奖励|家宅系统|万奥宝典|奇闻之境|游学探奇|dungeons?(?: (?:and|&) raids?)?|raids?(?: (?:and|&) dungeons?)?|items?(?: and (?:spells|rewards))?|professions?|player versus player|achievements?|races?|quests?|general|creatures?|enemies|events?|interface|pvp|battlegrounds?|mounts?|rewards?|world|pets?|gameplay|housing|omnium folio|talebound|lorewalking|user interface(?: and accessibility)?|miscellaneous)$/i
const changeVerb = /修复|修正|提高|增加|降低|减少|延长|缩短|改为|调整|现在|不再|移除|恢复|新增|开放|fixed|increased|reduced|decreased|adjusted|changed|removed|no longer|now /i

type Category = BlueEntry['category']

interface Change {
  label: string
  detail: string
  score: number
}

function clip(text: string, length: number) {
  return text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text
}

// Prefer concrete tuning and fixes over introductory remarks. Keep equal
// scores in publication order and never let a single class use every slot.
function scoreChange(line: string) {
  if (/^(?:开发者|注意[:：]|developers?[’']? (?:notes?|comments?))/i.test(line))
    return -1
  return Number(changeVerb.test(line)) + Number(/\d/.test(line)) + Number(/[%％]/.test(line))
}

function summarize(category: Category, values: Change[]) {
  const ranked = values.toSorted((a, b) => b.score - a.score)
  const examples = new Map<string, Change>()
  for (const change of ranked) {
    if (change.label && !examples.has(change.label))
      examples.set(change.label, change)
  }
  const chosen = new Set([...examples.values()].filter(change => change.score >= 0))
  for (const change of ranked) {
    if (chosen.size >= 5)
      break
    chosen.add(change)
  }
  const rows = [...chosen].slice(0, category === 'class' ? 14 : 5)
  const width = Math.min(180, Math.floor(778 / rows.length) - 1)
  const summary = rows.map(row => clip(row.detail, width)).join('\n')
  return rows.length === values.length ? summary : `${summary}\n…`
}

/** Keep section context when a daily patch mixes classes, specs and gameplay. */
export function digestArticle(source: BlueSource, article: BlueArticle): BlueEntry[] {
  const title = clip(article.title.trim(), 240)
  const lines = article.lines.map(line => line.trim()).filter(line => line && line !== title)
  const isHotfix = hotfix.test(title) || lines.some(line => hotfix.test(line))
  const base = (classes.test(title) || classHeader.test(title))
    ? 'class'
    : (isHotfix || gameplay.test(title) || lines.some(line => gameplay.test(line) && changeVerb.test(line))) ? 'game' : 'other'
  const groups = new Map<Category, Map<string, Change>>()
  const classChanges = new Map<string, Set<string>>()
  let section: Category | undefined
  let heading = ''
  let subheading = ''
  for (const line of lines) {
    const header = line.replace(/[:：]$/, '').trim()
    if (classHeader.test(header) || gameHeader.test(header)) {
      section = classHeader.test(header) ? 'class' : 'game'
      heading = header
      subheading = ''
      continue
    }

    // “战斗” is a Rogue specialization. A short unpunctuated subheading
    // (spec, encounter, profession) needs the next fact, not a row of its own.
    if ((isHotfix || heading) && line.length <= 38 && !/[。？！.!?，,；;:：%％\d]/.test(header) && !changeVerb.test(header)) {
      subheading = header
      continue
    }

    // A class name inside an item name or encounter fix must not override
    // an explicit gameplay section. Inline class headings can stand alone.
    const inlineClass = line.match(/^(.{1,30}?)(?:[:：]|\s+[-—–]\s+)/)?.[1]
    const inline = inlineClass && classHeader.test(inlineClass) ? inlineClass : ''
    const mention = classes.exec(line)
    const classFact = mention && (base === 'other' || changeVerb.test(line) || /[%％]/.test(line))
    const category = inline ? 'class' : section ?? (classFact ? 'class' : base)
    const initialClass = category === 'class' && mention?.index === 0 && classHeader.test(mention[0]) ? mention[0] : ''
    if (category === 'class')
      collectClassChanges(classChanges, { line, heading, subheading, inline, initialClass, title })
    const label = inline || initialClass || heading
    const prefix = inline ? '' : [heading, subheading].filter(name => name && !line.startsWith(name)).join(' · ')
    const detail = prefix ? `${prefix} · ${line}` : line
    const changes = groups.get(category) ?? new Map<string, Change>()
    // Ignore standalone navigation or table headings in long announcements
    // when there are more useful sentences in the same category.
    const fragment = !label && line.length < 40 && !/[。！？.?!％%]/.test(line) && !changeVerb.test(line)
    changes.set(detail, { label, detail, score: label ? scoreChange(line) : fragment ? -1 : 0 })
    groups.set(category, changes)
  }
  if (!groups.size) {
    const detail = lines.join(' · ') || title
    groups.set(base, new Map([[detail, { label: '', detail, score: 0 }]]))
  }
  return [...groups].map(([category, changes]) => ({
    id: `${source}:${article.id}:${category}`,
    source,
    title,
    url: article.url,
    publishedAt: article.publishedAt,
    game: article.game ?? 'general',
    category,
    summary: summarize(category, [...changes.values()]),
    hotfix: isHotfix,
    ...(category === 'class' ? { classChanges: classChangeDetails(classChanges) } : {}),
  }))
}
