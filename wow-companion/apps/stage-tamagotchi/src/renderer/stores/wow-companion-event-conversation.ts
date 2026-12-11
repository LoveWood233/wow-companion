import type { UserInput } from '@wow-companion/stage-ui/stores/chat/user-input'
import type { Tool } from '@xsai/shared-chat'

import type { MemoryCharacter } from '../../shared/wow-companion-memory'
import type { ResponseEvent, ResponseMode, useWowEventPreferencesStore } from './wow-companion-event-preferences'

import { rawTool } from '@xsai/tool'
import { integer, minValue, nullable, number, parse, picklist, pipe, strictObject, string } from 'valibot'
import { toJsonSchema } from 'xsschema'

import { responseEvents, responseModes } from './wow-companion-event-preferences'

export interface EventPlayer { character: MemoryCharacter, login?: string }
type EventSettings = ReturnType<typeof useWowEventPreferencesStore>
const commands = strictObject({
  operation: picklist(['status', 'set-mode', 'quiet', 'resume']),
  event: nullable(picklist(responseEvents)),
  mode: nullable(picklist([...responseModes, 'inherit'])),
  scope: picklist(['current', 'all-characters']),
  minutes: nullable(pipe(number(), integer(), minValue(1))),
  quote: string(),
})
const allCharacters = /(?:所有|全部|每[个個])[的遊游我戏戲]*角色|all (?:of )?(?:my |the )?(?:characters|toons)|todos (?:mis |os meus |meus |los )?personaj|todos (?:os )?(?:meus )?personagens|tous (?:mes |les )?personnages|tutti (?:i miei |i )?personaggi|全キャラ|(?:全て|すべて)の(?:自分の)?キャラ|모든 캐릭터|всех (?:моих )?персонаж|всем (?:моим )?персонаж|ทุกตัวละคร|tất cả nhân vật/iu
const scopeKey = (player?: EventPlayer) => player && JSON.stringify([player.character.game, player.character.account, player.character.guid, player.login])

function spokenMinutes(text: string) {
  if (/^\d+$/.test(text))
    return Number(text)
  const digits = '零一二三四五六七八九'
  const parts = text.replaceAll('两', '二').replaceAll('兩', '二').split('十')
  return parts.length === 2 ? (parts[0] ? digits.indexOf(parts[0]) : 1) * 10 + (parts[1] ? digits.indexOf(parts[1]) : 0) : digits.indexOf(parts[0]!)
}

/** Exact standalone commands take effect as soon as the local owner turn arrives, before a model or audio provider can be busy. */
function directQuiet(text: string): number | 'login' | 'resume' | undefined {
  const command = text.trim().normalize('NFKC').toLowerCase().replace(/[.!。！]+$/u, '')
  if (/^(?:请|請)?(?:恢复聊天|恢復聊天|可以聊天了|继续聊天|繼續聊天|resume chat(?:ting)?|you can talk again)$/.test(command))
    return 'resume'
  if (/^我?(?:今天|这次登录|這次登入)我?(?:想|想要|要)?安[静靜](?:一点|一點|些|一下)?$|^(?:be quiet|stay quiet) (?:today|this login)$/.test(command))
    return 'login'
  if (/^(?:(?:请|請)?安[静靜](?:一会儿?|一會兒?|一下)|(?:be quiet|stay quiet) for a while)$/u.test(command))
    return 30
  const amount = /^(?:请|請)?安[静靜]\s*([\d零一二两兩三四五六七八九十]+)\s*分[钟鐘]$|^(?:be quiet|stay quiet) for (\d+) minutes?$/u.exec(command)
  if (amount)
    return spokenMinutes(amount[1] || amount[2]!)
}

function directResponse(text: string) {
  const match = /^(?:我?(所有角色|全部角色)[，, ]*)?(?:以后|以後|今后|今後)?我?(升级|升級|阵亡|陣亡|获得装备|獲得裝備|好感晋级|好感晉級)(?:以后|以後|时|時)?[，, ]*(低调点|低調點|低调一点|低調一點|只弹气泡|只彈氣泡|只显示文字|只顯示文字|别安慰我|別安慰我|不要安慰我|安静记录|安靜記錄|不要提醒我|语音和气泡|語音和氣泡|照常播报|照常播報)[。！!]?$/u.exec(text.trim())
  if (!match)
    return
  const event: ResponseEvent = /^好感/u.test(match[2]!) ? 'promotion' : /^[阵陣]/u.test(match[2]!) ? 'death' : /^[获獲]/u.test(match[2]!) ? 'equipment' : 'level'
  const mode: ResponseMode = /^(?:低|只)/u.test(match[3]!) ? 'caption' : /^(?:语|語|照常)/u.test(match[3]!) ? 'voice' : 'silent'
  return { event, mode, global: !!match[1] }
}

export class EventPreferenceConversation {
  private readonly turns = new Map<string, { player?: EventPlayer, receipt?: string }>()

  constructor(private readonly settings: EventSettings, private readonly player: () => EventPlayer | undefined) {}

  observe(input: UserInput) {
    if (input.signal.aborted)
      return
    const player = this.player()
    const command = directQuiet(input.text)
    let receipt: string | undefined
    if (player?.login && command !== undefined && this.settings.setQuiet(player.character, player.login, command)) {
      receipt = JSON.stringify({ quiet: command })
    }
    else {
      const request = directResponse(input.text)
      if (request && (player || request.global)) {
        this.settings.setMode(player && !request.global ? player.character : null, request.event, request.mode)
        receipt = JSON.stringify(request)
      }
    }
    this.turns.set(JSON.stringify([input.sessionId, input.turnId]), { player, receipt })
    if (this.turns.size > 64)
      this.turns.delete(this.turns.keys().next().value!)
  }

  result(sessionId: string, turnId: string) {
    const result = this.turns.get(JSON.stringify([sessionId, turnId]))?.receipt
    if (result !== undefined)
      return `The owner’s Warcraft settings command was applied locally: ${result}. Acknowledge it briefly in the owner's language. Do not duplicate the change in memory.`
  }

  async tools(input: UserInput): Promise<Tool[]> {
    const bound = this.turns.get(JSON.stringify([input.sessionId, input.turnId]))
    if (!bound || bound.receipt !== undefined)
      return []
    return [await rawTool({
      name: 'wow_event_preferences',
      description: 'Use only for the current player’s explicit request to set or inspect Warcraft event delivery or temporary quiet. Interpret the current message in its language. For level-up, death, equipment and affinity promotions: voice = normal speech with captions, caption = understated or text-only, silent = no reaction or comfort, inherit = reset. Default to current character, use all-characters only if explicitly requested. For quiet, specify minutes (30 for a while), or null for today / the current login. Resume restores proactive activity. Copy an exact quote from this owner message. A question about how the feature works or an example does not authorize changes. This tool takes precedence over generic memory tools for these settings.',
      parameters: await toJsonSchema(commands),
      execute: async (raw) => {
        input.signal.throwIfAborted()
        const command = parse(commands, raw)
        const player = bound.player
        if (this.turns.get(JSON.stringify([input.sessionId, input.turnId])) !== bound || scopeKey(player) !== scopeKey(this.player()) || (!player && command.scope === 'current'))
          return JSON.stringify({ ok: false, reason: 'No matching current Warcraft character.' })
        if (command.operation === 'status')
          return JSON.stringify({ quiet: !!player && this.settings.quiet(player.character, player.login), modes: Object.fromEntries(responseEvents.map(event => [event, player && command.scope === 'current' ? this.settings.mode(player.character, event) : this.settings.configured(null, event) ?? 'voice'])) })
        if (!command.quote.trim() || !input.text.includes(command.quote))
          return JSON.stringify({ ok: false, reason: 'A matching quote from the current owner message is required.' })
        if (command.operation === 'set-mode') {
          if (!command.event || !command.mode || (command.scope === 'all-characters' && !allCharacters.test(input.text)))
            return JSON.stringify({ ok: false, reason: 'Check the event, mode and explicit scope with the player.' })
          this.settings.setMode(player && command.scope === 'current' ? player.character : null, command.event, command.mode)
          return JSON.stringify({ ok: true, event: command.event, scope: command.scope, mode: command.mode })
        }
        const duration = command.operation === 'resume' ? 'resume' : command.minutes ?? 'login'
        return JSON.stringify({ ok: command.scope === 'current' && !!player?.login && this.settings.setQuiet(player.character, player.login, duration), duration })
      },
    })]
  }

  reset() { this.turns.clear() }
}
