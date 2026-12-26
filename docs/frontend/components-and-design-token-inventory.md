# Frontend Components And Token Inventory

**Status:** Active
**Source files:** `frontend/src/components/ui/**`, `frontend/src/ds/**`, `frontend/src/features/**`, `frontend/src/shell/**`

## Scope

지금 구현에 있는 부품과 그 자리를 적는다. 화면마다 무엇이 어디에 놓이는지는 [화면 구성](page-wireframes.md), 색·글자·간격 값은 [디자인 토큰](../frontend-design-tokens.md)이 정한다. 새 공용 부품을 만들면 이 문서에 더한다.

부품은 세 층이다.

1. `components/ui/**` — Radix 위의 shadcn/ui 래퍼. 버튼, 입력, 대화상자, 표, 그래프의 바탕.
2. `ds/**` — 장부 화면의 뼈대와 이 앱만의 부품(요약 숫자 줄, 달 칸, 붙은 버튼 고르기 등).
3. `features/**` — 화면과 그 화면에만 있는 부품.

## Shell

| 부품 | 출처 | 역할 |
| --- | --- | --- |
| `AuthGate` | `features/auth/AuthGate.tsx` | 로그인을 확인한 뒤에만 앱을 그린다. 로그인 화면, 비밀번호 미설정·서버 끊김 안내, 로그인이 풀리면 받아 둔 자료 지우기 |
| `AppShell` | `shell/AppShell.tsx` | 사이드바(1161px부터 이름, 711px부터 아이콘)와 좁은 화면의 위쪽 메뉴, 밝은·어두운 화면 전환, 사이드바 접기, 앱에 하나뿐인 `TransactionSheetProvider`·Sonner, 뒤로 갈 때 스크롤 되살리기 |
| `navigation` | `shell/navigation.ts` | 메뉴 여덟 개(`MAIN_NAV`)와 정리·자료·설정의 하위 화면(`SECTIONS`) |
| `PageHeader` | `shell/PageHeader.tsx` | 제목, 도움말, 자료 기준일, 오른쪽 조작. 정리·자료·설정 안에서는 작은 제목으로 바뀐다 |
| `SectionLayout` | `shell/SectionLayout.tsx` | 하위 화면 메뉴와 본문. 정리에서는 `/read/hygiene-summary`의 건수를 함께 보이되, 화면 목록과 세는 것이 다른 대출 연결은 뺀다 |
| `HeaderStatus` | `shell/HeaderStatus.tsx` | 자료 기준일 단추와 팝오버(종류별 날짜, 가져오기), 읽기 전용 표시 |
| `legacyRoutes` | `shell/legacyRoutes.ts` | 예전 주소 표. `LegacyDataRedirect`와 `LegacySpendingRedirect`가 조건을 지키며 넘긴다 |

## 공용 부품

### 뼈대 — `ds/layout.tsx`

| 부품 | 쓰는 곳 |
| --- | --- |
| `PageBody` | 화면 전체 묶음. 구역 사이 간격을 정한다 |
| `Figures` | 화면 맨 위 요약 숫자 한 줄. 좁으면 이름·값 목록이 된다. `estimate` 톤은 추정 값에만 |
| `FiguresSkeleton` | 요약 숫자를 기다리는 자리. 이름은 먼저 보이고 값과 보조 글의 높이를 잡는다. 줄 하나만 기다릴 때는 `ds/waitingFigure.tsx`의 `WAITING_FIGURE` |
| `Section` | 제목, 설명, 도움말, 오른쪽 조작을 가진 구역 |
| `Panel` | 테두리 있는 판 |
| `ItemTitle` · `IconCircle` | 동그란 아이콘과 이름·보조 글. 아이콘은 장식이다 |
| `Chips` | 건수가 있는 칩 가운데 하나 고르기 |
| `Notice` | 주의·안내 한 줄 |
| `CellStrip` · `Legend` | 달마다 한 칸인 줄과 칸 색 설명. 줄 전체에 읽기 도구용 요약 문장이 있다 |
| `ShareBar` · `SwatchLegend` | 전체를 100%로 본 가로 막대와 색 설명. 금액은 옆의 글로도 보인다 |
| `CellTips` | 작은 칸 여러 개가 함께 쓰는 말풍선 하나 |
| `PAIRED_SECTIONS` | 나란히 놓은 두 구역의 제목 줄 높이를 맞춰 판의 윗선을 맞추는 클래스 |
| `Meta` · `Gap` | 짧은 정보 여러 개를 구분 기호 없이 간격으로 나눈다. 빈 값은 건너뛴다 |

### 조작과 상태

| 부품 | 출처 | 역할 |
| --- | --- | --- |
| `Button` | `components/ui/button.tsx` | 주요·보조·조용한·위험 버튼 |
| `Pick` | `ds/Pick.tsx` | 붙어 있는 버튼 가운데 하나. 정한 값이 없으면 아무것도 눌려 있지 않다 |
| `SegmentedControl` | `ds/SegmentedControl.tsx` | 보기 전환 |
| `Field` · `TextInput` · `Select` · `Toggle` | `ds/Field.tsx` | 이름·도움말이 붙은 입력 |
| `select` · `input` · `checkbox` · `switch` · `tabs` · `popover` · `tooltip` · `info-tooltip` · `sheet` · `alert-dialog` | `components/ui/` | Radix 기반 조작 |
| `Pagination` | `ds/Pagination.tsx` | 쪽 넘기기 |
| `BulkBar` · `DetailPanel` | `ds/` | 고른 거래 묶음 작업, 옆에서 여는 편집 틀 |
| `ConfirmDanger` | `ds/ConfirmDanger.tsx` | 확인 문구를 입력해야 하는 되돌릴 수 없는 작업. Radix `AlertDialog` 위에 있어 Esc로 닫히고 초점이 창 안에 머문다. 처리 중에는 닫히지 않는다 |
| `Badge` | `ds/Badge.tsx`, `components/ui/badge.tsx` | 상태 글자. 바탕색은 살펴봐야 할 예외에만 쓰고, 기본값은 바탕 없는 글이다 |
| `rowClick` | `ds/rowClick.ts` | 줄 전체를 누르면 그 줄의 이름 단추와 같은 일을 한다. 줄 안의 다른 조작과 글자 선택은 막지 않는다 |
| `useViewParam` | `hooks/useViewParam.ts` | 보기 전환을 주소에 둔다. 기본값은 적지 않는다 |
| `Provenance` | `ds/Provenance.tsx` | 값의 출처 팝오버 |
| `EmptyState` · `ErrorState` · `Skeleton` 계열 | `ds/States.tsx`, `ds/Skeleton.tsx` | 빈 상태, 오류, 불러오는 중. `RowsSkeleton`은 줄 수와 높이를 받아 목록이 들어올 자리를 그대로 잡는다 |
| `sonner` | `components/ui/sonner.tsx` | 저장·오류 알림 |
| `SettingRow` · `SettingField` · `SettingCheck` · `SettingFoot` | `features/settings/SettingRow.tsx` | 설정 한 줄(이름과 설명 왼쪽, 입력 오른쪽), 저장 줄 |

### 표와 그래프

| 부품 | 출처 | 역할 |
| --- | --- | --- |
| `chart` | `components/ui/chart.tsx` | Recharts 래퍼. 새 그래프는 이것을 쓴다 |
| `table` + `@tanstack/react-table` | `components/ui/table.tsx` | 원장 등 행이 많은 표 |
| `MonthBars` | `ds/charts/MonthBars.tsx` | 달마다 막대 하나. 강조하는 달은 하나이고 기록 없는 달은 빈 칸이다 |
| `cells` | `ds/cells.ts` | 달 칸의 다섯 상태 |
| `categoryIcon` | `ds/categoryIcon.ts` | 카테고리 이름에서 장식 아이콘을 고른다. 분류에는 쓰지 않는다 |
| `format` · `ticks` | `ds/` | 금액·비율·날짜 표기, 축 눈금 |

그래프에는 읽기 도구용 요약 문장 하나와, 꼭 필요한 값의 글 또는 표를 함께 둔다.

### 지금 쓰는 화면이 없는 부품

이번 개편 전부터 쓰이지 않던 것이다. 새 화면에서 필요하면 먼저 위 표의 부품을 본다: `components/ui/{command,dialog,dropdown-menu,separator}`, `ds/{CoverageGauge,RangeControl,SegmentedBar,toast,toastStore}`, `ds/charts/{CalendarHeat,CashflowChart,LineArea,MoMList,StackedBars,Treemap}`.

## 화면

| 화면 | 주소 | 출처 |
| --- | --- | --- |
| 홈 | `/` | `features/monthclose/MonthClosePage.tsx` + `HomeOverview`, `MoneyFlow`, `FlowTable`, `TrendCard`, `MonthToDate`, `ForecastBreakdown` |
| 지출 분석 | `/analysis` | `features/spending-analysis/SpendingAnalysisPage.tsx` + `CategoryView`, `CategoryCharts`, `WaterfallCard`, `CategoryShare`, `CategoryRows`, `CategoryDetail`, `ReviewItemsCard`, `MonthlyFlowView`, `LeversView`, `NewPurchaseCard` |
| 자산·부채 | `/net-worth` | `features/networth/NetWorthPage.tsx` + `NetWorthHistory`, `ChangeWaterfall`, `ReconciliationSection`, `AssetMix`, `EmergencyFundCard`, `BalanceOverview`, `Holdings`, `CurrentInvestments`, `SnapshotDates` |
| 약정 | `/commitments` | `features/commitments/CommitmentsPage.tsx` + `CommitmentSections`, `CommitmentDetails`, `commitmentText` |
| 거래 원장 | `/ledger` | `features/data/TransactionsPage.tsx` + `LedgerTypeCategories`, `TransactionLedgerFilters`, `TransactionLedgerTable`, `TransactionLedgerBulkBar` |
| 지출 분류 | `/cleanup/inbox` | `features/workbench/ClassificationPage.tsx` + `ClassificationQueue` |
| 카테고리 기본값 · 정기 지급 묶음 | `/cleanup/defaults`, `/cleanup/recurring` | `features/workbench/NatureSettingsPages.tsx` + `CategoryDefaultsEditor`, `RecurringCommitmentsEditor`, `RecurringCommitmentMembers`, `RecurringCleanupControls`, `RecurringRenamedCandidates` |
| 이체 목적 | `/cleanup/transfers` | `features/workbench/TransferPurposePage.tsx` + `TransferChart` |
| 일회성 지출 | `/cleanup/one-off` | `features/one-off/OneOffEventsPage.tsx` (원장의 묶음 작업은 `OneOffBulkPanel`) |
| 대출 연결 | `/cleanup/loans` | `features/data/LoansPage.tsx` + `LoanAccountsSection`, `LoanTermsSection`, `LoanRulesSection`, `LoanLinksSection`, `workbench/LoanCandidateRow`, `LinkRow`, `LoanRulePrompt` |
| 할부 연결 | `/cleanup/installments` | `features/data/InstallmentsPage.tsx` + `InstallmentPlansSection`, `InstallmentReviewSection`, `InstallmentLinksTab`, `InstallmentCompletedTab`, `InstallmentCompletionButton` |
| 자산 정보 | `/cleanup/assets` | `features/data/AssetMetaPage.tsx` + `AssetGroupRow`, `assets/CashDecision` |
| 자료 현황 | `/records/status` | `features/workbench/DataStatusPage.tsx` + `CoverageGrid` |
| 가져오기 | `/records/import` | `features/data/ImportPage.tsx` + `ImportPreviewPanel`, `ImportDangerZone`, `TossIntegrationPanel` |
| 데이터 사전 | `/records/reference` | `features/data/ReferencePage.tsx` + `ReferenceProjection` |
| 한도와 목표 · 들어올 돈 · 분석 기준 · 투자 출처 | `/settings/{limits,income,basis,investments}` | `features/data/SettingsPage.tsx` + `settings/SpendingLimitsEditor`, `LimitMonths`, `FinancialTargetsForm`, `IncomeExpectationsEditor`, `data/AnalyticsSettingsEditor`, `SourcePolicyEditor`, `TossCurrentHoldings` |
| 규칙 | `/settings/rules` | `features/data/RulesPage.tsx` |

### 여러 화면이 함께 쓰는 것

| 부품 | 출처 | 역할 |
| --- | --- | --- |
| `MonthStepper` | `features/analysis/MonthStepper.tsx` | 앞뒤로 한 달씩, 또는 목록에서 바로 고르는 달 선택. 홈, 지출 분석, 약정이 함께 쓴다 |
| `AmountDrilldown` · `flowMeasures` | `features/analysis/` | 금액 근거 패널과, 월 흐름 금액별 이름·산식·포함/제외 문장·거래 조회 조건 |
| `intervalMeasures` · `netWorthText` · `monthText` · `pairs` | `features/networth/` | 대조 구간 금액의 같은 내용, 상태 말, 달 이름과 월말에서 먼 스냅샷 안내, 이체 목적 화면과 오가는 주소 |
| `MonthStepper` · `ComparisonBasis` · `MonthCoverageLabel` | `features/analysis/` | 달 옮기기, 비교 기준과 불가 사유, 부분 자료 표시 |
| `SpendingReferenceCard` | `features/analysis/` | 드물게 나가는 지출과 한도 대비. 지출 합계에 더하지 않는 참고값 |
| `TransactionSheetHost` · `TransactionEditor` · `TransactionRows` | `features/transactions/` | 어느 화면에서든 여는 거래 편집창과 거래 목록 |
| `TransactionTypeField` | `features/transactions/` | 거래 편집창의 유형 선택, 원본 유형과 되돌리기, 저장 전 부호 안내와 풀리거나 새로 적용되는 연결 |
| `labels` · `membership` | `features/classification/` | 조정 가능성·근거·약정 종류·주기·이체 목적의 화면 말 |
| `HygieneList` | `features/data/` | 홈의 정리할 것. 단위가 달라 건수를 더하지 않는다 |
| `CashDecision` · `InvestmentSourceNotes` · `SourceSelectionDetails` | `features/assets/` | 현금성 판정 근거, 투자 값의 출처·시점·대체 사유 |

## API 와 상태

서버 상태는 `src/api/*` 클라이언트와 `src/hooks/*`의 TanStack Query 훅으로만 읽는다. 질의 키는 `metrics`·`read`·`nature`·`transactions`·`transfer-purposes` 등으로 시작하고, 분류를 바꾸면 관련 키를 함께 다시 읽는다.

| 영역 | 클라이언트 · 훅 | 주요 주소 |
| --- | --- | --- |
| 지표와 읽기 표면 | `api/metrics.ts` · `hooks/useMetrics.ts` | `/metrics/*`, `/read/commitments?include_history=true`, `/read/daily-flow`, `/read/review-items`, `/read/data-status`, `/read/hygiene-summary`, `/read/spending-reference` |
| 거래 | `api/transactions.ts` · `hooks/useTransactions.ts` | `/transactions` (`include_summary=true`이면 조건 전체의 합계·일별 소계·유형과 카테고리별 건수) |
| 분류와 이체 목적 | `api/nature.ts` · `hooks/useNature.ts` | `/nature/*`, `/transfer-purposes/*` |
| 자산·부채 | `api/netWorth.ts`, `api/assets.ts` | `/metrics/net-worth/*`, `/assets/*` |
| 일회성 · 한도 · 설정 · 출처 | `api/oneOffEvents.ts`, `spendingLimits.ts`, `settings.ts`, `sourcePolicy.ts`, `tossIntegration.ts` | 각 이름의 주소 |
| 가져오기 · 사전 | `api/upload.ts`, `api/schema.ts` | `/upload/*`, `/schema` |

화면에서 합계를 다시 계산하지 않는다. 원장 합계, 날짜별 누적, 약정 구역 합계와 회차 상태는 모두 응답 값이다.

`lib/utils.ts`의 `cn`은 tailwind-merge에 디자인 글자 크기 이름을 알려 크기와 색 클래스가 서로 지워지지 않게 한다. 글자 크기를 더하면 여기에도 더한다.
