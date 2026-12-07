import { current, type Draft, isDraft } from 'immer'

/** Copy values when a new game entity must own data independently of its source. */
export function copyStateValue<T extends object>(value: T): T {
  return structuredClone(isDraft(value) ? current<T>(value as Draft<T>) : value)
}
