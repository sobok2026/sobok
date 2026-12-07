import type { StationId } from '../content/stations'
import type { DripTemperature } from './equipment/drip-coffee/rules'
import type { GameEvent } from './events'
import type { CleaningStation } from './housekeeping/cleaning/rules'
import type { GameState } from './state'

export type ActiveInput =
  | {
      kind: 'drip'
      preparationId: string
      temperature: DripTemperature
      stage: 'beans' | 'ice'
      station: 'urn' | 'grinder'
    }
  | { kind: 'drink'; cupId: string; step: number; station: StationId; operation: string }
  | { kind: 'prep'; preparationId: string; step: number; station: 'prep' }
  | { kind: 'cold'; preparationId: string; step: number; station: 'cold-prep' }
  | { kind: 'wash'; washingId: string; stage: 'scrub' | 'rinse'; station: 'wash' }
  | { kind: 'clean'; cleaningId: string; station: CleaningStation }
  | null

export type GameDraft = GameState & { events: GameEvent[] }
export type WorkContext = { state: GameDraft; input: ActiveInput }
