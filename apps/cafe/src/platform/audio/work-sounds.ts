import type { Preferences } from '../preferences'

const assetIds = [
  'bell',
  'ice-cubes',
  'pour-cup',
  'pour-milk',
  'espresso',
  'steam-machine',
  'steam-milk',
  'wipe-table',
] as const

// FLAC avoids encoder padding that would leave gaps when the five continuous sounds loop.
const assetUrls = import.meta.glob<string>('./sounds/*.flac', { eager: true, import: 'default', query: '?no-inline' })
type Asset = (typeof assetIds)[number]
type WorkSound = 'ice' | 'complete' | 'serve'
type WorkLoop = 'pour-cup' | 'pour-milk' | 'espresso' | 'steam' | 'wipe-table'
export type SoundStatus = 'off' | 'idle' | 'loading' | 'ready' | 'blocked' | 'unavailable'
type Voice = { source: AudioBufferSourceNode; gain: GainNode }

export function createWorkSounds(onStatus: (status: SoundStatus) => void) {
  let context: AudioContext | null = null
  let master: GainNode | null = null
  let muted = true
  let volume = 0.35
  let disposed = false
  let loading: Promise<void> | null = null
  let generation = 0
  let lastCueAt = -1
  let lastCue: WorkSound | null = null
  let loop: { kind: WorkLoop; voice: Voice } | null = null
  let nextSteam = 0
  const buffers = new Map<Asset, AudioBuffer>()
  const voices = new Set<Voice>()
  const abort = new AbortController()

  const notify = (status: SoundStatus) => {
    if (!disposed) {
      onStatus(muted ? 'off' : status)
    }
  }

  function stopVoice(voice: Voice) {
    if (!context) {
      return
    }
    voice.gain.gain.cancelScheduledValues(context.currentTime)
    voice.gain.gain.setTargetAtTime(0, context.currentTime, 0.006)
    voice.source.stop(context.currentTime + 0.03)
  }

  function stop() {
    generation++
    if (loop) {
      stopVoice(loop.voice)
    }
    loop = null
    for (const voice of voices) stopVoice(voice)
    voices.clear()
  }

  function configure(preferences: Preferences) {
    muted = preferences.muted
    volume = preferences.volume
    if (master && context) {
      master.gain.setTargetAtTime(muted ? 0 : volume * 0.8, context.currentTime, 0.015)
    }
    if (muted || volume === 0) {
      stop()
    }
    notify(currentStatus())
  }

  function currentStatus(): SoundStatus {
    if (loading) {
      return 'loading'
    }
    if (!context) {
      return 'idle'
    }
    return context.state === 'running' && buffers.size === assetIds.length ? 'ready' : 'blocked'
  }

  async function unlock() {
    if (disposed || muted) {
      return
    }

    try {
      if (!context) {
        context = new AudioContext()
        master = context.createGain()
        master.gain.value = volume * 0.8
        master.connect(context.destination)
        context.onstatechange = () => {
          if (context?.state !== 'running') {
            notify('blocked')
          } else if (buffers.size === assetIds.length) {
            notify('ready')
          }
        }
      }

      if (context.state !== 'running') {
        await context.resume()
      }
      if (disposed || muted) {
        return
      }

      if (context.state !== 'running') {
        notify('blocked')
        return
      }

      if (!loading && buffers.size !== assetIds.length) {
        notify('loading')
        const audioContext = context
        loading = Promise.all(
          assetIds
            .filter((id) => !buffers.has(id))
            .map(async (id) => {
              const response = await fetch(assetUrls[`./sounds/${id}.flac`]!, { signal: abort.signal })
              if (!response.ok) {
                throw new Error('Sound unavailable')
              }
              const buffer = await audioContext.decodeAudioData(await response.arrayBuffer())
              if (!disposed) {
                buffers.set(id, buffer)
              }
            }),
        )
          .then(() => undefined)
          .finally(() => {
            loading = null
          })
      }

      if (loading) {
        await loading
      }
      notify('ready')
    } catch {
      notify('unavailable')
    }
  }

  function createVoice(asset: Asset, level: number, rate = 1, delay = 0, repeats = false): Voice | null {
    const buffer = buffers.get(asset)
    if (!context || !master || !buffer || muted || volume === 0 || context.state !== 'running' || disposed) {
      return null
    }
    const source = context.createBufferSource()
    const gain = context.createGain()
    source.buffer = buffer
    source.playbackRate.value = rate
    source.loop = repeats
    source.connect(gain)
    gain.connect(master)
    const start = context.currentTime + delay
    gain.gain.setValueAtTime(0, start)
    gain.gain.linearRampToValueAtTime(level, start + 0.008)
    const voice = { source, gain }
    source.onended = () => {
      source.disconnect()
      gain.disconnect()
      voices.delete(voice)
    }
    source.start(start)

    if (!repeats) {
      const end = start + buffer.duration / rate
      gain.gain.setValueAtTime(level, Math.max(start + 0.008, end - 0.015))
      gain.gain.linearRampToValueAtTime(0, end)
      source.stop(end + 0.01)
    }

    return voice
  }

  function hit(asset: Asset, level: number, rate = 1, delay = 0) {
    while (voices.size >= 3) {
      const first = voices.values().next().value as Voice
      stopVoice(first)
      voices.delete(first)
    }

    const voice = createVoice(asset, level, rate, delay)
    if (voice) {
      voices.add(voice)
    }
  }

  function play(sound: WorkSound) {
    if (!context || muted || volume === 0 || disposed || context.state !== 'running') {
      return
    }
    if (sound === lastCue && context.currentTime - lastCueAt < 0.06) {
      return
    }
    lastCue = sound
    lastCueAt = context.currentTime

    switch (sound) {
      case 'ice':
        hit('ice-cubes', 0.6)
        break
      case 'complete':
        hit('bell', 0.25, 0.95)
        break
      case 'serve':
        hit('bell', 0.22)
        break
    }
  }

  function setLoop(kind: WorkLoop | null) {
    if (muted || volume === 0 || context?.state !== 'running') {
      kind = null
    }
    if (loop?.kind === kind) {
      return
    }
    if (loop) {
      stopVoice(loop.voice)
    }
    loop = null
    if (!kind) {
      return
    }
    const steamAsset = nextSteam % 2 === 0 ? 'steam-machine' : 'steam-milk'
    const asset = kind === 'steam' ? steamAsset : kind
    const voice = createVoice(asset, kind === 'wipe-table' ? 0.6 : 0.75, 1, 0, true)

    if (voice) {
      loop = { kind, voice }
      if (kind === 'steam') {
        nextSteam++
      }
    }
  }

  return {
    configure,
    unlock,
    play,
    setLoop,
    stop,
    async preview() {
      const current = generation
      await unlock()
      if (current === generation) {
        play('serve')
      }
    },
    dispose() {
      stop()
      disposed = true
      abort.abort()
      buffers.clear()

      if (context) {
        context.onstatechange = null
        void context.close().catch(() => undefined)
      }

      context = null
      master = null
    },
  }
}
