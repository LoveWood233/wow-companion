import type { AgreementView } from '../../shared/wow-agreements'

/** Keep the target visible even while the game cannot verify a character's progress. */
export function agreementProgressText(row: AgreementView, t: (key: string) => string): string {
  const goal = row.goal
  if (!goal)
    return row.target ?? ''
  const label = t(`wow-agreements.kinds.${goal.kind}`)
  const subject = goal.kind === 'item'
    ? `#${goal.itemId}`
    : goal.kind === 'quest'
      ? `#${goal.questId}`
      : goal.kind === 'profession' ? goal.profession : ''
  const amount = goal.kind === 'quest' ? 1 : goal.amount
  const progress = row.progress ? `${row.progress.current} / ${row.progress.target}` : goal.kind === 'quest' ? '' : String(amount)
  return [label, subject, progress].filter(Boolean).join(' · ')
}
