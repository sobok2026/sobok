import type { StationId } from '../content/stations'
import { uid } from '../shared/id'
import type { Feedback } from './events'
import type { Job } from './state'
import type { GameDraft } from './work-context'

export function say(
  state: GameDraft,
  value: Feedback,
  tone: 'info' | 'success' | 'error' = 'info',
  category: 'feedback' | 'completion' = 'feedback',
) {
  state.events.push({ id: value.id, feedback: value, tone, category, workId: null, stepId: null })
}

export function startJob(
  state: GameDraft,
  kind: Job['kind'],
  station: StationId,
  label: string,
  seconds: number,
  extra: Partial<Job> = {},
) {
  state.jobs.push({ id: uid(), kind, station, label, startedAt: state.time, endsAt: state.time + seconds, ...extra })
}
