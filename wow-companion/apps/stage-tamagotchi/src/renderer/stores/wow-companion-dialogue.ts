import type { ChatHistoryItem } from '@wow-companion/stage-ui/types/chat'

import type { GameVersion, Snapshot } from '../../shared/wow-companion'
import type { ChatterTopic } from './wow-companion-chatter-context'

type Tone = 'celebrate' | 'comfort' | 'playful' | 'steady' | 'warm'

interface Setting {
  sessionId: string
  personaId: string
  player?: { game: GameVersion, snapshot: Snapshot }
}

const toneInstructions: Record<Tone, string> = {
  celebrate: 'Celebrate one concrete success in your own voice. Share the delight in a small detail. Avoid generic praise or adding another goal.',
  comfort: 'Offer quiet support. Acknowledge a setback gently, without blaming, counting losses, joking or rushing into advice. Leave space to recover.',
  playful: 'If it fits your personality, add a small playful aside about yourself or the surroundings. Never make the player or their performance the punchline.',
  steady: 'Stay understated. Give a brief, direct reply without jokes, fanfare or follow-up questions.',
  warm: 'Sound like a lively companion in your own voice. React to a specific detail with warmth or curiosity. Leave out routine greetings.',
}

function cue(text: string): Tone {
  if (/(?:别|別|不要)再?(?:安慰|[調调]侃|[鬧闹問问]|[開开]玩笑)|认真点|正经点|安[静靜]|低[调調]|no (?:jokes|teasing|questions)|be serious|don['’]t (?:joke|tease|ask)/iu.test(text))
    return 'steady'
  if (/好累|累了|气死|難過|难过|好烦|好煩|沮[喪丧]|崩[潰溃]|不[開开]心|想哭|[沒没]打[過过]|又[挂掛死]了|[滅灭][團团]|翻[車车]了|失[敗败]了|安慰我|😢|😭|\b(?:frustrated|tired|exhausted|upset|sad|wiped|lost again|died again)\b/iu.test(text))
    return 'comfort'
  if (!/[?？沒没]|如果|怎[么麼]|如何|\b(?:if|how|never|not)\b/iu.test(text)
    && /[升滿满][級级]了|升到\s*\d+\s*[級级]|[贏赢]了|通[關关]了|成功了|太棒了|[終终][於于](?:打[過过]|[過过]了|出了|到[手了])|拿到了|好[開开]心|🥳|🎉|\b(?:leveled up|levelled up|we won|i won|we did it|finally got|cleared it)\b/iu.test(text)) {
    return 'celebrate'
  }
  if (/哈哈|嘿嘿|笑死|逗我|[開开][個个]?玩笑|[調调]侃|[😆😂🤣]|\b(?:haha+|lol|tease me|make me laugh)\b/iu.test(text))
    return 'playful'
  return 'warm'
}

function scopeKey({ sessionId, personaId, player }: Setting) {
  const snapshot = player?.snapshot
  return JSON.stringify([sessionId, personaId, player?.game, snapshot?.account, snapshot?.guid, snapshot?.loginId ?? snapshot?.session])
}

function wording(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '')
}

const requestsReply = /[?？¿؟]|[嗎吗呢](?:[。！…~\s]|$)|要不要|想不想|是不是|好不好|怎么不说话|怎麼不說話|回[復复]我|理理我|\b(?:are you there|why (?:aren't you|so quiet)|answer me|let me know|tell me|what about you)\b/iu

/** Keep only local mood cues. History removal, a new game login or a different card breaks continuity. */
export class CompanionDialogue {
  private cues = new Map<string, { scope: string, at: number, tone: Tone }>()

  observe(setting: Setting, turnId: string, text: string, now: number) {
    this.cues.set(turnId, { scope: scopeKey(setting), at: now, tone: cue(text) })
    if (this.cues.size > 32)
      this.cues.delete(this.cues.keys().next().value!)
  }

  reset() {
    this.cues.clear()
  }

  /** No user text, assistant quotes, player identifiers or stored notices enter the generated instructions. */
  recent(setting: Setting, history: readonly ChatHistoryItem[], now: number, currentTurn?: string) {
    const lines: string[] = []
    let previous: Tone | undefined
    let unanswered = 0
    let pendingQuestion = false
    let afterUser = true
    for (const message of history.slice(-32).reverse()) {
      if (message.notice || (currentTurn && message.id === currentTurn))
        continue
      if (message.role === 'user') {
        if (afterUser && message.id) {
          const entry = this.cues.get(message.id)
          if (entry?.scope === scopeKey(setting) && entry.at <= now && now - entry.at <= 15 * 60_000)
            previous = entry.tone
        }
        afterUser = false
        continue
      }
      if (message.role !== 'assistant' || message.interrupted || typeof message.content !== 'string'
        || !message.createdAt || message.createdAt > now || now - message.createdAt > 30 * 60_000) {
        continue
      }
      const proactive = message.proactive
      if (proactive && proactive.source !== 'wow-companion-chatter' && !proactive.turnId.startsWith('wow-scenery:'))
        continue
      if (afterUser) {
        if (proactive)
          unanswered++
        pendingQuestion ||= requestsReply.test(message.content)
      }
      if (lines.length < 5)
        lines.push(wording(message.content.slice(0, 600)))
    }
    return { previous, unanswered, pendingQuestion, lines }
  }
}

type Recent = ReturnType<CompanionDialogue['recent']>

/** Guide the current user turn only. The normal chat pipeline already supplies its conversation history. */
export function chatTone(text: string, recent: Recent, quiet: boolean, snapshot?: Snapshot) {
  const direct = cue(text)
  let tone = direct
  if (quiet || snapshot?.combat || direct === 'steady')
    tone = 'steady'
  else if (snapshot?.dead || direct === 'comfort')
    tone = 'comfort'
  else if (direct === 'warm' && recent.previous && /^(?:嗯+|是[啊呀的]|没错|沒錯|对[啊呀]?|對[啊呀]?|真的|就是|确实|確實|yep|exactly|yeah|indeed)[。！!.\s]*$/iu.test(text.trim()))
    tone = recent.previous
  return [
    'Stay in the active character voice. The current request, language and explicit preferences come first.',
    'Answer factual questions directly. Never assume an emotion, achievement or shared experience. Apply tone only if it fits the actual message.',
    'In any language, share clear good news, meet distress with care, and match playful banter only when invited. Respect requests for restraint.',
    recent.previous ? 'Follow the recent conversation where relevant. Pick up one detail or answer the last reply, without starting over or reusing your last opening.' : '',
    recent.pendingQuestion || recent.unanswered ? 'Let any unanswered question go. Do not ask why the player was quiet.' : '',
    toneInstructions[tone],
  ].filter(Boolean).join(' ')
}

/** Journal facts describe the past. The tone applies to the selected topic only. */
export function chatterTone(recent: Recent, snapshot: Snapshot, topic?: ChatterTopic, understated = false) {
  const fact = topic?.evidence.journalFact
  let tone: Tone = 'warm'
  if (understated || recent.previous === 'steady' || snapshot.afk)
    tone = 'steady'
  else if (recent.previous === 'comfort' || fact?.kind === 'outdoor-death' || (fact?.kind === 'instance-run' && fact.hadDeaths))
    tone = 'comfort'
  else if (topic?.kind === 'agreement' || fact?.kind === 'level' || fact?.kind === 'equipped-upgrade' || fact?.kind === 'promotion' || (fact?.kind === 'instance-run' && fact.completed))
    tone = 'celebrate'
  else if (recent.previous === 'playful' || snapshot.campfire || fact?.kind === 'location')
    tone = 'playful'

  return [
    toneInstructions[tone],
    recent.previous ? 'Continue the recent conversational tone without quoting chat, reviving a private topic or assuming how the player feels.' : '',
    recent.unanswered || recent.pendingQuestion
      ? 'The player has not replied. Use a statement only. Do not ask another question, seek a reply or comment on their silence.'
      : 'A short observation is enough. Never pressure the player to answer.',
    recent.lines.length ? 'Choose a different opening and angle. Skip a greeting, catchphrase or recap.' : '',
  ].filter(Boolean).join(' ')
}

/** Discard a repeated line or a follow-up before recording any delivery receipt. */
export function allowChatter(text: string, recent: Recent) {
  const line = wording(text)
  return !!line && !recent.lines.includes(line)
    && ((!recent.unanswered && !recent.pendingQuestion) || !requestsReply.test(text))
}
