import clsx from 'clsx'
import type { CupOptionView } from '../../game/player-api'
import { CUP_PROFILES, profileHeight, profileRadius, profileRim } from '../../shared/visuals/cup-profiles'

// Rack icons draw the shared cup outline at 100px per scene unit, standing on the bottom of the view box.
const ICON_SCALE = 100
const ICON_BASE = 49

export function CupIcon({ cup }: { cup: CupOptionView }) {
  const kind = cup.id as keyof typeof CUP_PROFILES
  const profile = CUP_PROFILES[kind]
  const body = cup.body
  const temperature = cup.temperature
  const center = body === 'ceramic' ? 19 : 22
  const x = (radius: number, side: number) => center + side * radius * ICON_SCALE
  const y = (height: number) => ICON_BASE - height * ICON_SCALE
  const point = (height: number, side: number) => `${x(profileRadius(profile, height), side)},${y(height)}`
  const edge = (side: number) => profile.outline.map(([radius, height]) => `${x(radius, side)},${y(height)}`)
  const base = profile.outline[0][1]
  const height = profileHeight(profile)
  const at = (share: number) => base + (height - base) * share
  const stroke = 'data-[temperature=hot]:stroke-hot data-[temperature=iced]:stroke-iced'
  const fill = clsx(
    'data-[body=ceramic]:fill-surface data-[body=glass]:fill-iced/20 data-[body=tritan]:fill-iced/20',
    'data-[body=paper]:fill-surface data-[body=plastic]:fill-iced/8',
  )
  const handle = (height - base) * ICON_SCALE

  return (
    <svg className="block h-12 w-11" viewBox="0 0 44 50" aria-hidden="true">
      {profile.saucer && (
        <rect
          x={x(profile.saucer, -1)}
          y={y(base) + 0.5}
          width={profile.saucer * 2 * ICON_SCALE}
          height={ICON_BASE - y(base) - 0.5}
          rx="1"
          strokeWidth="1.2"
          className={clsx(fill, stroke)}
          data-body={body}
          data-temperature={temperature}
        />
      )}
      <polygon
        points={[...edge(1), ...edge(-1).reverse()].join(' ')}
        strokeWidth="1.4"
        strokeLinejoin="round"
        className={clsx(fill, stroke)}
        data-body={body}
        data-temperature={temperature}
      />
      {profile.innerWall && (
        <polyline
          points={[
            `${x(profileRim(profile) - 0.012, -1)},${y(height - 0.006)}`,
            `${x(profileRadius(profile, profile.floor) - 0.014, -1)},${y(profile.floor)}`,
            `${x(profileRadius(profile, profile.floor) - 0.014, 1)},${y(profile.floor)}`,
            `${x(profileRim(profile) - 0.012, 1)},${y(height - 0.006)}`,
          ].join(' ')}
          fill="none"
          strokeWidth="1"
          className={clsx('opacity-60', stroke)}
          data-temperature={temperature}
        />
      )}
      {body === 'ceramic' && (
        <path
          d={`M${x(profileRadius(profile, at(0.75)), 1) - 1} ${y(at(0.75))} q${handle * 0.27} 0 ${handle * 0.27} ${handle * 0.25} t-${handle * 0.27} ${handle * 0.25}`}
          fill="none"
          strokeWidth="1.4"
          className={stroke}
          data-temperature={temperature}
        />
      )}
      {body === 'paper' && (
        <polygon
          points={[point(at(0.64), -1), point(at(0.64), 1), point(at(0.36), 1), point(at(0.36), -1)].join(' ')}
          className="fill-hot/35"
        />
      )}
      {body === 'plastic' && (
        <line
          x1={x(profileRadius(profile, at(0.7)) * 0.72, -1)}
          x2={x(profileRadius(profile, at(0.7)) * 0.72, 1)}
          y1={y(at(0.7))}
          y2={y(at(0.7))}
          strokeWidth="1"
          className="stroke-iced/60"
        />
      )}
    </svg>
  )
}
