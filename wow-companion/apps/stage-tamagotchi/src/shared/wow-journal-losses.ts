import type { JournalRecallFact } from './wow-companion-journal-recall'

// A recollection of a loss needs neither a tally nor numeric character stats.
const lossCountPatterns = [
  /\p{N}/u,
  /[零〇一二两兩三四五六七八九十百千万萬几幾数數多好][余餘来來多\s]*(?:[次回度遍死]|连跪|連跪)/u,
  /(?:[한두세네몇열]|여러|다섯|여섯|일곱|여덟|아홉)\s*(?:번|차례|회)/u,
  /\b(?:once|twice|thrice)\b/iu,
  /(?<!\p{L})(?:one|two|three|four|five|six|seven|eight|nine|ten|several|many|couple of|dozen)\s+(?:times?|deaths?|wipes?)(?!\p{L})/iu,
  /(?<!\p{L})(?:una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|varias|uma|duas|dois|três|quatro|sete|oito|nove|dez|várias)\s+(?:veces|vez|vezes|mortes?|muertes?)(?!\p{L})/iu,
  /(?<!\p{L})(?:une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|plusieurs|una|due|tre|quattro|cinque|sei|sette|otto|nove|dieci|diverse|molte)\s+(?:fois|morts?|volta|volte|morti)(?!\p{L})/iu,
  /(?<!\p{L})(?:один|два|три|четыре|пять|шесть|семь|восемь|девять|десять|много|несколько)\s+(?:раз(?:а|ов)?|смерт(?:ь|и|ей))(?!\p{L})/iu,
  /(?<!\p{L})(?:một|hai|ba|bốn|tư|năm|sáu|bảy|tám|chín|mười|vài|nhiều)\s+(?:lần|mạng)(?!\p{L})/iu,
  /(?:ครั้ง|หน)\s*(?:หนึ่ง|สอง|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|สิบ)|(?:หนึ่ง|สอง|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|สิบ|หลาย)\s*(?:ครั้ง|หน)/u,
]

/** Filter tallies from authorized player notes and generated replies about a loss. */
export function journalReplyCountsLosses(fact: JournalRecallFact | undefined, text: string) {
  if (fact?.kind !== 'outdoor-death' && (fact?.kind !== 'instance-run' || !fact.hadDeaths))
    return false
  return lossCountPatterns.some(pattern => pattern.test(text.normalize('NFKC')))
}
