import { useSyncExternalStore } from 'react'
import type { SessionController } from '../experience/session'

export const usePlayer = (session: SessionController) => useSyncExternalStore(session.subscribe, session.getPlayer)
export const useShell = (session: SessionController) => useSyncExternalStore(session.subscribe, session.getShell)

export const useNotices = (session: SessionController) =>
  useSyncExternalStore(session.subscribe, () => session.getSnapshot().notices)

export const useHeldAction = (session: SessionController) =>
  useSyncExternalStore(session.subscribe, () => session.getSnapshot().heldAction)
