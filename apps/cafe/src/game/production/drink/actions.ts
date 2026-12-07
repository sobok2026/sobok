import { recipeCup } from '../../../content/recipes'
import { isEspressoStation, isSteamStation, STATIONS, type StationId } from '../../../content/stations'
import { currentTicket } from '../../../features/service/orders'
import { josa } from '../../../shared/format'
import { uid } from '../../../shared/id'
import type { Action } from '../../commands'
import { type Feedback, feedback } from '../../events'
import { say } from '../../feedback'
import { cupHandsBusy } from '../../hands'
import { CUP_NAMES, cleanCupCount, cupMismatch, isReusableCup } from '../../inventory/cups'
import { addAmounts } from '../../inventory/inventory'
import type { WorkContext } from '../../work-context'
import { decideObservation, skipObservedSteps } from '../conditions'
import { applyProduction, beginProduction, chooseSetting, confirmProduction, releaseProductionTool } from '../runtime'
import type { WorkStep } from '../workflow'
import {
  craftStations,
  createCraft,
  cupRecipe,
  heldVessel,
  misplacedVessels,
  nextStep,
  operationFor,
  stepVessels,
  toolName,
  vesselBusy,
  vesselName,
  vesselPlace,
} from './rules'

type CraftAction = Extract<
  Action,
  {
    type:
      | 'take-cup'
      | 'place-cup'
      | 'pick-cup'
      | 'place-vessel'
      | 'pick-vessel'
      | 'attach-sticker'
      | 'choose'
      | 'tool'
      | 'use-start'
      | 'confirm-craft'
      | 'discard-cup'
  }
>

function machineVessel(step: WorkStep) {
  const operation = step.operation
  if ('vessel' in operation) {
    return operation.vessel
  }
  return 'into' in operation ? operation.into : undefined
}

const heldCup = (cup: NonNullable<WorkContext['state']['cup']>, servingId: string) =>
  cup.craft.location === 'hand' ? servingId : null

export function handleCraftActions(work: WorkContext, action: CraftAction) {
  const s = work.state
  const fail = (message: Feedback) => say(s, message, 'error')

  if (action.type === 'take-cup') {
    const ticket = currentTicket(s)

    if (!ticket || s.cup || s.preparation?.tool) {
      fail(feedback('drink.handle-craft-actions.1'))
      return
    }

    const kind = action.kind

    if (kind !== recipeCup(ticket.recipe, ticket.size, ticket.service)) {
      const wrong = cupMismatch(kind, recipeCup(ticket.recipe, ticket.size, ticket.service))
      const names = { service: '매장·포장', temperature: '온도', size: '사이즈', vessel: '잔 종류' }
      fail(feedback('cup.selection-mismatch', wrong.map((attribute) => names[attribute]).join(' · ')))
      return
    }

    if (!ticket.options.personalCup && !cleanCupCount(s, kind)) {
      fail(feedback('drink.handle-craft-actions.3'))
      return
    }

    if (!ticket.options.personalCup) {
      if (isReusableCup(kind)) s.reusableCups[kind].clean--
      else s.disposableCups[kind].bar--
    }
    s.cup = {
      id: uid(),
      recipe: ticket.recipe,
      orderLineId: ticket.id,
      craft: {
        ...createCraft(kind, ticket.size, ticket.customizations),
        dripBean: ticket.dripBean,
        personalCup: ticket.options.personalCup,
      },
    }
    say(
      s,
      ticket.options.personalCup
        ? feedback('drink.handle-craft-actions.4')
        : feedback('drink.handle-craft-actions.5', String(josa(CUP_NAMES[kind], '을', '를'))),
    )
    return
  }

  const cup = s.cup
  if (!cup) {
    return
  }
  const session = cup.craft
  const { steps, vesselId: servingId } = cupRecipe(cup)

  if (action.type === 'discard-cup') {
    addAmounts(s.totals.disposed, session.consumed)
    releaseProductionTool(work, session)
    s.jobs = s.jobs.filter((job) => job.cupId !== cup.id)

    if (session.personalCup) {
      say(s, feedback('drink.handle-craft-actions.6'))
    } else if (isReusableCup(session.kind)) {
      s.reusableCups[session.kind].dirty++
    } else {
      s.trash++
      s.totals.wastedCups++
    }

    s.cup = null
    say(s, feedback('drink.handle-craft-actions.7'))
    return
  }

  if (action.type === 'attach-sticker') {
    if (session.sticker) {
      fail(feedback('drink.handle-craft-actions.8'))
      return
    }

    if (session.location !== 'hand') {
      fail(feedback('drink.handle-craft-actions.9'))
      return
    }

    session.sticker = true
    say(s, feedback('drink.handle-craft-actions.10'))
    return
  }

  const step = operationFor(cup.recipe, session)
  const occupied = (station: StationId) =>
    (station === 'mix' && s.cleaning?.station === 'mix') || (station === 'prep' && !!s.preparation)

  if (action.type === 'place-cup' || action.type === 'place-vessel') {
    const held = action.type === 'place-cup' ? heldCup(cup, servingId) : heldVessel(cup)
    if (!held || !craftStations.includes(action.station)) {
      return
    }

    if (occupied(action.station)) {
      fail(feedback('drink.handle-craft-actions.11'))
      return
    }

    if (held === servingId) {
      session.location = action.station
    } else {
      session.places[held] = action.station
    }

    if (isEspressoStation(action.station)) session.espressoStation = action.station
    if (isSteamStation(action.station)) session.steamStation = action.station
    say(s, feedback('drink.handle-craft-actions.12', String(josa(vesselName(cup, held), '을', '를'))))
    return
  }

  if (action.type === 'pick-cup' || action.type === 'pick-vessel') {
    const id = action.type === 'pick-cup' ? servingId : action.vessel
    if (vesselPlace(cup, id, step) !== action.station || (id !== servingId && !session.places[id])) {
      return
    }

    if (vesselBusy(s, cup, id)) {
      fail(feedback('drink.handle-craft-actions.13'))
      return
    }

    if (cupHandsBusy(cup) || s.preparation?.tool) {
      fail(feedback('drink.handle-craft-actions.14'))
      return
    }

    if (id === servingId) {
      session.location = 'hand'
    } else {
      session.places[id] = 'hand'
    }

    say(s, feedback('drink.handle-craft-actions.5', String(josa(vesselName(cup, id), '을', '를'))))
    return
  }

  if (action.type === 'tool' && session.tool) {
    const name = toolName(session.tool)
    session.tool = null
    say(s, feedback('drink.handle-craft-actions.15', String(name)))
    return
  }

  if (!step || step.station !== action.station || session.fault) {
    return
  }

  if (!session.sticker) {
    fail(feedback('drink.handle-craft-actions.16'))
    return
  }

  if (session.location === 'hand' || heldVessel(cup) || s.preparation?.tool) {
    fail(feedback('drink.handle-craft-actions.17'))
    return
  }

  const misplaced = misplacedVessels(cup, step)[0]

  if (misplaced) {
    fail(
      feedback(
        'drink.handle-craft-actions.18',
        String(josa(vesselName(cup, misplaced.id), '을', '를')),
        String(STATIONS[step.station].name),
      ),
    )
    return
  }

  const busy = stepVessels(step, servingId).find((id) => vesselBusy(s, cup, id))

  if (busy) {
    fail(feedback('drink.handle-craft-actions.19', String(josa(vesselName(cup, busy), '이', '가'))))
    return
  }

  if (action.type === 'choose') {
    chooseSetting(session, step, action.key, action.value)
    return
  }

  if (action.type === 'confirm-craft' && step.kind === 'condition') {
    if (!action.observation || !decideObservation(steps, session, action.observation.id, action.observation.value)) {
      fail(feedback('drink.handle-craft-actions.20'))
      return
    }

    if (work.input?.kind === 'drink' && work.input.cupId === cup.id) {
      work.input = null
    }
    if (!nextStep(s)) {
      releaseProductionTool(work, session)
    }
    say(
      s,
      nextStep(s) ? feedback('drink.handle-craft-actions.21') : feedback('drink.handle-craft-actions.22'),
      'success',
    )
    return
  }

  if (action.type === 'confirm-craft' && action.observation) {
    return
  }

  if (step.requiresReusableTool && !session.reservedTool) {
    if (!s.tools.clean) {
      fail(feedback('drink.handle-craft-actions.23'))
      return
    }

    s.tools.clean--
    session.reservedTool = true
  }

  for (const id of stepVessels(step, servingId)) {
    if (id !== servingId && !session.places[id]) {
      session.places[id] = step.station
    }
  }

  const owner = { kind: 'drink' as const, id: cup.id, station: action.station, vessel: machineVessel(step) }

  if (action.type === 'tool') {
    if (step.tool) {
      session.tool = step.tool.id
      say(s, feedback('drink.handle-craft-actions.24', String(step.tool.name)))
    }
  } else if (action.type === 'use-start') {
    if (beginProduction(work, session, step, owner)) {
      skipObservedSteps(steps, session)
    }
  } else if (action.type === 'confirm-craft') {
    const lid = session.choices.lid
    if (!confirmProduction(work, session, step, owner)) {
      return
    }
    skipObservedSteps(steps, session)
    if (step.operation.action === 'serve') {
      session.lidded = lid !== undefined && lid !== 'none'
    }
    if (!nextStep(s)) {
      releaseProductionTool(work, session)
    }
    say(
      s,
      nextStep(s) ? feedback('game.complete-jobs.3', String(step.label)) : feedback('drink.handle-craft-actions.22'),
      'success',
    )
  }
}

export function applyCraft(work: WorkContext, step: WorkStep, delta: number) {
  if (work.state.cup) {
    applyProduction(work, work.state.cup.craft, step, delta)
  }
}

export function expireDrink(work: WorkContext, time: number) {
  const cup = work.state.cup
  if (!cup || cup.craft.fault || cup.craft.ingredientExpiresAt === null || cup.craft.ingredientExpiresAt > time) {
    return
  }
  cup.craft.fault = feedback('drink.expire-drink.1')
  work.state.jobs = work.state.jobs.filter((job) => job.cupId !== cup.id)
  if (work.input?.kind === 'drink') {
    work.input = null
  }
  say(work.state, feedback('drink.expire-drink.2'), 'error')
}
