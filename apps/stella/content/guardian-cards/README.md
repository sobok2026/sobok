# Guardian card content

이 디렉터리는 수호령 카드 원고, 에디션 제작 계획, 사람의 시각 승인 기록과 R2 배포 매니페스트의 Git
source of truth다.

## 일일 카드 문구

`guardian-daily-copy-ko.json`은 오늘·내일 카드의 본문 원본이다. 그림 제작 원고와 분리해서 관리하므로
한마디·실천·질문을 수정할 때 그림 승인 기록을 다시 만들지 않는다.

- `readings`는 별자리 패밀리와 상황별 한마디·질문 264개를 관리한다.
- `actions`는 주제·상황·말투별 실천 58개를 관리한다. 같은 주제라도 상황이 다르면 실천이 달라진다.
- 사랑 카드의 네 그림 등급은 같은 상황의 문구를 공유한다.
- 본문은 수호령이 건네는 반말로 쓰고, 회고는 질문으로 쓴다. 날짜에 관계없이 읽을 수 있는 문구를 쓴다.
- 서비스 안내 문구와 화면 라벨은 `src/content/guardian-daily-ui.ts`가 관리한다.

그림 런타임 목록은 에디션 ID, 선택 정보, 객체 키, 작품명·수호령·이미지 설명만 포함한다.
Worker는 선택한 에디션에 일일 문구를 결합하고 완성된 카드 스냅샷을 저장한다. 화면은 이 결과를 표시한다.
런타임 생성과 Worker 초기화에서 모든 에디션에 필요한 문구가 있는지 확인한다. 문구가 빠졌거나 중복되거나
어떤 카드에서도 사용하지 않는 문구가 있으면 오류로 처리한다.

현재 제품 런타임은 자기이해 192장, 사랑 480장, 일 192장, 결정 192장 등 승인된 1,056개 에디션을 모두
오늘·내일 일일 카드 후보로 사용한다. 이전 전체 리포트와 사랑 카드 재추첨 상품은 운영하지 않으며, 기존
카드 원화와 원고를 매일 한 번 고정되는 카드 경험으로 재사용한다.

## 런타임 생성

```bash
bun --filter=@sobok/stella guardian-cards:materialize-runtime
bun --filter=@sobok/stella guardian-cards:validate
```

생성 결과는 `worker/guardian/runtime-catalog.generated.json`이다. 생성 과정은 전체 제작 카탈로그와 사람의
시각 승인 기록을 검증하고, 48개 패밀리와 1,056개 에디션을 일일 선택과 그림 표시에 필요한 최소 필드로
투영한다. 본문은 이 생성 파일에 복제하지 않는다.

## 원화 계약

- 승인 원본: Git에 넣지 않는 1080×1440 PNG
- 전달 형식: 1080×1440 WebP
- 객체 키: `guardian-cards/ko/{editionId}.{deliverySha256_12}.webp`
- cache: `public, max-age=31536000, immutable`
- 객체 배포: `.github/workflows/guardian-card-art-deploy.yml`
- bucket과 custom domain: `../sobok-ops` Terraform

기존 객체 키의 바이트를 덮어쓰지 않는다. 의미가 달라지면 새 edition ID를 만들고, 같은 의미의 원화 교정은
같은 ID와 새 콘텐츠 주소형 객체 키를 사용한다.
