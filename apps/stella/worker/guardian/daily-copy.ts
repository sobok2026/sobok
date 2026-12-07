import { z } from 'zod'
import dailyCopySource from '../../content/guardian-cards/guardian-daily-copy-ko.json'
import { GUARDIAN_DAILY_TONES, type GuardianDailyTheme, type GuardianDailyTone } from './daily-contract'

const nonEmptyText = z.string().trim().min(1)

const readingSchema = z.strictObject({
  familyId: nonEmptyText,
  contextId: nonEmptyText,
  oneLine: nonEmptyText,
  reflection: nonEmptyText.endsWith('?'),
})

const source = z
  .strictObject({
    locale: z.literal('ko'),
    actions: z.record(nonEmptyText, z.partialRecord(z.enum(GUARDIAN_DAILY_TONES), nonEmptyText)),
    readings: z.array(readingSchema),
  })
  .parse(dailyCopySource)

type CopySelection = {
  familyId: string
  contextId: string
  theme: GuardianDailyTheme
  tone: GuardianDailyTone
}

type DailyCopy = { oneLine: string; action: string; reflection: string }

const readingByKey = new Map<string, z.infer<typeof readingSchema>>()

for (const reading of source.readings) {
  const key = `${reading.familyId}.${reading.contextId}`
  if (readingByKey.has(key)) throw new Error(`Duplicate guardian daily reading: ${key}`)
  readingByKey.set(key, reading)
}

export function guardianDailyCopy(selection: CopySelection): DailyCopy {
  const readingKey = `${selection.familyId}.${selection.contextId}`
  const actionKey = `${selection.theme}.${selection.contextId}`
  const reading = readingByKey.get(readingKey)
  const action = source.actions[actionKey]?.[selection.tone]
  if (!reading || !action) throw new Error(`Guardian daily copy is missing: ${readingKey} (${selection.tone})`)

  return { oneLine: reading.oneLine, action, reflection: reading.reflection }
}

export function validateGuardianDailyCopyCoverage(editions: readonly CopySelection[]): void {
  const usedReadings = new Set<string>()
  const usedActions = new Set<string>()

  for (const edition of editions) {
    guardianDailyCopy(edition)
    usedReadings.add(`${edition.familyId}.${edition.contextId}`)
    usedActions.add(`${edition.theme}.${edition.contextId}:${edition.tone}`)
  }

  for (const key of readingByKey.keys()) {
    if (!usedReadings.has(key)) throw new Error(`Guardian daily reading has no card: ${key}`)
  }

  for (const [key, actions] of Object.entries(source.actions)) {
    for (const tone of Object.keys(actions)) {
      if (!usedActions.has(`${key}:${tone}`)) throw new Error(`Guardian daily action has no card: ${key} (${tone})`)
    }
  }
}
