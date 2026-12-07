import clsx from 'clsx'
import { useState } from 'react'
import type { SessionController } from '../../experience/session'
import type { ReferenceTarget } from '../../game/player-api'
import type { ReferenceApi, ReferenceDocument } from '../../game/reference-api'

const kinds = { drink: '음료', preparation: '부재료', procedure: '작업 절차' }
const normalize = (value: string) => value.normalize('NFKC').replace(/\s/g, '').toLocaleLowerCase('ko')

const manual: ReferenceDocument = {
  id: 'manual',
  title: '업무 안내',
  subtitle: null,
  notes: [],
  review: [],
  sections: [
    {
      title: '주문과 제조',
      paragraphs: [
        '접수된 주문의 라벨을 읽고 컵을 고르세요. 컵을 들고 스티커 프린터에서 스티커를 붙인 뒤 제조해요.',
        '단계마다 사용하는 용기를 해당 작업대에 놓아요. 우유 계량과 스팀은 피처로 하며, 컵은 필요한 작업대에만 가져가요.',
        '제조량·장비 설정·제공 용기는 제조법과 주문 라벨을 보고 직접 판단해요. 작업 화면에는 현재 계기값만 표시해요.',
        '길게 누르면 빠르게 붓고 짧게 누르면 조금씩 보충해요. 도구를 놓고 계량 확인을 누르면 판정해요. 모자라면 이어서 작업하고 너무 많이 넣었다면 다시 만들어요.',
        '컵 상단 눈금은 테두리까지의 거리(mm), 점선은 이번 단계의 시작 수위예요. 장비 작동 중에는 다른 일을 할 수 있어요.',
      ],
    },
    {
      title: '재료와 기한',
      paragraphs: [
        '창고에서 원팩을 입고한 뒤 자료의 보관 기준을 확인하고 직접 옮겨 놓아요. 개봉·라벨을 마치면 제조에 사용할 수 있어요.',
        '기한은 직접 계산해 적어요. 일·개월 기한은 시작일을 첫날로 세고, 시간 기한은 시작 시각부터 세어요. 배합의 기한은 넣은 원재료 중 가장 이른 기한을 넘길 수 없어요.',
        '주문 제조에 쓸 재료는 바에 보충하고, 예비 재료는 백룸에 보관해요. 이동하거나 라벨을 다시 써도 제조·개봉 시각과 잔량은 유지돼요.',
        '제조법을 열면 게임 시간이 멈추고 작업 입력은 해제돼요. 닫으면 작성 중인 값으로 돌아와요.',
      ],
    },
    {
      title: '세척·청소·보충',
      paragraphs: [
        '사용한 컵을 회수해 백룸에서 세척하세요. 씻은 컵은 컵 보관대, 피처는 도구 선반에 놓아야 다시 사용할 수 있어요.',
        '식기세척기는 후드를 올려 랙에 용기를 담고 후드를 내리면 운전해요. 세척이 끝나면 후드를 올리고 랙을 건조대에 꺼내세요.',
        '얼룩은 천을 집어 닦고, 도구를 놓은 뒤 완료를 확인해요. 손을 떼면 진행량은 남지만 청소를 취소하면 처음부터 다시 닦아요.',
        '얼음은 제빙기에서 통에 담아 아이스 빈에 보충해요. 남은 얼음을 비우고 빈 통도 제자리에 돌려놓으세요. 냅킨·빨대·설탕은 창고에서 컨디먼트 바로 운반해요.',
      ],
    },
    {
      title: '푸드와 마감',
      paragraphs: [
        '푸드는 냉장고에서 진열하고 쇼케이스에서 집어요. 데워 달라는 요청이면 오븐에서 가열한 뒤 픽업대에서 제공 방식을 맞춰 전달해요.',
        'POS에서 신규 주문 접수를 마감하고 매장 현황에서 남은 필수 업무를 확인하세요. 손님 응대와 정리를 마치면 결산해요.',
        '콜드 브루 추출은 다음 날로 이어질 수 있어요. 다음 날로 넘어가도 판매가 자동으로 발생하지 않아요.',
      ],
    },
  ],
}

const keyboard = [
  ['W A S D', '이동'],
  ['Shift', '누르는 동안 달리기'],
  ['마우스·방향키', '둘러보기'],
  ['E', '집기·놓기·작업대 열기'],
  ['G', '도구 집기·놓기'],
  ['1–9', '화면에 표시된 장비 설정 선택'],
  ['클릭·Space', '작동·계량·문지르기'],
  ['F', '계량 확인·단계 마치기·전달'],
  ['Q 길게', '폐기·작업 취소'],
  ['L', '주문 라벨'],
  ['H', '도움말'],
  ['M', '매장 현황'],
  ['Esc', '닫기·일시정지'],
]

const touch = [
  ['왼손 스틱', '밀어서 이동·조금 밀면 천천히'],
  ['스틱을 위로 더 밀기', '누르는 동안 달리기'],
  ['빈 화면 드래그', '둘러보기'],
  ['작업 버튼', '표시된 작업 실행'],
  ['누르는 작업', '손을 떼거나 이동하면 멈춤'],
  ['길게 누르기', '폐기·작업 취소'],
  ['작업대 머리말', '작업대 이름·닫기'],
  ['주문 요약의 라벨', '주문 라벨 열기'],
  ['화면 오른쪽 위 메뉴', '일시정지·설정·저장 관리·도움말'],
]

export default function ReferenceReader({
  api,
  target,
  session,
}: {
  api: ReferenceApi
  target: ReferenceTarget
  session: SessionController
}) {
  const [tab, setTab] = useState(session.session.started ? 'current' : 'manual')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [selected, setSelected] = useState<string | null>(null)
  const [variantId, setVariant] = useState<string | null>(null)
  const [size, setSize] = useState<string | undefined>()

  const list = api.catalogue.filter(
    (entry) => (category === 'all' || category === entry.kind) && normalize(entry.name).includes(normalize(query)),
  )
  const entry = api.catalogue.find((entry) => entry.id === selected)
  const variant = entry?.variants.find((item) => item.id === variantId) ?? entry?.variants[0]
  const recipe = entry && variant ? api.recipe(entry.id, variant.id, size) : null
  const documents = api.read(target)
  const tip = api.currentHelp(session.session.panel ?? session.session.target)
  const tabs = [
    ['current', '현재 제조법'],
    ['now', '지금 할 일'],
    ['library', '자료실'],
    ['manual', '업무 안내'],
    ['controls', '조작법'],
  ]

  return (
    <div className="text-base leading-relaxed">
      <nav aria-label="도움말 분류" className="mb-5 flex flex-wrap gap-2">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            className={clsx(
              'min-h-11 rounded-xl border border-control-line bg-control px-3 py-2',
              'aria-pressed:border-brand aria-pressed:bg-brand/10 aria-pressed:font-semibold',
            )}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>
      <p className="mb-4 text-sm text-muted">자료를 읽는 동안 게임 시간이 멈춰요.</p>
      {tab === 'current' &&
        (documents.length ? (
          documents.map((doc) => <Document key={doc.id} view={doc} />)
        ) : (
          <p>진행 중인 제조가 없어요. 자료실에서 제조법을 찾을 수 있어요.</p>
        ))}
      {tab === 'now' && (
        <section className="rounded-xl bg-control p-4">
          <h3 className="text-lg font-semibold">{tip.title}</h3>
          <p className="mt-2">{tip.action}</p>
          <p className="mt-2 text-body text-muted">{tip.reason}</p>
        </section>
      )}
      {tab === 'manual' && <Document view={manual} />}
      {tab === 'controls' && (
        <>
          <p className="mb-3 text-body text-muted">터치 화면은 가로로 돌리면 매장을 더 넓게 볼 수 있어요.</p>
          <dl className="divide-y divide-line">
            {(session.session.touch ? touch : keyboard).map(([input, action]) => (
              <div key={input} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] gap-4 py-3">
                <dt className="font-medium">{input}</dt>
                <dd className="text-muted">{action}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {tab === 'library' && (
        <>
          <p className="mb-4 text-body text-muted">
            전체 자료 {api.catalogue.length}개 · 현재 매장에서 판매하지 않는 메뉴도 있어요.
          </p>
          <div className="mb-4 grid gap-3">
            <label className="grid gap-1.5 text-sm text-muted">
              제조법 이름 검색
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="예: 말차, 콜드 브루"
                className="min-h-11 rounded-xl border border-control-line bg-control px-3 text-base text-ink"
              />
            </label>
            <label className="flex flex-wrap items-center gap-3 text-sm text-muted">
              분류
              <select
                className="min-h-11 rounded-lg border border-control-line bg-control px-3 text-base text-ink"
                value={category}
                onChange={(event) => setCategory(event.target.value)}
              >
                <option value="all">전체</option>
                {Object.entries(kinds).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
              <span role="status">{list.length}개</span>
            </label>
          </div>
          <div className="mb-5 max-h-64 overflow-y-auto rounded-xl border border-line">
            {list.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={selected === item.id}
                className={clsx(
                  'block min-h-11 w-full border-b border-line px-4 py-3 text-left',
                  'last:border-0 aria-pressed:bg-brand/8 aria-pressed:font-semibold',
                )}
                onClick={() => {
                  setSelected(item.id)
                  setVariant(null)
                  setSize(undefined)
                }}
              >
                {item.name}
                <span className="ml-2 text-sm text-muted">{kinds[item.kind]}</span>
              </button>
            ))}
          </div>
          {!list.length && <p>검색 결과가 없어요.</p>}
          {entry && variant && (
            <>
              <div className="mb-4 flex flex-wrap gap-4">
                <label className="grid gap-1.5 text-sm text-muted">
                  제조 구분
                  <select
                    className="min-h-11 rounded-lg border border-control-line bg-control px-3 text-base text-ink"
                    value={variant.id}
                    onChange={(event) => {
                      setVariant(event.target.value)
                      setSize(undefined)
                    }}
                  >
                    {entry.variants.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
                {variant.sizes.length > 0 && (
                  <label className="grid gap-1.5 text-sm text-muted">
                    사이즈
                    <select
                      className="min-h-11 rounded-lg border border-control-line bg-control px-3 text-base text-ink"
                      value={size ?? variant.sizes[0].id}
                      onChange={(event) => setSize(event.target.value)}
                    >
                      {variant.sizes.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              {recipe && <Document view={recipe} />}
            </>
          )}
        </>
      )}
    </div>
  )
}

function Document({ view }: { view: ReferenceDocument }) {
  return (
    <article className="mb-6 last:mb-0">
      <h3 className="text-xl font-semibold">{view.title}</h3>
      {view.subtitle && <p className="mt-1 text-body text-muted">{view.subtitle}</p>}
      {view.review.length > 0 && (
        <details className="mt-4 rounded-xl border border-line bg-control p-4">
          <summary className="min-h-11 font-medium">원문 확인이 필요한 부분</summary>
          <ul className="list-disc space-y-2 pl-5 text-body text-muted">
            {view.review.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </details>
      )}
      <div className="mt-5 grid gap-5">
        {view.sections.map((section, index) => (
          <section
            key={`${index}:${section.title}`}
            aria-current={section.current ? 'step' : undefined}
            className="rounded-xl aria-[current=step]:bg-brand/8 aria-[current=step]:p-4"
          >
            <h4 className="mb-2 text-lg font-semibold">{section.title}</h4>
            {section.paragraphs.map((text, i) => (
              <p key={`${i}:${text}`} className="mt-2 text-base leading-relaxed">
                {text}
              </p>
            ))}
          </section>
        ))}
      </div>
      {view.notes.length > 0 && (
        <aside className="mt-5 border-t border-line pt-4 text-body leading-relaxed text-muted">
          {view.notes.map((note, i) => (
            <p key={`${i}:${note}`} className="mt-2">
              {note}
            </p>
          ))}
        </aside>
      )}
    </article>
  )
}
