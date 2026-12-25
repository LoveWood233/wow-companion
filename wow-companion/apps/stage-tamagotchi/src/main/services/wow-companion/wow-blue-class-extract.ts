import type { BlueEntry } from '../../../shared/wow-blue-posts'

import { wowClassPetDefinitions } from '../../../shared/wow-class-pets'

type ClassChange = NonNullable<BlueEntry['classChanges']>[number]

interface ChangeContext {
  line: string
  heading: string
  subheading: string
  inline: string
  initialClass: string
  title: string
}

const tokens = new Map<string, string>([['萨满祭司', 'SHAMAN'], ['潜行者', 'ROGUE']])
for (const { name, token } of wowClassPetDefinitions) {
  tokens.set(name, token)
  const english = token.replace('DEATHKNIGHT', 'DEATH KNIGHT').replace('DEMONHUNTER', 'DEMON HUNTER')
  tokens.set(english, token)
  tokens.set(`${english}S`, token)
}

function tokenOf(name: string) {
  return tokens.get(name.toUpperCase())
}

// The labels come from our own fixed class list. Match compound names first,
// especially Demon Hunter vs Hunter, and never match a substring like "damages".
const labels = [...tokens.keys()].sort((a, b) => b.length - a.length).map(name => /^[A-Z]/.test(name) ? `\\b${name}\\b` : name)
const mentions = new RegExp(labels.join('|'), 'gi')
const commentary = /^(?:开发者|设计师|提示|注意|我们正在|我们计划|we(?:’re| are) (?:considering|discussing|reviewing|investigating)|说明[:：]|注[:：]|developers?[’']? (?:notes?|comments?)|note[:：])|[？?]$/i
const adjustment = /修复|修正|已解决|提高|增加|降低|减少|延长|缩短|改为|调整[为至了]|现在|现已|不再|移除|新增|原为|原本为|改进了|[+\-−]\s*\d|\b(?:fixed|resolved|increased|decreased|reduced|adjusted|changed|removed|added|updated|now|no longer|was \d)\b/i
const classTitle = /职业改动|调整|平衡|修复|修正|更新|热修|\b(?:changes?|tuning|balance|updates?|adjustments?|fixes|hotfixes)\b/i

function owners({ line, heading, inline, initialClass, title }: ChangeContext) {
  // An explicit class owns all of its bullets. In particular, mentioning a
  // different class as the target of a spell never creates another alert.
  const explicit = tokenOf(inline) ?? tokenOf(heading)
  if (explicit)
    return [explicit]

  const names = [...line.matchAll(mentions)]
  if (names.length === 2) {
    // A shared talent fix can have two actual subjects under "Classes".
    const [first, second] = names
    const join = line.slice(first.index + first[0].length, second.index).trim()
    const after = line.slice(second.index + second[0].length).trimStart()
    if (/^(?:[和与及、&]|and)$/i.test(join) && /^(?:的?(?:天赋|技能|法术|专精|伤害|治疗)|talents?|abilities|spells?|damage|healing)/i.test(after))
      return names.map(match => tokenOf(match[0]))
  }

  const direct = tokenOf(initialClass)
  if (direct)
    return [direct]

  if (names.length === 1) {
    const prefix = line.slice(0, names[0].index).trimEnd()
    if (/^(?:修正了?|修复了?|提高了?|降低了?|调整了?|fixed (?:an issue|a bug) (?:where|causing)(?: some| a| the)?)$/i.test(prefix))
      return [tokenOf(names[0][0])]
  }

  // Some forum posts put the class in the title only, e.g. "Mage Tuning".
  const subjects = title.match(mentions)
  if (!heading && classTitle.test(title) && subjects?.length === 1)
    return [tokenOf(subjects[0])]
  return []
}

/** Extract full changes before the visible digest samples and clips the article. */
export function collectClassChanges(target: Map<string, Set<string>>, context: ChangeContext) {
  const { inline, line, subheading } = context
  const body = inline ? line.slice(inline.length).replace(/^\s*[:：—–-]\s*/, '') : line
  if (commentary.test(body) || !adjustment.test(body))
    return

  const spec = !inline && subheading ? `${subheading} · ` : ''
  const full = spec + body
  const text = full.length > 1000 ? `${full.slice(0, 999)}…` : full
  for (const token of owners(context)) {
    if (!token)
      continue
    const details = target.get(token) ?? new Set<string>()
    if (details.size < 200)
      details.add(text)
    target.set(token, details)
  }
}

// Round-robin only affects inter-class order. A long first section cannot
// exhaust the cache budget before a later class gets a single update.
export function classChangeDetails(byClass: Map<string, Set<string>>) {
  const changes: ClassChange[] = []
  const entries = [...byClass].map(([token, texts]) => ({ token, texts: [...texts] }))
  const maxRows = Math.max(0, ...entries.map(entry => entry.texts.length))
  for (let row = 0; row < maxRows; row++) {
    for (const { token, texts } of entries) {
      if (row < texts.length)
        changes.push({ token, text: texts[row] })
      if (changes.length === 200)
        return changes
    }
  }
  return changes
}
