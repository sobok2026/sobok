import type { JobView, PlayerView } from '../game/player-api'
import type { SessionState } from './session-reducer'

export type HudPlan = {
  kind: 'explore' | 'work' | 'workspace' | 'pos'
  orderOwner: 'rail' | 'work' | 'workspace'
  otherJobs: readonly JobView[]
}

export function planHud(view: PlayerView, session: SessionState): HudPlan {
  const otherJobs = view.jobs
    .filter((job) => job.id !== view.work?.id && (job.ready || job.related))
    .sort((a, b) => Number(b.ready) - Number(a.ready))
    .slice(0, 2)
  if (session.panel === 'pos') return { kind: 'pos', orderOwner: 'workspace', otherJobs: [] }
  if (view.workspace) return { kind: 'workspace', orderOwner: 'workspace', otherJobs: [] }
  if (view.work) return { kind: 'work', orderOwner: 'work', otherJobs }
  return { kind: 'explore', orderOwner: 'rail', otherJobs }
}
