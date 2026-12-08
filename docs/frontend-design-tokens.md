# Frontend Design Tokens

**Status:** Active
**Theme:** Ledger DS dark/light · shadcn/ui semantic aliases
**Source files:** `frontend/src/index.css`, `frontend/tailwind.config.js`, `frontend/src/ds/**`, `frontend/src/components/ui/**`

## Scope

이 문서는 `frontend-remake` 이후 현재 프론트엔드의 시각 토큰 source of truth다.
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
   - 카드, 버튼, 필드, 표, 차트 primitive가 token을 실제 UI에 적용하는 layer
   - chart primitive도 `var(--ds-chart-*)`를 직접 사용한다

### shadcn/ui 연결 (T074 · T075)

| 용도 | CSS alias | 근거 |
| --- | --- | --- |
| 화면과 카드 | `--background`, `--foreground`, `--card`, `--card-foreground` | DS 배경과 기본 텍스트 |
| 상호작용 | `--primary`, `--primary-foreground`, `--ring`, `--input` | 주요 액션·포커스·입력 |
| 보조 컨트롤 | `--secondary`, `--secondary-foreground` | 두 테마 모두 중성 인셋 표면과 보조 텍스트 |
| 선택 강조 | `--accent`, `--ds-bg-selected` | 선택 상태에만 명시적으로 적용 |
| 팝오버와 시트 | `--popover`, `--popover-foreground`, `--border` | DS raised 표면과 경계 |
| 보조 라벨 | `--muted`, `--muted-foreground` | DS 인셋과 보조 텍스트 |
| 경고와 위험 | DS warn 계열 / `--destructive` | 검토·보류 안내 / 삭제·되돌리기 액션 |

- Tailwind의 shadcn 경계는 `border-ui-border`, 기존 DS 경계는 `border-border`를 사용한다. 양쪽 모두 동일한 테마 루트를 따른다.
- 다크의 보조·축 라벨은 `#8994a7`, 라이트의 강조·수입 전경은 `#0f766e`, 경고 전경은 `#9a5107`을 사용한다. 카드·선택·경고 배경 위에서 작은 상태 라벨도 읽을 수 있게 전경을 조정했다.
- 차트·구성 막대는 DS 관측/중립색을 참조한다. 종류·부호·결측은 라벨과 표에서도 드러낸다. `--ds-estimate-*`는 월말 전망 및 가정 표시에만 적용하고, 진행월 관측·스냅샷·기록된 약정에는 적용하지 않는다.
- 40px 밀도 표는 거래·약정의 기본 행이다. 모바일에서 추가 열이 필요하면 표 영역만 가로 스크롤되고, 작업대의 상단 탭은 좁은 화면에서 한 줄을 유지하고 탭 영역 안에서 가로 스크롤한다.

## Typography

### Font Families

- `--ds-font-sans`: `Pretendard Variable`, `Pretendard`, `-apple-system`, `Segoe UI`, `system-ui`, `sans-serif`
- `--ds-font-mono`: `JetBrains Mono`, `ui-monospace`, `SFMono-Regular`, `monospace`

### Type Scale

| Token | Size | Primary usage |
| --- | ---: | --- |
| `text-display` | 32px / 38px | page-level large metric or display value |
| `text-kpi` | 24px / 30px | KPI value |
| `text-title` | 18px / 26px | page title, prominent section title |
| `text-section` | 15px / 22px | card title |
| `text-body` | 14px / 22px | primary body |
| `text-label` | 13px / 18px | nav label, field label, dense row title |
| `text-caption` | 12px / 16px | meta, helper text, badges |
| `text-micro` | 11px / 14px | table header, tiny utility text |

Rules:

- Do not scale font size with viewport width.
- Do not use negative letter spacing.
- Avoid arbitrary `text-[Npx]` unless a DS primitive explicitly needs it.
- Dense operational surfaces should prefer `text-label`, `text-caption`, and `text-micro`.
- 클래스는 `lib/utils.ts`의 `cn`으로 합친다. `cn`은 tailwind-merge에 이 표의 글자 크기 이름을 알려 두었으므로 `text-micro`와 `text-text-secondary` 같은 크기·색 클래스를 함께 써도 서로 지워지지 않는다. 글자 크기를 새로 더하면 `cn` 설정에도 더한다 (T059).

## Surface Tokens

| CSS var | Tailwind alias | Usage |
| --- | --- | --- |
| `--ds-bg-base` | `bg-bg-base` | body canvas |
| `--ds-bg-surface` | `bg-bg-surface` | shell and page bands |
| `--ds-bg-raised` | `bg-bg-raised` | raised card/dialog surface |
| `--ds-bg-inset` | `bg-bg-inset` | filter panels, nested rows, chart wells |
| `--ds-bg-selected` | `bg-bg-selected` | selected table row, selected list item |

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

`estimate` is reserved for estimated or inferred financial values. Do not reuse it as a generic purple accent.

## Chart Tokens

Chart primitives use CSS variables from `index.css`.

- Grid and axis: `--ds-chart-grid`, `--ds-chart-axis`
- Core series: `--ds-chart-income`, `--ds-chart-expense`, `--ds-chart-net`
- Category palette: `--ds-chart-1` ... `--ds-chart-11` (색상과 명도를 함께 구분), `--ds-chart-other` (추이와 비중 보기의 ‘기타’ 공통)
- Allocation palette: `--ds-flow-*` (홈·조정 가능성 공통). 약정·보호는 블루 계열, 조정 가능은 앰버·오렌지, 미정은 회색, 잔여는 수입 틸을 사용한다.
- Component-local defaults:
  - `CashflowChart`: income/expense/net tokens
  - `StackedBars`: category palette tokens
  - `LineArea`: accent foreground/background
  - `HBarList`: caller color or accent foreground
  - `Treemap`: category palette tokens
  - `CalendarHeat`: expense/accent tones

## Usage Rules

- Component/page code should not hardcode raw hex values.
- Token value changes belong in `frontend/src/index.css`.
- Tailwind config should only expose aliases.
- Shared visual behavior belongs in `frontend/src/ds/**`, not feature pages.
- Use `format.ts` helpers for money, percent, dates, and em dash display.

## Documentation Cross Reference

- Current route composition: `docs/frontend/page-wireframes.md`
- Current component surface: `docs/frontend/components-and-design-token-inventory.md`
- Original remake design package: `docs/frontend-remake/**`
