import { finishDripJob, settleDrip } from './equipment/drip-coffee/actions'
import { feedback } from './events'
import { say } from './feedback'
import { rackCount } from './housekeeping/washing/rules'
import { finishPreparation } from './production/preparation/actions'
import type { WorkContext } from './work-context'

export function completeJobs(work: WorkContext) {
  const s = work.state
  const finished = s.jobs.filter((job) => job.endsAt <= s.time)
  if (finished.length) s.jobs = s.jobs.filter((job) => job.endsAt > s.time)

  for (const job of finished) {
    if (job.kind === 'dishwasher') {
      s.dishwasher.clean = true
      s.totals.washed += rackCount(s.dishwasher.rack)
      say(s, feedback('game.complete-jobs.1'), 'success', 'completion')
    } else if (job.kind === 'drip-coffee') {
      finishDripJob(s, job)
    } else if (job.kind === 'cold-brew') {
      const brew = s.coldBrew
      if (brew && brew.id === job.preparationId && brew.stage === 'extracting') {
        brew.stage = 'finished'
        brew.completedAt = job.endsAt
        s.totals.prepared++
        say(s, feedback('game.complete-jobs.2'), 'success', 'completion')
      }
    } else if (job.preparationId && s.preparation?.id === job.preparationId && s.preparation.stage === 'processing') {
      s.preparation.stage = 'measuring'
      say(s, feedback('game.complete-jobs.3', String(job.label)), 'success', 'completion')
      finishPreparation(work, job.endsAt)
    } else if (job.cupId && s.cup?.id === job.cupId) {
      say(s, feedback('game.complete-jobs.3', String(job.label)), 'success', 'completion')
    }
  }
  settleDrip(s)
}
