import { isCupSurface, isTable, STATIONS, toward } from '../../../content/stations'
import { uid } from '../../../shared/id'
import type { Action } from '../../commands'
import { type Feedback, feedback } from '../../events'
import { say } from '../../feedback'
import { cupCount, emptyCupCounts, reusableCupKinds } from '../../inventory/cups'
import type { GameDraft, WorkContext } from '../../work-context'
import { CLEANING_SECONDS, type CleaningStation, cleaningHandsBusy, cupSurface, needsCleaning } from './rules'

export function handleCleaningActions(
  work: WorkContext,
  action: Extract<
    Action,
    {
      type:
        | 'start-cleaning'
        | 'collect-cup'
        | 'drop-used-cups'
        | 'clean-tool'
        | 'clean-use'
        | 'clean-confirm'
        | 'leave-cleaning'
    }
  >,
) {
  const s = work.state
  const fail = (text: Feedback) => say(s, text, 'error')

  switch (action.type) {
    case 'start-cleaning': {
      if (s.cleaning) {
        fail(feedback('cleaning.start-cleaning.1', String(STATIONS[s.cleaning.station].name)))
        break
      }

      const station = action.station

      if (station === 'mix' && s.cup?.craft.location === 'mix') {
        fail(feedback('cleaning.start-cleaning.2'))
        break
      }

      if (!isTable(station) && !needsCleaning(s, station)) {
        fail(feedback('cleaning.start-cleaning.3'))
        break
      }

      s.cleaning = {
        id: uid(),
        station,
        stage: initialStage(s, station),
        progress: 0,
        clothHeld: false,
        heldCups: emptyCupCounts(),
        trashCount: station === 'trash' ? s.trash : 0,
      }
      say(s, station === 'trash' ? feedback('cleaning.start-cleaning.4') : feedback('cleaning.start-cleaning.5'))
      break
    }
    case 'collect-cup': {
      const cleaning = s.cleaning
      if (!cleaning || !isCupSurface(cleaning.station) || cleaning.stage !== 'collect') {
        break
      }
      const table = cupSurface(s, cleaning.station)
      const kind = reusableCupKinds.find((kind) => table.cups[kind] > 0)
      if (!kind) {
        break
      }
      table.cups[kind]--
      cleaning.heldCups[kind]++
      say(s, feedback('cleaning.collect-cup.1', String(cupCount(cleaning.heldCups))))
      break
    }
    case 'drop-used-cups': {
      const cleaning = s.cleaning
      if (!cleaning || !cupCount(cleaning.heldCups) || !isCupSurface(cleaning.station)) {
        break
      }
      for (const kind of reusableCupKinds) s.reusableCups[kind].dirty += cleaning.heldCups[kind]
      cleaning.heldCups = emptyCupCounts()
      const surface = cupSurface(s, cleaning.station)

      if (!cupCount(surface.cups) && !surface.dirty) {
        s.cleaning = null
        s.totals.cleaned++
        say(s, feedback('cleaning.drop-used-cups.1', String(STATIONS[cleaning.station].name)), 'success')
        break
      }

      if (!cupCount(surface.cups)) {
        cleaning.stage = 'wipe'
      }
      say(
        s,
        feedback(
          'cleaning.drop-used-cups.2',
          String(toward(STATIONS[cleaning.station].name)),
          String(cleaning.stage === 'wipe' ? '닦아주세요.' : '남은 컵을 회수해주세요.'),
        ),
        'success',
      )
      break
    }
    case 'clean-tool':
      if (s.cleaning?.stage !== 'wipe' || cupCount(s.cleaning.heldCups)) {
        break
      }
      s.cleaning.clothHeld = !s.cleaning.clothHeld
      say(s, s.cleaning.clothHeld ? feedback('cleaning.clean-tool.1') : feedback('cleaning.clean-tool.2'))
      break
    case 'clean-use': {
      const cleaning = s.cleaning
      if (!cleaning || cleaning.stage === 'collect') {
        break
      }

      if (cleaning.stage === 'wipe' && !cleaning.clothHeld) {
        fail(feedback('cleaning.clean-use.1'))
        break
      }

      work.input = { kind: 'clean', cleaningId: cleaning.id, station: cleaning.station }
      break
    }
    case 'clean-confirm': {
      const cleaning = s.cleaning
      if (!cleaning || cleaning.stage === 'collect') {
        break
      }

      if (cleaning.clothHeld) {
        fail(feedback('cleaning.clean-confirm.1'))
        break
      }

      if (cleaning.progress < CLEANING_SECONDS[cleaning.stage]) {
        fail(feedback('cleaning.clean-confirm.2'))
        break
      }

      if (isCupSurface(cleaning.station)) {
        const surface = cupSurface(s, cleaning.station)
        surface.dirty = false

        if (cupCount(surface.cups) > 0) {
          cleaning.stage = 'collect'
          cleaning.progress = 0
          say(s, feedback('cleaning.clean-confirm.3'), 'success')
          break
        }
      } else if (cleaning.station === 'mix') {
        s.dirtyBar = 0
      } else {
        s.trash = Math.max(0, s.trash - cleaning.trashCount)
      }

      s.totals.cleaned++
      s.cleaning = null
      say(
        s,
        cleaning.station === 'trash' ? feedback('cleaning.clean-confirm.4') : feedback('cleaning.clean-confirm.5'),
        'success',
      )
      break
    }
    case 'leave-cleaning':
      if (cleaningHandsBusy(s.cleaning)) {
        fail(feedback('cleaning.leave-cleaning.1'))
        break
      }

      s.cleaning = null
      say(s, feedback('cleaning.leave-cleaning.2'))
      break
  }
}

function initialStage(s: GameDraft, station: CleaningStation) {
  if (station === 'trash') {
    return 'bag'
  }
  if (isCupSurface(station) && cupCount(cupSurface(s, station).cups)) {
    return 'collect'
  }
  return 'wipe'
}
