# Frontend Design Tokens

**Status:** Active
**Theme:** Ledger DS dark/light · shadcn/ui semantic aliases
**Source files:** `frontend/src/index.css`, `frontend/tailwind.config.js`, `frontend/src/ds/**`, `frontend/src/components/ui/**`

## Scope

이 문서는 현재 프론트엔드의 시각 토큰 source of truth다. 값은 T087(2026-12)에서 새로 정했고 쓰는 규칙은 T088에서 더했다.
`frontend/src/components/ui/**`는 현행 shadcn/ui 래퍼다. 이전 `pages/**`, `lib/chartTheme.ts`와 구 컴포넌트는 현행 토큰의 출처가 아니다.

현재 구현은 아래 계층을 사용한다.

- CSS variable: `--ds-*`
- Tailwind semantic alias: `bg-*`, `text-*`, `border-*`, semantic color group
- UI primitives: `frontend/src/components/ui/**` (shadcn/ui)와 기존 `frontend/src/ds/**`
- Feature page: `frontend/src/features/**`
- Shell: `frontend/src/shell/**`

## Token Layers

1. `frontend/src/index.css`
   - 실제 CSS variable 값이 정의되는 layer
   - dark 기본값과 `[data-theme='light']` 오버라이드를 포함한다

2. `frontend/tailwind.config.js`
   - CSS variable을 Tailwind alias로 노출하는 layer
   - 실색상 source of truth가 아니라 alias map이다

3. `frontend/src/ds/**`
   - 화면 뼈대, 필드, 달 칸, 차트 primitive가 token을 실제 UI에 적용하는 layer
   - chart primitive도 `var(--ds-chart-*)`를 직접 사용한다

### shadcn/ui 연결

| 용도 | CSS alias | 근거 |
| --- | --- | --- |
| 화면과 판 | `--background`, `--foreground`, `--card`, `--card-foreground` | DS 배경과 기본 글자색 |
| 결과가 남는 버튼 | `--primary`, `--primary-foreground` | 글자색을 바탕으로 쓴다. 강조색은 버튼이 아니라 고른 상태에 쓴다 |
| 보조 컨트롤 | `--secondary`, `--secondary-foreground` | 조용한 바탕 |
| 고른 상태 | `--accent`, `--ds-accent-bg`, `--ds-bg-selected` | 메뉴, 칩, 붙은 버튼, 고른 행 |
| 입력과 초점 | `--input`, `--ring` | 입력 테두리, 키보드 초점 |
| 팝오버와 시트 | `--popover`, `--popover-foreground`, `--border` | DS raised 표면과 경계 |
| 보조 라벨 | `--muted`, `--muted-foreground` | DS inset과 보조 글자색 |
| 위험 | `--destructive` | 삭제·되돌리기 |

Tailwind의 shadcn 경계는 `border-ui-border`, 기존 DS 경계는 `border-border`다. 두 이름은 같은 값을 가리킨다.

## 색의 성격

- 어두운 화면이 기본이고 따뜻한 검정(`#121110`) 위에 판(`#1a1817`)을 놓는다. 밝은 화면은 흰 바탕이다.
- 강조색은 남보라 하나(어두움 `#97a3f7`, 밝음 `#4655cf`)다. 고른 상태, 기록이 이어진 달 칸, 강조하는 그래프 하나에 쓴다.
- 추정 색은 청록(어두움 `#5cc8d6`, 밝음 `#0b7285`)이고 월말 추정과 그 가정에만 쓴다.
- 작은 글자는 놓이는 바탕에서 명암비 4.5:1 이상이어야 한다. 글자색이나 바탕색을 바꾸면 두 테마에서 다시 잰다.
- 색만으로 뜻을 전하지 않는다. 부호, 글자, 빗금, 아이콘 가운데 하나를 함께 둔다.

## Typography

### Font Families

- `--ds-font-sans`: `Pretendard Variable`, `Pretendard`, `-apple-system`, `Segoe UI`, `system-ui`, `sans-serif`
- `--ds-font-mono`: `JetBrains Mono`, `ui-monospace`, `SFMono-Regular`, `monospace`

### Type Scale

| Token | Size | Primary usage |
| --- | ---: | --- |
| `text-display` | 32px / 38px | 그래프 옆의 가장 큰 숫자 |
| `text-page` | 28px / 36px | 화면 제목 |
| `text-kpi` | 23px / 31px | 요약 숫자 줄의 값 |
| `text-title` | 17px / 24px | 구역 제목 |
| `text-section` | 15px / 22px | 구역 안의 작은 제목 |
| `text-body` | 14px / 22px | 본문 |
| `text-label` | 13.5px / 19px | 항목 이름, 버튼, 표의 줄 |
| `text-caption` | 12.5px / 18px | 설명, 보조 글, 배지 |
| `text-micro` | 12px / 16px | 표 머리, 그래프 축. 이보다 작은 글자는 쓰지 않는다 |

Rules:

- Do not scale font size with viewport width.
- 제목용 큰 글자(`display`, `page`, `kpi`, `title`)에만 스케일에 정해 둔 좁은 자간을 쓴다. 본문과 작은 글자의 자간은 좁히지 않는다.
- 금액과 날짜처럼 줄을 맞추는 숫자에는 `.tnum`을 쓴다.
- Avoid arbitrary `text-[Npx]`.
- Dense operational surfaces should prefer `text-label`, `text-caption`, and `text-micro`.
- 클래스는 `lib/utils.ts`의 `cn`으로 합친다. `cn`은 tailwind-merge에 이 표의 글자 크기 이름을 알려 두었으므로 `text-micro`와 `text-text-secondary` 같은 크기·색 클래스를 함께 써도 서로 지워지지 않는다. 글자 크기를 새로 더하면 `cn` 설정에도 더한다 (T059).

## Surface Tokens

| CSS var | Tailwind alias | Usage |
| --- | --- | --- |
| `--ds-bg-base` | `bg-bg-base` | 화면 바탕 |
| `--ds-bg-side` | `bg-bg-side` | 사이드바, 표 머리 |
| `--ds-bg-surface` | `bg-bg-surface` | 판 |
| `--ds-bg-raised` | `bg-bg-raised` | 팝오버, 시트 |
| `--ds-bg-inset` | `bg-bg-inset` | 조용한 바탕: 필터, 펼친 줄 |
| `--ds-bg-hover` | `bg-bg-hover` | 포인터를 올린 줄과 버튼 |
| `--ds-bg-selected` | `bg-bg-selected` | 고른 줄 |

## 화면 뼈대

`ds/layout.tsx`가 적용한다.

- 화면 폭 기준: `sm` 560px, `md` 711px(아이콘 사이드바), `lg` 960px, `xl` 1161px(이름 있는 사이드바), `2xl` 1536px. 711px 아래는 위쪽 메뉴다.
- 본문은 최대 1180px(`max-w-content`).
- 화면 순서는 제목 → 요약 숫자 한 줄 → 구역이다. 요약 숫자는 카드로 감싸지 않고 위아래 선으로만 나눈다.
- 구역 사이는 28·32·36px(좁음·중간·넓음), 구역 안은 14px이다.
- 모서리는 6px(`sm`), 8px(`md`, 버튼·입력·칩), 12px(`lg`, 판)이다. 그림자는 떠 있는 것에만 쓴다.
- 표나 막대가 다 들어가지 않으면 그 영역만 가로로 움직인다.

## 달 칸

한 칸이 한 달이다. `ds/cells.ts`의 다섯 상태만 쓴다.

| 상태 | 모양 | 뜻 |
| --- | --- | --- |
| `on` | 강조색으로 채움 | 연결된 거래가 있는 달 |
| `past` | 옅은 강조색 (`--ds-cell-past`) | 기록을 시작하기 전에 지나간 회차 |
| `missing` | 경고색 빗금과 테두리 (`.cell-missing`) | 지난 달인데 연결된 거래가 없음 |
| `rest` | 회색으로 채움 (`--ds-cell-rest`) | 남은 회차. 예정 지급이 아니라 약정에 적힌 수에서 센 칸 |
| `empty` | 테두리만 (`.cell-empty`) | 자료가 없거나 판단할 수 없음 |

칸 줄에는 읽기 도구용 요약 문장과 색 설명을 함께 둔다. 칸을 채운 양이 잔액이나 상환 비율을 뜻하지 않는다.

## Border Tokens

| CSS var | Tailwind alias | Usage |
| --- | --- | --- |
| `--ds-border-subtle` | `border-border-subtle` | low-emphasis divider |
| `--ds-border-default` | `border-border` | default control/card border |
| `--ds-border-strong` | `border-border-strong` | focused or high-emphasis boundary |

## Text Tokens

| CSS var | Tailwind alias | Usage |
| --- | --- | --- |
| `--ds-text-primary` | `text-text-primary` | primary values and titles |
| `--ds-text-secondary` | `text-text-secondary` | secondary labels and row text |
| `--ds-text-muted` | `text-text-muted` | helper/meta text |
| `--ds-text-faint` | `text-text-faint` | tertiary and low-emphasis annotations |

## Semantic Tokens

| Meaning | Foreground | Background | Border |
| --- | --- | --- | --- |
| Accent | `text-accent` | `bg-accent-bg` | `border-accent-border` |
| Income | `text-income` | `bg-income-bg` | `border-income-border` |
| Expense | `text-expense` | `bg-expense-bg` | `border-expense-border` |
| Transfer | `text-transfer` | `bg-transfer-bg` | `border-transfer-border` |
| Warning | `text-warn` | `bg-warn-bg` | `border-warn-border` |
| Estimate | `text-estimate` | `bg-estimate-bg` | `border-estimate-border` |

`estimate` is reserved for estimated or inferred financial values. Do not reuse it as a generic accent. 추정 구간의 면은 `.hatch-estimate` 빗금으로도 구분한다. 기록된 누적·스냅샷·약정에는 쓰지 않는다.

## Chart Tokens

- Grid and axis: `--ds-chart-grid`, `--ds-chart-axis`
- 돈의 흐름 그림: `--ds-chart-ribbon`(띠), `--ds-chart-in`·`--ds-chart-out`(들어온 쪽과 나간 쪽 기둥)
- Core series: `--ds-chart-income`, `--ds-chart-expense`, `--ds-chart-net`
- Category palette: `--ds-chart-1` … `--ds-chart-5`를 금액이 큰 순서대로 쓰고 나머지는 `--ds-chart-other`로 묶는다. 고정된 뜻은 없다. `--ds-chart-6` … `--ds-chart-11`은 갈래가 더 많은 그림을 나눌 때만 쓴다.
- Allocation palette: `--ds-flow-*`(홈과 줄일 수 있는 돈 공통) — 약정, 보호, 조정 가능, 조정 가능한 정기 지급, 미정, 남은 돈
- `MonthBars`: 강조하는 달 하나는 강조색, 나머지는 `--ds-cell-past`, 기록 없는 달은 `.cell-empty`

이웃한 두 색은 사이에 틈이나 글자를 두어 색을 구별하지 못해도 나뉘어 보이게 한다.

## Usage Rules

- Component/page code should not hardcode raw hex values.
- Token value changes belong in `frontend/src/index.css`.
- Tailwind config should only expose aliases.
- Shared visual behavior belongs in `frontend/src/ds/**` or `frontend/src/components/ui/**`, not feature pages.
- Use `format.ts` helpers for money, percent, dates, and em dash display.
- 짧은 정보를 `·`, `|`, `/` 같은 기호로 잇지 않는다. `Meta`·`Gap`의 간격이나 줄로 나눈다. 날짜와 회차(`3 / 12`), 한 카테고리의 위아래 이름(`대분류 / 소분류`)은 예외다.
- 배지 바탕색은 사람이 살펴봐야 할 예외에만 쓴다. 보통 상태는 글로 적는다.
- 고른 상태는 바탕색으로 보인다. 글자 굵기를 바꾸면 폭이 달라져 옆이 밀리므로 바꾸지 않는다.
- 한 화면에 채운 단추(`default`)는 하나까지다. 바뀐 것이 없으면 저장 단추를 끈다.
- 막대 끝은 모두 각지게 그린다. 달·회차를 나타내는 칸과 범례 표시는 모서리를 2~5px 둥글린다. 값이 하나뿐인 달도 점으로 보인다.
- 불러오는 자리(`FiguresSkeleton`, `RowsSkeleton`)는 완성된 화면과 높이를 맞춘다. 화면마다 1440×800에서 누적 레이아웃 이동(CLS)이 0.1을 넘지 않아야 한다.
- 화면 말은 하나로 쓴다: 남은 돈(잔여), 나간 돈(총지급), 들어온 돈, 추정(전망), 기록(관측), 조정 가능성.

## Documentation Cross Reference

- Current route composition: `docs/frontend/page-wireframes.md`
- Current component surface: `docs/frontend/components-and-design-token-inventory.md`
- 확정된 시안: `docs/frontend/mockups/t086-commitments-ledger.html`, `docs/frontend/mockups/t087-all-pages.html`
- Original remake design package: `docs/frontend-remake/**`
