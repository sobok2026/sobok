export type WriterLock = { owned: boolean; release: () => void }

export function acquireWriterLock(): Promise<WriterLock> {
  if (!navigator.locks) return Promise.resolve({ owned: false, release: () => {} })

  return new Promise((resolve) => {
    void navigator.locks
      .request('sobok-cafe-writer', { ifAvailable: true }, async (lock) => {
        if (!lock) {
          resolve({ owned: false, release: () => {} })
          return
        }

        await new Promise<void>((release) => resolve({ owned: true, release }))
      })
      .catch(() => resolve({ owned: false, release: () => {} }))
  })
}
