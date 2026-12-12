# Frontend Components And Token Inventory

**Status:** Active
**Source files:** `frontend/src/components/ui/**`, `frontend/src/ds/**`, `frontend/src/features/**`, `frontend/src/shell/**`

## Scope

이 문서는 `frontend-remake` 이후 현재 프론트엔드 구현에 존재하는 UI surface를 정리한다.
`components/ui/**`는 Ledger DS 테마 위에 있는 현행 shadcn/ui 래퍼다. 구 `pages/**`, `navigation.ts`, `lib/chartTheme.ts`는 현행 구현의 출처가 아니다.

## Shell

### `AppShell`

- Source: `frontend/src/shell/AppShell.tsx`
- Responsibility:
  - left navigation + main content frame
  - 동일한 5개 워크스페이스를 데스크톱 사이드바·모바일 하단바에 표시
  - `LedgerStatusBar`와 앱 단일 `TransactionSheetProvider`, Sonner 호스팅
  - route outlet host
  - 뒤로 가기로 돌아온 기록 항목의 스크롤 위치 되살리기(창과 모바일 본문 모두, T059)
- Token usage:
  - `bg-bg-base`, `bg-bg-surface`, `bg-bg-inset`
  - `border-border`, `border-border-subtle`
  - `text-text-primary`, `text-text-secondary`, `text-text-muted`

### `PageHeader`

- Source: `frontend/src/shell/PageHeader.tsx`
- Responsibility:
  - page title, meta, right-side controls
  - feature page의 first visible section header
- Token usage:
  - `text-title`, `text-caption`
  - `text-text-primary`, `text-text-muted`

### `navigation`

- Source: `frontend/src/shell/navigation.ts`
- 메인 내비 (T075): 홈 `/` · 지출 분석 `/analysis` · 자산·부채 `/net-worth` · 약정 `/commitments` · 거래·데이터 `/data`.
- `DataWorkbenchLayout`은 경로를 기준으로 거래 원장, 데이터 정리 센터, 수동 업데이트·커버리지 매트릭스, 규칙·설정·데이터 사전의 탭을 선택한다. 기존 13개 주소에는 별도의 자식 라우트가 있다.

### shadcn/ui · 표 · 편집

| 구성 | 역할 |
| --- | --- |
| `components/ui/card`, `badge`, `select` | 공통 카드, 한 줄 상태바, 조회·편집 컨트롤 |
| `components/ui/popover`, `tabs` | 종류별 스냅샷·정리 항목의 근거, 자산·부채 세부 탭 |
| `components/ui/chart` | Recharts 기반 홈 관측 흐름·자산 스냅샷 추이. 표는 키보드로 탐색 가능 |
| `components/ui/table` + `@tanstack/react-table` | 거래 원장 행 선택·열 표시와 약정 고밀도 표 |
| `TransactionSheetHost` + shadcn `Sheet` | 출처 화면을 유지하는 공용 거래 편집과 초점 복귀 |
| `sonner` · `ConfirmDanger` | 저장/오류 알림, 업로드 롤백·초기화·삭제의 명시적 확인 |

### `LegacySpendingRedirect`

- Source: `frontend/src/shell/LegacySpendingRedirect.tsx`
- 예전 `/spending?lens=…` 주소를 탭에 따라 `/` 또는 `/analysis`로 보낸다. 라우트 등록은 `router.tsx`에 있다.

## DS Primitives

### Layout And States

| Component | Responsibility | Main tokens |
| --- | --- | --- |
| `Card` | section/card shell with title, meta, action slot | `bg-bg-surface`, `border-border`, `text-section` |
| `Skeleton` variants | loading placeholders | `bg-bg-inset`, `border-border-subtle` |
| `States` | empty/error states | `text-text-muted`, `border-border` |
| `DetailPanel` | side/detail editing panel shell. 열리면 첫 입력에 초점, Tab은 패널 안에서만, Esc로 닫으면 연 요소로 초점을 돌려준다(T059) | `bg-bg-surface`, `border-border` |
| `BulkBar` | selected-row bulk action bar | `bg-bg-inset`, `border-border-strong` |
| `ConfirmDanger` | destructive confirmation pattern | `bg-expense-bg`, `border-expense-border` |

### Controls

| Component | Responsibility | Main tokens |
| --- | --- | --- |
| `Button` | primary/secondary/ghost/destructive commands | semantic foreground/background tokens |
| `Field` | label, input, select, helper text composition | `bg-bg-inset`, `border-border`, `text-caption` |
| `RangeControl` | month/range controls | `bg-bg-inset`, `border-border` |
| `SegmentedControl` | mutually exclusive mode switching | `bg-bg-inset`, `bg-bg-selected` |
| `Pagination` | previous/next/page state | `text-caption`, `border-border` |

### Data Display

| Component | Responsibility | Main tokens |
| --- | --- | --- |
| `Badge` | status/risk/type tags (글자 크기 `text-micro` 고정) | semantic tone tokens |
| `CoverageGauge` | ratio/coverage bar | `bg-bg-inset`, `bg-accent` |
| `Provenance` | source/assumption popover | `text-text-muted`, `border-border` |
| `SegmentedBar` | proportional breakdown bar | caller semantic color tokens |
| `Sparkline` | compact inline trend | `--ds-chart-*` |
| `Stat` | KPI label/value/sub/badge | `text-kpi`, `text-display`, semantic sub tones |
| `toast` / `toastStore` | transient feedback | semantic tone tokens |

## Chart Primitives

| Component | Current usage | Token source |
| --- | --- | --- |
| `TrendCard` + shadcn Charts | 홈의 12개 마감월 잔여 또는 수입·총지급, 빠진 달은 null | DS 수입·지출·강조 토큰 |
| `StackedBars` | currently unused by a page (former spending trend) | `--ds-chart-1..11`, `--ds-chart-other` |
| `HBarList` | net-worth asset and investment lists | caller color or `--ds-accent-fg` |
| `LineArea` | net-worth history | `--ds-accent-fg`, `--ds-accent-bg`, `--ds-chart-grid` |
| `MoMList` | currently unused by a page (former category MoM) | income/expense semantic tones |
| `Treemap` | currently unused by a page (former merchant treemap) | `--ds-chart-1..11`, `--ds-chart-other` |
| `CalendarHeat` | currently unused by a page (former spending calendar) | expense/accent semantic tones |

## Feature Pages

| Page | Source | Route |
| --- | --- | --- |
| 홈 (월 결산) | `features/monthclose/MonthClosePage.tsx` (+ `FlowTable`, `ForecastCard`, `TrendCard`) | `/` |
| Spending analysis (지출 분석) | `features/spending-analysis/SpendingAnalysisPage.tsx` (+ `CategoryBreakdownCard`, `ContributionsCard`, `NewPurchaseCard`, `ReviewItemsCard`) | `/analysis` |
| Net worth (자산·부채) | `features/networth/NetWorthPage.tsx` (+ `SnapshotDatesCard`, `ReconciliationSection`, `EmergencyFundCard`) | `/net-worth` |
| Commitments (약정) | `features/commitments/CommitmentsPage.tsx` | `/commitments` |
| Classification (작업대 · 분류) | `features/workbench/ClassificationPage.tsx` (+ `ClassificationQueue`, `LoanCandidateCard`) | `/data/inbox` |
| Transactions | `features/data/TransactionsPage.tsx` | `/data/transactions` |
| Nature settings (기본값·정기 지급) | `features/workbench/NatureSettingsPage.tsx` (+ `CategoryDefaultsEditor`, `RecurringCommitmentsEditor`) | `/data/nature` |
| Transfer purpose (작업대 · 이체 목적, T061) | `features/workbench/TransferPurposePage.tsx` | `/data/transfers` |
| Data status (자료 현황) | `features/workbench/DataStatusPage.tsx` | `/data/status` |
| Loans | `features/data/LoansPage.tsx` | `/data/loans` |
| Installments | `features/data/InstallmentsPage.tsx` | `/data/installments` |
| Asset metadata | `features/data/AssetMetaPage.tsx` | `/data/assets` |
| Rules | `features/data/RulesPage.tsx` | `/data/rules` |
| Settings | `features/data/SettingsPage.tsx` | `/data/settings` |
| Import | `features/data/ImportPage.tsx` | `/data/import` |
| Reference | `features/data/ReferencePage.tsx` | `/data/reference` |

### Shared analysis pieces (T058)

| Piece | Source | Responsibility | Main tokens |
| --- | --- | --- | --- |
| `LedgerStatusBar` · `HygieneItems` | `shell/LedgerStatusBar.tsx`, `features/data/HygieneItems.tsx` | 상단 자료 기준과 정리 유형, 5종 개별 스냅샷일과 7항목 팝오버. 홈 체크리스트는 같은 항목을 재사용 | shadcn Card·Badge·Popover, Ledger DS 배경 |
| `AmountDrilldown` | `features/analysis/AmountDrilldown.tsx` | 금액 아래에 그 자리에서 열리는 근거 패널: 산식, 포함·제외, 기준 비교, 카테고리 × 거래처 구성, 금액과 같은 흐름표 줄로 거른 거래 목록(합계 대조)과 그 자리 고치기. T061: 스냅샷 구간(`kind='interval'`)은 달 대신 날짜 범위로 거래를 연다 | `bg-bg-raised`, `border-accent-border`, `shadow-raised` |
| `flowMeasures` | `features/analysis/flowMeasures.ts` | 월 흐름표 금액별 이름·산식·포함/제외 문장과 내역을 여는 조회 조건(`lineFiltersFor`: 금액 조건 → 거래 목록 줄 필터). 값은 응답에서 그대로 읽는다 | — |
| `FlowTable` | `features/monthclose/FlowTable.tsx` | 월 흐름표 줄(연산 기호 −, = 를 글자로 표시해 색에만 의존하지 않음), 전체/간단(진행월) 두 모양 | `text-label`, `bg-bg-selected` |
| `ForecastCard` | `features/monthclose/ForecastCard.tsx` | 진행월 월말 순현금흐름 전망 전용 카드. 추정 색은 이 카드의 가정·전망 값에만 | `border-t-estimate`, `bg-estimate-bg`, `text-estimate` |

### 재무상태 pieces (T061)

| Piece | Source | Responsibility | Main tokens |
| --- | --- | --- | --- |
| `ReconciliationSection` | `features/networth/ReconciliationSection.tsx` | 순자산 대조 카드(구간 선택, 상태 배지 ✓/!와 이유, 구간 규칙, 대조식 줄 — 앞 기호 =, + 를 글자로, 보류 값은 "계산 보류" 배지와 보류 이유, 잔여의 행방, 이체 미정 비중과 이체 목적 링크, 종류별 짝 표)와 스냅샷 구간 목록 | `bg-bg-inset`, `bg-bg-selected`, `warn`/`accent` badge |
| `EmergencyFundCard` | `features/networth/EmergencyFundCard.tsx` | 비상금 개월 수 = 현금성 자산 ÷ 월 보호 지급, 기준 기간·미정 비중·근거와 한계, "조언이 아님" 문장 | `text-kpi`, `bg-bg-inset` |
| `SnapshotDatesCard` | `features/networth/SnapshotDatesCard.tsx` | 종류별 스냅샷 날짜(합치지 않음)와 대조에 쓰는지 | `bg-bg-inset` |
| `intervalMeasures` | `features/networth/intervalMeasures.ts` | 구간 금액(잔여·수입·총지급·이체 세 줄)의 이름·산식·포함/제외 문장과 거래를 여는 조회. 값은 대조 응답에서 그대로 | — |
| `netWorthText`, `pairs` | `features/networth/netWorthText.ts`, `features/networth/pairs.ts` | 상태·종류·짝 상태의 화면 말, 구조화된 응답에서 만든 이유 문장, 대조 구간과 이체 목적 화면 사이의 주소 규칙 | — |

추정 색(`estimate`)은 재무상태와 이체 목적 화면에 쓰지 않는다(추정 값이 없다).

### Shared classification pieces (T059)

| Piece | Source | Responsibility | Main tokens |
| --- | --- | --- | --- |
| `TransactionEditor` | `features/transactions/TransactionEditor.tsx` | 거래 고치기 패널(`DetailPanel`): 거래처·카테고리·메모, 지출의 조정 가능성(거래 단위 값/따로 정하지 않음, 근거 표시), 이체 목적. 분석 화면에서도 화면을 떠나지 않고 열린다 | `DetailPanel`, `Field` |
| `TransactionRows`, `TransactionIdRows` | `features/transactions/TransactionRows.tsx` | 거래 목록(날짜·거래처·금액·"고치기")과 거래 번호 목록 불러오기 | `bg-bg-inset`, `border-border` |
| `labels` | `features/classification/labels.ts` | 조정 가능성·근거·약정 종류·주기·금액 종류·이체 목적의 화면 말 (영어 키를 화면에 내지 않음) | — |
| `uploadLabels` | `features/workbench/uploadLabels.ts` | 업로드 상태값의 쉬운 말과 배지 색 | semantic tone tokens |

### Settings Page Composition

- `SettingsPage` preserves the financial targets editor for emergency fund months, savings rate, and debt strategy.
- `AnalyticsSettingsEditor` renders the sectioned analytics settings editor inside `/data/settings`.
- Editable analytics sections: `purchase_gate`, `discretionary_velocity`, `recurring_dry_run`, `asset_liability_health`.
- Read-only analytics sections: `spending_anomalies`, `bulk_operations`.
- Each analytics field presents default, saved, and effective values in helper text before saving only changed user settings.
- Current primitive usage stays within existing DS components: `Card`, `Field`, `TextInput`, `Select`, `Toggle`, `Button`, `ListSkeleton`, `ErrorState`, and `toast`.

## API And State Hooks

Current frontend server state is TanStack Query based.

- Analytics: `src/api/analytics.ts`, `src/hooks/useAnalytics.ts`
- Assets: `src/api/assets.ts`, `src/hooks/useAssets.ts`
- Transactions and operations: `src/api/transactions.ts`, `src/hooks/useTransactions.ts`
- Upload: `src/api/upload.ts`, `src/hooks/useUpload.ts`
- Profile: `src/api/profile.ts`, `src/hooks/useProfile.ts`
- Settings: `src/api/settings.ts`, `src/hooks/useSettings.ts`
- Schema/canonical reference: `src/api/schema.ts`, `src/api/canonicalViews.ts`, corresponding hooks
- Metric contract (T058): `src/api/metrics.ts`, `src/hooks/useMetrics.ts`, `src/types/metrics.ts` — `/metrics/data-status`, `/metrics/monthly-flow`, `/metrics/spend-cube`, `/metrics/comparison/*`, `/read/review-items`, `/canonical-views/month-projection/accuracy`, `/transfer-purposes/transactions`; T059: `/read/commitments`, `/read/data-status` (`src/types/readSurface.ts`)
- Nature axes and transfer purpose (T059): `src/api/nature.ts`, `src/hooks/useNature.ts`, `src/types/nature.ts` — `/nature/category-defaults`, `/nature/recurring-commitments`, `/nature/transactions/{id}(/adjustability)`, `/transfer-purposes/transactions/{id}`. 쓰기가 성공하면 `nature`·`metrics`·`read`·`transactions`·`canonical-views`·`analytics`·`transfer-purposes` 질의를 다시 읽는다. 거래 단위 조정 가능성을 한꺼번에 쓰는 API가 없어 `useBulkTransactionAdjustability`가 거래마다 6개씩 동시에 쓴다.
- Net worth (T061): `src/api/netWorth.ts`, `src/hooks/useNetWorth.ts`, `src/types/netWorth.ts` — `/metrics/net-worth/intervals`, `/metrics/net-worth/reconciliation`, `/metrics/net-worth/emergency-fund`. 질의 키가 `metrics`로 시작해 분류(이체 목적·조정 가능성)를 바꾸면 같이 다시 읽힌다.
- Transfer purpose rules (T061): `natureApi.transferRules|createTransferRule|updateTransferRule|deleteTransferRule`, `useTransferPurposeRules`, `useCreate|Update|DeleteTransferPurposeRule` — `/transfer-purposes/rules(/{id})`. 목록은 `useTransferPurposeList`(`/transfer-purposes/transactions`, 기간 선택적, `purpose_source`·`transaction_purpose`·`rule_id` 포함).
- Transactions list (T059): `TransactionListParams`에 `flow_row`, `payment_form`, `adjustability` (백엔드 줄 필터)
- `lib/utils.ts`의 `cn`은 tailwind-merge에 디자인 글자 크기(`display`…`micro`)를 알려 `text-micro`와 `text-text-*` 색이 서로 지워지지 않게 한다(T059)

## Replacement Rules

- New frontend work should use `ds`, `features`, and `shell`.
- Do not add new files under legacy `components` or `pages`.
- Legacy URLs should be implemented as redirects in `frontend/src/router.tsx`.
- UI token changes should update `docs/frontend-design-tokens.md`.
- New shared primitives should update this inventory.

### T062 additions

- `features/analysis/SpendingReferenceCard`: 월 결산·지출 분석 공용. `/read/spending-reference`의 총지급·12개월 월 환산 참고·한도 대비를 그대로 표시한다. 한도와 환산을 실적에 합산하지 않는다. 창/적용월/조회 불가 이유와 계산 근거를 함께 표시한다. 유효 대분류 › 소분류(없으면 소분류 없음), 출처(관측 패턴/사람이 등록한 연간 약정), 양수 순지출 관측월·개월 수, 12개월 순액과 월 환산을 보인다. 등록 약정 줄을 패턴 금액에서 빼는 규칙과 지출 합계에 포함하지 않는 참고값이라는 문장을 제공한다. 항목이 없으면 빈 상태 문장을 보인다.
- `features/settings/SpendingLimitsEditor`: `/data/settings#spending-limits`, 직접 입력/새 버전/해제/변경 이력. 추천값이나 미리 고른 분류·한도 없음. 기존 Ledger DS 컴포넌트와 토큰만 사용한다.

## T060 기존 화면 읽기 보완 (2026-11-17)

`features/analysis/ComparisonBasis.tsx`의 `BaselineControl`과 `BasisNote`는 기존 `Select`로 두 기준 선택·서버 기준 기간·불가 사유를 표시한다. `MonthCoverageLabel`은 서버 월별 범위를 읽어 부분 자료·월중 시작·거래 없음(추정)을 문자로 표시한다. 월 결산, 데이터 사전, 자료 현황이 재사용한다. `ForecastCard`와 데이터 사전은 전망 기준일·포함 범위·누락 이유를 표시하며 부분 합계를 전체 전망으로 부르지 않는다. 순자산 대조는 서버 잠정 여부·이유·설명되지 않는 비중·상태 안내를 표시한다. 할부 작업대는 `ObservationsTab`으로 기록된 약정과 선택월 관측을 읽는다. 새 토큰·CSS·차트 라이브러리는 없다.

### T056 이행 약정 확인

T056 확인 보완: `CommitmentsPage`와 `RecurringCommitmentsEditor`는 기존 Badge·Toggle·SegmentedControl·Button으로 확인 필요 상태·수·필터를 표시한다. 편집 저장과 현재 주기·금액 그대로 확인을 기존 PATCH로 보낸다. 확인 대기는 끝난 약정도 포함한다. 새 토큰·컴포넌트 체계·페이지는 추가하지 않는다.


T080·T081의 `CurrentInvestments`와 `TossCurrentHoldings`는 `InvestmentSourceNotes`로 실제 적용 소스와 시점·대체 사유를 표시한다. `CashDecision`은 자산 메타와 자산·부채의 유동성 편집기에 같은 현금성 반영 근거를 표시한다.

T066 정기 지급 정리: `RecurringCommitmentsEditor`는 관측 건수·기간, 이행 출처·미확인·관측 ≤1 필터와 수, 선택 체크박스와 일치 방식(exact/prefix/contains)을 표시한다. `RecurringCleanupControls`는 합치기 제안 카드, 대상·일치 방식·접두어 미리 채움, 같은 카테고리 선택 합치기와 원자적 일괄 삭제를 기존 Ledger DS `Button`·`Field`·`Select`·`TextInput`·`ConfirmDanger`로 구성한다. 확인 문구 전에는 실행하지 않는다. `ConfirmDanger.confirmDisabled`는 입력 오류와 처리 중 상태를 구분하며 작은 화면의 대화상자는 세로 스크롤을 허용한다. 새 토큰은 없다.


### 일회성 지출 구성요소 (T067)

- `OneOffBulkPanel`은 기존 `BulkBar`의 공용 선택을 사용한다.
  `DetailPanel`, `Field`, `Button`으로 기존 묶음 추가와 생성·추가를 제공한다.
- `OneOffEventsPage`는 `Card`와 텍스트 `Badge`로 직접 소속과 게시월별
  귀속 금액을 표시한다. `useOneOffEventActions`는 묶음, 거래, 월 흐름,
  비교, 전망, 사후 검토 및 한도 조회를 갱신한다.
- `CashflowChart`의 경상 지급 모드는 지출 막대만 그린다. 음수 지출은
  영점 아래에 두고 금액 텍스트에는 부호를 보존한다.
