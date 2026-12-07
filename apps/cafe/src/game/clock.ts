import { advanceCustomer } from '../features/service/customer-progress'
import { advanceWork } from './active-work'
import { settleDrip } from './equipment/drip-coffee/actions'
import { ICE, settleIce } from './equipment/ice/rules'
import { settleFood } from './food/rules'
import { completeJobs } from './jobs'
import { expireDrink } from './production/drink/actions'
import { expirePreparation } from './production/preparation/actions'
import type { WorkContext } from './work-context'

/** Settle scheduled deadlines chronologically, independently of the display frame rate. */
export function advanceGameClock(work: WorkContext, seconds: number, heldSeconds: number, customers = true) {
  const state = work.state
  const end = state.time + Math.max(0, seconds)
  let held = heldSeconds

  while (state.time < end) {
    let next = end

    const include = (time: number | null) => {
      if (time !== null && time > state.time && time < next) next = time
    }

    for (const job of state.jobs) include(job.endsAt)
    for (const batch of state.batches) if (batch.amount > 0) include(batch.expiresAt)
    include(state.foodWork?.heatingEndsAt ?? null)
    include(state.cup?.craft.ingredientExpiresAt ?? null)
    include(state.preparation?.ingredientExpiresAt ?? null)
    if (state.ice.enabled && state.ice.stored < ICE.capacity && state.ice.cycleStartedAt !== null)
      include(state.ice.cycleStartedAt + ICE.cycleSeconds)
    const duration = next - state.time
    // Material is consumed during the interval; expiry is applied at its ending boundary.
    if (work.input) advanceWork(work, duration, held)
    held = work.input ? held + duration : 0
    state.time = next
    completeJobs(work)
    settleIce(state)
    settleFood(state)
    expirePreparation(work, next)
    expireDrink(work, next)
    settleDrip(state)
    if (customers) advanceCustomer(work, duration)
  }

  return work.input ? held : 0
}
