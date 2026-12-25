import type { BlueBrief, BlueEntry, BluePersonal, BluePlayer } from '../../../shared/wow-blue-posts'

import { createHash } from 'node:crypto'

import { maxLength, minLength, picklist, pipe, strictObject, string, trim } from 'valibot'

import { wowClassPetDefinitions } from '../../../shared/wow-class-pets'

export const bluePlayerSchema = strictObject({
  name: pipe(string(), trim(), minLength(1), maxLength(256)),
  token: picklist([...wowClassPetDefinitions.map(item => item.token), 'WITCH', 'SLAYER', 'INQUISITOR']),
  game: picklist(['forever', 'retail']),
})

function shanghaiDay(time: number) {
  return Math.floor((time + 8 * 3600000) / 86400000)
}

/** Never infer an edition or a class from a title, a character name or a short summary. */
export function latestBlueChanges(entries: BlueEntry[], player?: BluePlayer): BluePersonal | undefined {
  if (!player)
    return
  const sources = { china: 0, news: 1, forums: 2 }
  const matches = entries.filter(item => item.game === player.game && item.category === 'class'
    && item.classChanges?.some(change => change.token === player.token && change.text.trim()))
  const newest = matches.sort((a, b) => shanghaiDay(b.publishedAt) - shanghaiDay(a.publishedAt)
    || sources[a.source] - sources[b.source] || b.publishedAt - a.publishedAt)[0]
  if (!newest)
    return
  const changes = (newest.classChanges ?? []).filter(change => change.token === player.token).map(change => change.text.trim()).filter(Boolean)
  return {
    ...player,
    publishedAt: newest.publishedAt,
    url: newest.url,
    source: newest.source,
    changes: [...new Set(changes)],
  }
}

export function blueBrief(entries: BlueEntry[], player: BluePlayer, startedAt: number): BlueBrief | null {
  const personal = latestBlueChanges(entries, player)
  if (!personal)
    return null
  // An edit to another class in the same rolling post must not repeat this reminder.
  const fingerprint = createHash('sha256').update(JSON.stringify([player.game, player.token, personal.changes])).digest('hex')
  return { personal, fingerprint, startedAt }
}
