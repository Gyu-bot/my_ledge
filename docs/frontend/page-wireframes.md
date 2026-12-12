# Frontend Page Wireframes

**Status:** Active
**Scope:** Current frontend routes (T074 · T075)

## Route Map

### Canonical Routes

- `/` — 홈 · 월 결산
- `/analysis` — 지출 분석
- `/net-worth` — 자산·부채. 대조 구간은 `?start=YYYY-MM-DD&end=YYYY-MM-DD`(자산 스냅샷 날짜 두 개)
- `/commitments` — 약정
- `/data` — 거래·데이터. 정리 센터의 분류 화면으로 이동하며, 모든 자식 경로는 직접 접근 가능하다.

| 거래·데이터 탭 | 자식 주소 |
| --- | --- |
| 거래 원장 | `/data/transactions` |
| 데이터 정리 센터 | `/data/inbox`, `/data/nature`, `/data/transfers`, `/data/one-off`, `/data/loans`, `/data/installments`, `/data/assets` |
| 수동 업데이트·커버리지 매트릭스 | `/data/import`, `/data/status` |
| 규칙·설정·데이터 사전 | `/data/rules`, `/data/settings`, `/data/reference` |

### Legacy Redirects

- `/spending` (예전 지출 6탭) -> 탭(`lens`)에 따라: `trend`·`fixed`·`income` -> `/`, `composition`·`merchants`·`calendar`·탭 없음 -> `/analysis` (`category`가 있으면 `/analysis?category=…`로 넘긴다). 구현: `shell/LegacySpendingRedirect.tsx`
- `/signals` -> `/analysis`
- `/analysis/spending` -> `/analysis`
- `/analysis/assets` -> `/net-worth`
- `/analysis/insights` -> `/analysis`
- `/operations/workbench` -> `/data/transactions`
- `/operations/loan-mapping` -> `/data/loans`
- `/operations/installments` -> `/data/installments`
- `/operations/asset-settings` -> `/data/assets`
- `/operations/auto-classification` -> `/data/rules`
- `/operations/canonical-views` -> `/data/reference`
- `/operations/recurring-classification` -> `/data/nature?tab=recurring` (T059: 거래마다 반복 여부를 묻지 않고 정기 지급 묶음으로 등록)
- `/data/transactions?view=groups` (예전 반복 결제 그룹 보기) -> `/data/nature?tab=recurring`
- `/assets` -> `/net-worth`
- `/income` -> `/`
- `/transfers` -> `/`
- `/data` -> `/data/inbox`
- `*` -> `/`

## Global Shell

```text
+---------------------------------------------------------------+
| left nav: 워크스페이스 5개 | 상단 상태바 + 페이지 헤더       |
+---------------------------------------------------------------+
|                              | route content                   |
|                              | cards, filters, tables, charts  |
+---------------------------------------------------------------+
```

Shell rules:

- `AppShell`은 데스크톱 사이드바와 모바일 하단바에 같은 5개 메뉴를 표시한다. 거래·데이터 자식 주소에서는 4개 그룹 탭과 해당 그룹의 작업 링크를 표시하며, 딥링크의 필터는 그대로 쓴다.
- 뒤로 가기로 돌아오면 그 기록 항목에서 보던 스크롤 위치(데스크톱은 창, 모바일은 본문)를 되살린다. 다른 화면은 위에서 시작하고 같은 화면의 주소 교체(replace)는 스크롤을 유지한다.
- `PageHeader`는 제목, 메타, 선택 컨트롤을 제공한다. 저장 또는 쓰기가 필요한 경로에서는 읽기 전용 상태와 잠금이 유지된다.

## 공통: 상단 자료 현황과 금액 근거 패널

`LedgerStatusBar`는 전 페이지에서 거래 기준일·최신 스냅샷 기준일·날짜 상이 상태·전체 금액 기준 미정 비중을 먼저 보여준다. 스냅샷 팝오버는 자산, 대출, 투자, 보험, 프로필의 날짜를 각각 표시하며, 기준일을 합치지 않는다. 거래와 스냅샷 일자 및 미정 비중은 `/read/data-status`에서 가져온다.

`/read/hygiene-summary`의 정리 배지는 0보다 큰 **유형의 수**다. 팝오버에는 7개 항목을 단위·건수·금액과 근거(있는 경우)·기준일·작업 링크로 표시한다. 중복될 수 있는 개별 건수나 금액을 한 합계나 점수로 만들지 않는다. 엑셀 업데이트는 `/data/import`에 연결한다.

금액 근거 패널(`features/analysis/AmountDrilldown.tsx`)은 금액을 누르면 그 금액 바로 아래, 같은 자리에서 열린다(덮는 패널이 아니다).

```text
[이름 금액 · 달 · 마감월/진행월 배지 · n건]                       [닫기]
산식            정의 문장 + 이 달 값으로 쓴 식 (응답 값을 나란히 놓을 뿐 다시 계산하지 않음)
포함하는 것     유효 거래, 원화만, 거래일 귀속, 환불 처리, 원화 외 n건
빼는 것         이체·수입 등 그 금액에 들어가지 않는 것
기준 기간과 비교 최근 마감월 중앙값, 차이, 기준 기간, 자료 없는 달, 부분월 처리 (/metrics/comparison/monthly-flow)
구성과 거래     지출 큐브의 카테고리 × 거래처 칸(10칸 + 더 보기) → 칸을 누르면 그 칸의 원본 거래 목록
                (거래마다 "고치기" → 이 화면 위에 거래 고치기 패널이 열린다. 화면을 떠나지 않는다)
```

- 지출 금액의 구성은 `/metrics/spend-cube`를 그 줄의 조건(`flow_row`, `payment_form`, `adjustability`)으로 읽는다. 생활 지출은 흐름표 줄별로 보여 주고 대출 줄을 "빠짐"으로 표시한다. 잔여는 수입·총지급으로 옮겨 가는 버튼을 준다.
- 수입은 `/transactions?type=수입&flow_row=income_undetermined`, 이체 세 줄과 이체 순액은 `/transfer-purposes/transactions`에서 거래를 읽는다. 이체 목록 아래에 그 기간으로 거른 이체 목적 화면(`/data/transfers?start=&end=`) 링크를 둔다.
- T061: 재무상태의 대조 구간 금액(잔여, 수입, 총지급, 투자·저축 이체, 그 밖의 계좌 간 이동, 목적 미정 이체)도 같은 패널을 연다(`DrillTarget.kind='interval'`, 이름·산식·포함/제외 문장은 `features/networth/intervalMeasures.ts`). 머리에 달 대신 거래 날짜 범위(시작 스냅샷 다음 날 ~ 끝 스냅샷일)와 "스냅샷 구간" 배지를 보인다. 잔여는 수입·총지급으로 옮겨 가고, 수입은 `/transactions?flow_row=income_undetermined&start_date&end_date`, 총지급은 흐름표 지출 줄 여섯 개 중 하나를 골라 `/transactions?flow_row=…&start_date&end_date`(200건까지, 넘으면 거래 화면 링크), 이체 줄은 `/transfer-purposes/transactions?start_date&end_date`에서 읽는다. 구간별 줄 금액은 응답에 없으므로 줄마다 금액을 만들어 보이지 않는다.
- T059부터 칸의 거래 목록은 금액과 같은 흐름표 줄 조건으로 거른다: `/transactions?type=지출&category_major=…&search=거래처&start_date…&end_date…`에 그 금액의 `flow_row`·`payment_form`·`adjustability`(`commitment_kind`는 `flow_row=committed_*`로)를 더하고, 거래처 이름이 정확히 같은 거래만 남긴다. 목록 위에 "아래 n건의 합계가 이 금액과 같습니다"를 보이고, 다르면(환불 일부만 이 줄에 들어간 경우, 다른 카테고리로 기록된 환불이 이 구매에 연결된 경우) 차이와 이유를 쓴다. 200건이 넘으면 같은 조건의 거래 화면 링크를 준다.

## 공통: 거래 고치기 패널 (T059)

`TransactionSheetHost.tsx`가 앱 공용 shadcn Sheet를 제공한다. 금액 근거 패널, 사후 검토 목록, 약정, 분류 큐, 거래 원장이 동일한 거래 편집기를 열며 닫으면 가능한 경우 열었던 위치로 초점을 돌려준다.

```text
[거래처 · 날짜 시각 · 금액 · 카테고리]                                   [닫기]
결제수단 · 원본 설명 · 유형 · 출처(가져오기/직접 추가 → 고친 적 있음)
분석용 거래처 [입력]       (열리면 여기로 초점)
대분류 [선택]  소분류 [선택]
(지출) 조정 가능성: ( ) 이 거래에서 따로 정하지 않음 — 적용되는 값: 정기 지급/카테고리 기본값/미정
                    ( ) 보호   ( ) 조정 가능          지급 형태·지금 값·근거 표시. 대출·할부 연결이면 보호 고정
(이체) 이체 목적 [따로 정하지 않음 / 투자 / 저축 / 그 밖의 계좌 간 이동]
메모 [입력]
[지우기(거래 화면에서만)]                                         [닫기] [저장]
```

- 저장: 거래처·카테고리·메모는 `PATCH /transactions/{id}`, 조정 가능성은 `PUT|DELETE /nature/transactions/{id}/adjustability`, 이체 목적은 `PUT|DELETE /transfer-purposes/transactions/{id}`. 바뀐 것만 보낸다. 예전 고정/변동·필수/재량·반복 입력은 없다(2.2).
- 키보드: 열리면 첫 입력에 초점, Enter(입력칸)·Ctrl/⌘+Enter로 저장, Esc로 닫기, Tab은 패널 안에서만 돈다. 닫히면 연 버튼으로 초점이 돌아간다. 분석 화면에서는 화면을 떠나지 않으므로 고른 달, 열어 둔 근거 패널, 스크롤 위치가 그대로다.

## Home `/` (홈 · 월 결산)

```text
[홈 · 마감월 선택]
[순자산과 스냅샷일] [최근 마감월 현금 잔여율] [조정 가능 지출과 미정 비중] [기록된 월 약정 부담]
[최근 12개 마감월 추이 · 월 선택용 표] [수입 대비 흐름 · 최근 6개 마감월 중앙값 비교]
[업로드 후 정리 체크리스트: 항목별 근거와 직접 링크]
[진행월 관측 누적 · 월말 전망 산출 가능/보류 · 펼치기]
[선택한 마감월 전체 흐름표 · 금액별 인라인 산식/거래 근거]
```

- 닫힌 전망 스트립에도 관측 잔여액과 산출 여부가 남는다. 열면 관측 흐름표, 전망의 관측/추정 구분, 완전성 근거, 과거 오차가 보인다. 전망에만 추정 색을 사용한다.
- 마감월은 `?month=YYYY-MM`으로 선택한다. 기본은 가장 최근 마감월이다. 차트의 자료 없는 달은 0원으로 간주하지 않으며, 키보드로 선택할 수 있는 동등한 표가 있다.
- 흐름표·차트는 `/metrics/monthly-flow`, 중앙값 비교는 `/metrics/comparison/monthly-flow`, 약정 부담은 `/read/commitments`, 전망은 `/read/month-projection`을 사용한다. 정리 목록은 상태바와 같은 `/read/hygiene-summary`를 재사용한다.

## Spending Analysis `/analysis` (지출 분석)

```text
[PageHeader: 지출 분석 | 대상 달 선택 (마감월 + 진행월 · 부분 기록)]
[진행월이면: 같은 경과일 비교 안내]

[어디에 썼나]                          [무엇이 변했나]
  조정 가능성 거르기: 전체/보호/          보기: 전체 지출 / 보호만 / 조정 가능만
    조정 가능/미정                        이번 달 · 기준(중앙값) · 차이
  보기: 카테고리 → 거래처 /               비교 기준 (기준 기간, 자료 없는 달, 부분월)
    거래처 순 (카테고리 유지)             카테고리별 변화 기여 (금액 순) → 거래처별
  카테고리 → 거래처(10곳 + 더 보기)       해마다 한두 번 나가는 지출 (12개월 합계 비교)
    → 금액 근거 패널
[기존 할부 회차를 뺀 지출]              [다시 볼 만한 거래]
  총지급 − 할부 회차 = 값                 거래 / 카테고리·월, 올라온 이유(검출기 문장)
  지급 형태별 구성: 약정이 아닌 지출,      거래 화면에서 열기, 봤음으로 표시/14일 뒤 다시/넘기기
    대출 원리금, 정기 지급, 할부(빠짐)      (쓰기 키가 있을 때)
    → 금액 근거 패널
```

- Sources: `/metrics/spend-cube`, `/metrics/comparison/contributions`, `/metrics/monthly-flow`(대상 달), `/read/review-items`, `PATCH /analytics/purchase-gate-candidates/{key}/review`(검토 상태만).
- 대상 달은 URL `?period=YYYY-MM`, 처음 펼칠 카테고리는 `?category=`.
- 거래처는 언제나 카테고리 안에서 센다. 같은 거래처라도 카테고리가 다르면 다른 줄이다.
- "기존 할부 회차를 뺀 지출"은 읽기 색인(`/read/index`)이 적은 정의 그대로 `total_outflow − committed_installment_total`이고, 구성은 지출 큐브 `group_by=commitment_kind`다.
- 사후 검토 목록은 위험도·우선순위·신뢰도·점수를 싣지 않는다.

## Net Worth `/net-worth` (자산·부채)

기록된 스냅샷과 거래만 쓴다. 실시간 잔액, 시세, 이자·원금 추정, 월말을 넘는 전망은 두지 않는다. 화면의 어떤 값도 추정이 아니므로 추정 색을 쓰지 않는다.

```text
[PageHeader: 자산·부채 · 스냅샷 비교 모드(최신↔직전 / 마감월↔직전 마감월) · 스냅샷 기준일 배지]
[KPI: 순자산] [총자산(음수 자산 제외 ⓘ)] [총부채] [현금성 자산 · 월 보호 지급의 n개월분]
[스냅샷 순자산 추이] [자산 구성 및 유동성 인라인 편집]
[종류별 스냅샷 날짜: 자산 · 대출 · 투자 · 보험 · 프로필]
[압축 순자산 대조: 보류 · 잠정 · 기준일 불일치 · 설명되지 않는 차이는 접어도 항상 표시]
  대조할 구간 [선택: 이어지는 자산 스냅샷 쌍, 기본 최근]
  [상태 배지(✓/! + 쉬운 말)] 상태 설명
  · 이유 (응답의 종류별 날짜·거래 범위·이체 미정 금액에서 만든 문장)
  [구간의 거래: 시작 스냅샷 다음 날 ~ 끝 스냅샷일 · 경계 규칙 · 거래 n건]
  순자산 변동 = 잔여 + 대출 잔액 감소 + 투자 평가 변동 + 설명되지 않는 차이
     순자산 변동          끝 순자산 − 시작 순자산                       +₩…
   = 잔여 (수입 − 총지급)  수입 ₩… − 총지급 ₩… · 대출 원리금 포함        +₩…  [근거·거래]
   + 대출 잔액 감소        대출 스냅샷 잔액 시작 → 끝, 원금·이자 나누지 않음  +₩… 또는 [계산 보류] + 보류 이유
   + 투자 평가 변동        투자 평가액 변화 − 투자 이체로 들어간 돈         +₩… 또는 [계산 보류]
   + 설명되지 않는 차이    추정으로 채우지 않는 나머지                     +₩… 또는 [계산 보류]
  (네 값이 모두 있으면) 네 항목을 더하면 순자산 변동과 같습니다.
  [잔여의 행방 (이체): 투자·저축 이체 / 그 밖의 계좌 간 이동 / 목적 미정 이체 [근거·거래] = 이체 합계]
  [목적이 정해지지 않은 이체: 이체 금액의 x% (미정 ₩… / 오간 ₩…) · 이체 목적 정하기 →]
  [스냅샷 종류별 짝 표: 자산(순자산) · 대출 · 투자 (시작 쪽 날짜·값, 끝 쪽 날짜·값, 두 날짜 모두 있음/스냅샷 없음/날짜가 맞지 않음) · 보험·프로필(대조에 쓰지 않음)]
[스냅샷 구간 목록: 날짜 쌍 · 상태 · 순자산 변동 · 설명되지 않는 차이(또는 계산 보류) · 이체 미정 비중 — 누르면 위 대조가 바뀜]
[비상금 개월 수] [신용점수]
[대출 탭 (잔액, 월상환 출처, 상환 방식, 만기)] · [투자 탭 (스냅샷 내역)] · [보험 탭]
약정(대출·할부·정기 지급)의 월 부담과 남은 회차는 약정 현황에서 → /commitments
```

- 자료: `/metrics/net-worth/intervals`(종류별 날짜, 구간 목록), `/metrics/net-worth/reconciliation?start_date&end_date`(대조), `/metrics/net-worth/emergency-fund`(비상금), 기존 `/assets/*`, `/analytics/net-worth-breakdown`, `/profile`.
- 고른 구간은 주소 `?start=&end=`(자산 스냅샷 날짜)에 남는다. 없으면 API 기본값(최근 두 자산 스냅샷). 주소의 날짜가 스냅샷이 아니라 `422`이면 "주소에 적힌 날짜가 자산 스냅샷 날짜가 아니거나 순서가 바뀌었습니다"와 "최근 구간 보기"를 보인다.
- 상태 다섯 가지와 화면 이름: `complete` 대조 완료, `incomplete_classification` 분류가 덜 됨, `transactions_not_covered` 거래가 구간을 덮지 않음, `snapshot_dates_mismatched` 스냅샷 날짜가 맞지 않음, `no_snapshot_pair` 스냅샷 쌍 없음. 응답의 `status_reasons` 문장에는 내부 이름이 섞여 있어 그대로 보이지 않고, 같은 내용을 응답의 구조화된 값(`kinds[]`, `transactions`, `transfers`)에서 쉬운 말로 만든다.
- API가 `null`로 보류한 항목은 "계산 보류" 배지와 보류 이유로 보이고, 화면에서 다른 값으로 메우거나 다시 계산하지 않는다. 네 항목이 모두 있을 때만 합이 순자산 변동과 같은지 문장으로 확인한다.
- "이체 목적 정하기"는 `/data/transfers?start={구간 첫 거래일}&end={끝 스냅샷일}&undecided=1(미정이 있을 때)&from={시작 스냅샷}~{끝 스냅샷}`로 간다. 이체 목적 화면의 "대조로 돌아가기"가 `from`의 구간으로 돌아온다.
- 비상금 개월 수 카드: 값(소수 둘째 자리) 또는 계산 보류, 상태 배지, 현금성 자산(자산 스냅샷 기준일, 이름으로 판단한 금액), 월 보호 지급(기준 마감월과 개수, 중앙값, 채우지 못한 이유, 자료 없는 달), 조정 가능성 미정 비중과 미정 지출 월 중앙값(분류하러 가기), 거래 기준일. "기록된 값으로 계산한 비율이며, 얼마가 적당한지에 대한 조언이 아닙니다"를 카드 설명에 둔다. 예전 `liquidity-health`의 비상금 값·목표 게이지·월 부채상환은 이 화면에서 뺐다.
- 뺀 것(T061): 대출 카드의 월 이자 추정(단리), 할부 향후 6개월 예정 카드(약정 현황 링크로 대신), 선택 투자 소스 기준 현재 자산 패널(`SelectedInvestmentsPanel`, 현재 평가액·추정 순자산이라 기록된 스냅샷이 아님 — `/data/settings`의 투자 데이터 소스 아래로 옮김).

## Transfer Purpose `/data/transfers` (작업대 · 이체 목적, T061)

```text
[PageHeader: 작업대 · 이체 목적 · 목적 미정 n건 · 금액 기준 x%]
[← 재무상태의 {시작} → {끝} 대조로 돌아가기]  (from이 있을 때)
[이체 목적 정하기]
  투자 / 저축 / 그 밖의 계좌 간 이동 — 각각의 뜻
  [시작일] [끝 날] [ ] 목적 미정만 보기 [기간 지우기]
  (기간)의 이체 n건 중 목적 미정 m건, 미정 금액 ₩… / 오간 금액 ₩… (x%)
  날짜  거래처 · 카테고리 · 원본 설명                     -₩…
        지금 목적: [투자] (거래처 규칙)  [이 거래에서 정하지 않음 ▾]  [같은 거래처 n건에 규칙으로]
        (누르면) 거래처 '…'의 이체를 '…'(으)로 정하는 규칙을 만듭니다 · 바뀌는 건수 · 직접 정한 건 그대로 · 앞으로 가져올 이체에도 [규칙 만들기] [취소]
  100건씩 더 보기 (금액 큰 2000건까지 불러옴)
[이체 목적 규칙]
  적용 순서: 이 거래에서 정한 값 → 거래처 규칙 → 카테고리 규칙 → 목적 미정
  새 규칙: 범위[거래처|카테고리] · 거래처 이름(목록의 거래처 제안) 또는 대분류·소분류(소분류 전체) · 목적[목적 고르기] · 이름(선택) [규칙 만들기]
  거래처 '…' / 카테고리 '…' — 지금 이 규칙으로 목적이 정해진 이체 n건 [투자] [고치기] [지우기]
```

- 자료: `GET /transfer-purposes/transactions?start_date&end_date&purpose=undecided&limit=2000`(금액 절댓값 큰 순, 합계는 목적 필터 전), `PUT|DELETE /transfer-purposes/transactions/{id}`, `GET|POST /transfer-purposes/rules`, `PATCH|DELETE /transfer-purposes/rules/{id}`, 카테고리 목록은 `/transactions/filter-options`.
- 주소: `?start=&end=&undecided=1&from=`. 필터는 주소 교체(replace)로 바꾼다.
- 사람이 분류한다: 목적을 추정하거나 미리 고르지 않는다. 거래 단위 선택은 거래에서 직접 정한 값만 보이고(규칙에서 온 값은 선택에 넣지 않고 "지금 목적"과 출처로 보인다), 비우면 거래 단위 값을 지운다(알림에서 되돌리기).
- "같은 거래처 n건에 규칙으로"는 사람이 그 거래에 정한 목적이 있을 때만 보인다. 확인 뒤 거래처 규칙을 만들고, 같은 거래처 규칙이 이미 있으면 그 규칙의 목적을 바꾼다. 거래 단위 값은 규칙보다 우선하므로 그대로 둔다.
- 규칙 지우기는 확인 문구 "지우기"를 입력해야 실행된다. `409`(같은 규칙이 이미 있음)는 쉬운 말로 알린다.
- 쓰기 권한(API 키)이 없으면 "읽기 전용"을 보이고 선택과 버튼을 막는다.
- 목적을 바꾸면 흐름표·대조·비상금·이체 목록 조회를 다시 읽는다(`invalidateClassificationDependents`; 재무상태 조회 키는 `metrics`로 시작한다).

## Commitments `/commitments` (약정)

```text
[PageHeader: 약정 · 관측을 볼 달(마감월·진행월)]
[안내: 기록된 속성이며 전망이 아님 · "관측 안 됨"은 연결된 거래가 기록에 없다는 뜻]
[이 달 관측된 약정 지급 (월 흐름표 약정 지급과 같은 거래)] [기록된 월 부담 합계 (진행 중 약정)]
[월 부담 구성 막대: 대출 · 할부 · 정기 결제]
[할부 진행 로드맵: 기록된 마지막 회차 예정일과 남은 회차/전체 회차]
[통합 고밀도 표: 종류 · 관측 상태 · 확인 대기 · 끝난 약정 필터]
  [종류 배지 · 이름 · (끝남)                     대출/할부 화면에서 열기 | 정기 지급 고치기]
  월 부담 + 근거 | 주기 | 남은 회차·종료 시점 | 조정 가능성
  [달 · 관측 상태 배지(아이콘+말) · 이유 · 관측 금액·건수 · 연결된/연결 미확인 거래 n건 보기]
```

- 자료: `GET /read/commitments?period=` (대출·할부·정기 지급 묶음 한 목록). 주소 `?period=&kind=&state=&ended=1`로 조건이 남는다.
- 관측 상태 표기: 관측됨 / 주기상 있어야 하는데 관측 안 됨 / 거래는 있으나 연결 미확인 / 이 달에는 예정 없음 / 판단할 기록 없음. "미납"이라는 말을 쓰지 않는다. 색만이 아니라 아이콘과 말로 구분한다.
- 연결 미확인·연결된 거래는 그 자리에서 펼치고(`GET /transactions/{id}`), 거래마다 거래 고치기 패널을 연다. 연결 미확인 할부 거래는 할부 화면(`/data/installments?linked=unlinked`)으로 가서 사람이 연결한다.
- 직접 확정한 조정 가능성이 없는 거래처 묶음의 경우, 서버가 돌려준 카테고리 묶음 상속 건수를 표시한다.
- 대출·할부 화면은 그대로 두고 링크로 잇는다. 정기 지급은 `/data/nature?tab=recurring&edit={id}`로 간다.

## Classification `/data/inbox` (작업대 · 분류, T059)

```text
[PageHeader: 작업대 · 분류 · 조정 가능성 미정 비중]
[탭: 분류할 지출 | 대출 연결 후보 n]
[분류할 지출: 묶는 방법(카테고리·거래처별 | 카테고리별) · 기간(모든 기간 | 최근 12개월)]
  미정 지출 합계 · 묶음 수 · 전체 지출 대비 비중
  1. 거래처 [카테고리/소분류]  미정 금액 · n건 · 미정 금액의 x%           [거래 보기]
     카테고리 '…' 전체의 기본값: [보호] [조정 가능]
     이 거래처의 미정 거래 n건만: [보호] [조정 가능]   정기 지급으로 등록
     (펼치면) 미정 거래 50건까지: 날짜 · 거래처 · 금액 · [보호] [조정 가능] [고치기]
  [쪽 넘기기: 25묶음씩]
```

- 큐: `GET /metrics/spend-cube?adjustability=undecided&group_by=effective_category_major,effective_category_minor,merchant&limit=2000` (카테고리별이면 `group_by=effective_category_major`). 금액(미정 순지출)이 큰 묶음부터. 조정 가능성이 미정인 지출만 오르고, 반복 여부만 빈 거래와 예전 반복 제안(승인 대기)은 오르지 않는다. 시스템이 값을 제안하거나 미리 고르지 않는다.
- 카테고리 기본값 버튼: `PUT /nature/category-defaults` (대분류 전체, `category_minor=null`). 지난 거래와 앞으로 가져올 거래에 적용되고, 거래·정기 지급 단위 값이 먼저다. 알림의 "되돌리기"는 만든 기본값을 지운다.
- 거래처 버튼: 그 묶음(같은 대분류·소분류·거래처, 고른 기간)의 지금 미정인 거래를 `/transactions?type=지출&adjustability=undecided&category_major=…&search=…`로 모두 모아 거래마다 `PUT /nature/transactions/{id}/adjustability` (한꺼번에 쓰는 API가 없어 6개씩 동시에). 진행 건수를 보이고, 알림의 "되돌리기"는 쓴 거래의 거래 단위 값을 지운다. 새로 가져올 거래에는 적용되지 않는다고 밝힌다(거래처 단위 기본값 API가 없다).
- "정기 지급으로 등록"은 묶음의 대분류·소분류·거래처만 채워 `/data/nature?tab=recurring&new=1…`로 보낸다.
- 대출 연결 후보 탭: 예전 인박스의 대출 연결 카드(`/loan-transaction-links?linked=unlinked`).
- 주소 `?view=&range=&page=&tab=`로 조건이 남는다.

## Nature Settings `/data/nature` (작업대 · 기본값·정기 지급, T059)

```text
[탭: 카테고리 기본값 | 정기 지급 묶음]
[카테고리 기본값: 찾기 · 보호/조정 가능 뜻]
  대분류  미정 ₩…          [정하지 않음(미정) | 보호 | 조정 가능]
    소분류 n개 · 따로 정한 것 n개 ▸ (펼치면) 소분류 [대분류 값 따름(…) | 보호 | 조정 가능]
  지금 거래에 없는 카테고리에 남은 기본값 [지우기]
[정기 지급 묶음: 새 정기 지급 등록 · 진행 중/끝난 것/모두 · 찾기]
  이름 [거래처 단위|카테고리 단위] [예전 분류에서 옮김]   [고치기] [끝내기] [지우기]
  카테고리 · 주기 · 금액 · 조정 가능성 / 기간 · 속한 거래 n건(처음~마지막)
  (등록·고치기 폼) 이름 · 묶는 기준 · 거래처 · 대분류 · 소분류(소분류까지 같은 거래만 묶임) · 주기 · 전체 횟수 · 금액 · 조정 가능성 · 시작일 · 종료일 · 메모
```

- 기본값: `GET|PUT /nature/category-defaults`, `DELETE /nature/category-defaults/{id}`(선택을 "정하지 않음"으로 돌릴 때, 알림에서 되돌리기). 카테고리 목록은 `/transactions/filter-options`, 미정 금액은 지출 큐브. 카테고리 이름은 바꾸지 않는다.
- 묶음: `GET|POST /nature/recurring-commitments`, `PATCH …/{id}`, `POST …/{id}/end`(마지막 날), `DELETE …/{id}`(확인 문구 "지우기"). 끝남 여부는 오늘이 아니라 거래 기준일로 본다. 등록 폼의 값은 비어서 시작한다(분류 큐에서 넘어온 거래처·카테고리만 채움). 주소 `?tab=recurring&new=1&merchant=&category_major=&category_minor=`, `&edit={id}`.

T066 보완: 각 묶음에 관측 건수·첫/마지막 관측일과 정확/접두 방식을 표시한다. 관측 ≤1이고 이행 출처·미확인인 항목은 "1회만 관측 (이전 분류에서 옮김, 미확인)" 배지·필터·개수로 표시한다(`?observation=low` 진입 가능). 보이는 항목 전체 선택·개별 선택 후 일괄 삭제 또는 같은 대분류·소분류 합치기를 실행할 수 있다. 합치기 제안 카드의 "N개를 하나로 합치기"는 대상·제안 접두어를 채운 확인 대화상자를 연다. 대상 속성 유지·충돌 시 확인 해제·명시 연결 이전·규칙 재매칭 영향을 설명하고 문구를 입력한 뒤 한 API 요청으로 실행한다. 생성/수정 폼에도 "정확히 같음 / 이 글자로 시작"을 추가한다. 390px에서는 필터 탭을 가로 스크롤하고 행동 버튼은 줄바꿈하며 확인 대화상자는 화면 높이를 넘으면 세로 스크롤한다.

T069의 정기 지급 편집은 작업대 통합 후에도 유지한다. 각 묶음에서 이름 규칙 소속과 직접 넣은 소속을 펼쳐 볼 수 있다. 직접 넣은 거래가 날짜 범위 밖이면 `기간 밖`을 붙인다. 거래 검색과 여러 건 추가, 직접 제거, 규칙 겹침 건수와 제외 목록 복원을 지원한다. 이름이 바뀐 정기 결제 후보는 사람이 묶음에 넣거나 기각·복원하며, `기각한 후보 보기`로 목록을 전환한다.

## Data Status `/data/status` (작업대 · 자료 현황, T059)

```text
[상태 안내: 정상이 아니면 이유 (달 목록은 3개까지, 많으면 n개월)]
[거래 자료: 첫 거래일 · 거래 기준일 · 가져온 달 · 마감월/진행월]
[스냅샷 기준일(종류별, 거래 기준일과의 차이)] [최근 가져오기(파일·상태·새 거래·스냅샷 기준일)]
[분류 상태: 미정 지출 · 미분류 지출 · 할부 연결 미확인 · 주기 없는 정기 지급 · 조정 가능성 없는 정기 지급 — 남은 것은 고칠 곳 링크]
[원화 외 n건 제외]
[달별 상태 표: 달 · 마감월/진행월/거래 0건 · 거래 수 · 총지급 · 미정 비중, 거래 0건인 달 안내]
```

- 자료: `GET /read/data-status`, `GET /upload/logs`. 업로드 상태는 쉬운 말(반영됨, 일부만 반영, 실패, 처리 중, 되돌림)로 보인다.

## Transactions `/data/transactions`

```text
[조회 조건 (주소에 남음)]

[transaction table: 날짜 · 거래처(버튼) · 카테고리 · 유형 · 상태 · 금액]

[bulk bar]

[거래 고치기 패널]
```

Main blocks:

- 조회 조건: 찾기, 유형, 출처, 대분류, 결제수단, 지급 형태(약정/수시), 조정 가능성(보호/조정 가능/미정), 월 흐름표 줄, 기간, 삭제 포함, 고친 것만. 적용하면 주소(`?search=&type=&…&flow_row=&payment_form=&adjustability=&page=`)에 남아, 다른 화면에 다녀와도 같은 조건과 쪽으로 돌아온다. 지급 형태·조정 가능성·흐름표 줄로 거르면 분석에 들어가는 원화 거래만 나온다.
- 거래처 버튼(Tab으로 가서 Enter)이나 행을 누르면 거래 고치기 패널. `?transaction_id=`로 목록 밖의 거래도 연다.
- 일괄: 거래처·대분류(`PATCH /transactions/bulk-update`), 원자적 조정 가능성과 이체 목적(T073 일괄 API), 삭제·복원(미리보기·확인). 원자 저장의 422는 거절된 거래 ID와 이유를 표시한다.
- 날짜·절대 금액 오름/내림 정렬 및 정확 일치 필터를 서버에 전달한다.
- 정리 센터는 이체 미정 `?undecided=1`, 할부 연결 확인 `?tab=links&linked=unlinked&unconfirmed_only=1`, 정기 지급 확인 `?tab=recurring&confirmation=pending` 딥링크를 보존한다.
- 예전 반복 결제 그룹 보기와 거래마다 묻던 고정/변동·필수/재량·반복 입력은 없다(`?view=groups`는 정기 지급 묶음으로 간다).

## Loans `/data/loans`

```text
[loan account list]

[repayment candidates]

[linking controls]
```

Main blocks:

- stable loan account metadata
- repayment candidate transactions
- current link state
- repayment type and memo
- single and bulk linking

## Installments `/data/installments`

```text
[installment plans]

[candidate transactions]

[monthly forecast]
```

Main blocks:

- installment plan creation/editing
- candidate transaction search
- observed/projected/missed schedule
- single and bulk installment links
- monthly remaining forecast

## Asset Metadata `/data/assets`

```text
[asset rows]

[loan metadata rows]
```

Main blocks:

- latest asset row liquidity tier
- cash-equivalent flag
- loan monthly payment
- repayment method
- source and assumptions

## Rules `/data/rules`

```text
[category classification]

[recurring category]

[merchant alias]

[loan merchant]

[dry run / apply]
```

Main blocks:

- fixed/variable and necessity category rules
- recurring category rules
- merchant alias normalization
- loan merchant linking rules
- upload-time auto-apply settings
- existing-data bulk apply

## Settings `/data/settings`

Investment source settings provide BankSalad/Toss default selection and account-group overrides. 선택 소스 기준 현재 자산 패널(`SelectedInvestmentsPanel`)은 T061부터 재무상태가 아니라 이 화면의 투자 데이터 소스 아래에 있다: 선택 소스 평가액과 따로 표시한 추정 순자산(또는 낼 수 없는 이유), 계좌별 설정·적용 소스와 기준 시각, 시점 혼합·이체 위험 경고. 소스를 바꿔도 과거 스냅샷 차트는 바뀌지 않으며, 순자산 대조에는 쓰지 않는다. Show the configured choice separately from effective fallback, account mapping conflicts, basis time, freshness and last sync attempt. Preview the impact before explicit save; editing the draft invalidates the preview. Without write access, the section remains readable. The interface explains that selecting Toss does not itself connect or synchronize a real account.

```text
[financial targets]

[analytics parameters]
  [purchase_gate]              [discretionary_velocity]
  [recurring_dry_run]          [asset_liability_health]
  [spending_anomalies]         [bulk_operations]
```

Main blocks:

- financial targets editor:
  - emergency fund target months
  - savings rate target
  - debt strategy preference
- analytics settings editor:
  - default/saved/effective helper text for each visible setting
  - editable `purchase_gate` values: large purchase threshold, minimum candidate amount, new merchant lookback, spike ratios, cooldown, risk threshold, enabled candidate types, excluded categories, excluded merchants
  - editable `discretionary_velocity` values: baseline months, velocity thresholds, classification coverage, baseline/outlier mode, excluded categories, excluded merchants
  - editable `recurring_dry_run` values: occurrence/month/day thresholds, interval bounds, confidence, default apply scope, upload auto-apply
  - editable `asset_liability_health` values: emergency-fund tiers, near-liquid secondary display, monthly payment lookback/observations, user confirmation requirement
  - read-only `spending_anomalies` values for anomaly threshold, delta amount, and baseline months
  - read-only `bulk_operations` values for preview, confirmation, undo, and maximum bulk row safeguards

## Import `/data/import`

```text
[upload form]

[recent upload logs (되돌리기 버튼 없음)]

---- 위험한 작업 (닫힌 채 시작, "위험한 작업 열기") ----
[가장 최근 업로드 되돌리기]  [자료 초기화: 범위 선택 · 초기화 실행]
```

Main blocks:

- BankSalad `.xlsx` upload
- required snapshot date
- upload result and recent logs (상태는 쉬운 말)
- 위험한 작업(T059): 평소 업로드 흐름과 떼어 점선 아래 닫힌 칸에 둔다. 열어야 되돌리기·초기화 버튼이 보인다. 되돌리기는 확인 문구, 반영 뒤 바뀐 표가 있으면 두 번째 확인 문구를 거친다. 초기화는 범위를 고르고 확인 문구를 입력해야 실행된다. 쓰기 권한이 없으면 잠긴다.

## Reference `/data/reference`

```text
[coverage]

[canonical view cards]

[schema reference]
```

Main blocks:

- API/schema reference
- canonical dashboard rows
- data coverage
- agent read surface reference

## Current Frontend Replacement Contract

- The merge result should use `frontend/src/features/**` pages and `frontend/src/ds/**` primitives.
- Legacy `frontend/src/components/**`, `frontend/src/pages/**`, and `frontend/src/navigation.ts` should not exist after merge.
- Legacy routes are compatibility redirects only.
- New UI work should not reintroduce legacy page/component directories.

## T062 — 기존 화면의 월 환산 참고와 한도

새 route 없이 기존 화면에 추가한다.

- `/`: 선택 마감월의 흐름표·추이 영역에 `SpendingReferenceCard`. 총지급 흐름표 밖에서 12개월 합계 → 월 환산(참고)을 표시하고 지출 합계에 포함하지 않는 참고값이라고 명시한다. `대분류 › 소분류`(없으면 소분류 없음), 관측 패턴/사람이 등록한 연간 약정 출처와 약정 이름, 양수 순지출 관측월 목록·개월 수, 12개월 순액과 월 환산을 표시한다. 패턴은 완전한 12개월에서 양수 순지출 월이 1~2개인 쌍이며, 등록 약정 구매·환불 줄을 패턴 금액에서 빼고 빈 쌍은 생략한다. 목록이 없으면 해당 지출이 없다는 문장을 보인다. 같은 카드 아래에 대상 월의 카테고리/조정 가능성 한도·실적·차이와 적용 시작월을 보인다.
- `/analysis`: 선택 달에 같은 카드와 같은 read endpoint를 사용한다. 진행월은 관측 실적만 보이며 환산·한도 대비는 사유 문장으로 대체한다. 기존 분석 필터·route는 유지한다.
- `/data/settings#spending-limits`: `SpendingLimitsEditor`. 단위·대상·원 단위 금액·적용 시작월을 모두 사람이 정한다. 조정 가능성은 미선택, 금액과 시작월도 빈 상태로 시작한다. 미분류 대분류는 별도 체크로 직접 지정한다. 추천이나 기본 금액은 없다. 같은 대상의 변경 버튼은 대상만 가져오고 새 시작월·금액은 채우지 않는다. 해제도 체크로 직접 정하고 새 이력으로 저장한다. 변경 이력은 적용 시작월별로 모두 표시한다. 쓰기 권한이 없으면 폼이 비활성화되고 실패하면 초안을 보존한다.

차이의 의미는 색 대신 `초과`/`한도 미만`/`한도와 같음` 문장으로 구분한다. 미설정·부분월·자료 없음은 0원 비교로 바꾸지 않는다. 기존 Ledger Card/Field/Select/TextInput/Button/States를 재사용한다.

## T060 읽기 이전과 기존 값 표시 보완 (2026-11-17)

- 월 결산: 전용 전망 경로를 읽고 전망 기준일을 보인다. `full_projection_available=false`이면 금액이 있어도 "전체 전망 아님"·"부분 합계"로 표시하며 `amount_scope`, `left_out` 이름·이유를 보인다. 정확도는 기존 경로다. 금액 근거의 월 비교에서 "최근 마감월 중앙값"/"직전 월"을 고르고 서버의 실제 기준 기간·불가 사유를 읽는다.
- 지출 분석: 변화 기여 카드의 두 기준 선택을 카테고리·거래처 요청에 같이 전달한다. 기본 중앙값은 유지한다. 이전 달 자료가 없다고 다른 달이나 0원으로 대체하지 않는다.
- 월별 추이·자료 현황·데이터 사전: 서버의 월별 `data_coverage`를 문자로 표시한다. 월중 시작은 월초 자료 없음, 거래 없는 달은 추정·미확인이다. 달력상 마감과 수집 완전성을 구분한다.
- 재무상태: 투자 평가 변동의 "잠정"과 서버 이유, 설명되지 않는 차이의 부호 있는 비중(계산 보류 이유 포함), 대조 상태 안내를 보인다. 비중이나 분류를 클라이언트가 계산하지 않는다.
- 작업대 할부: 미래 예측 탭·합계를 없애고 `/read/commitments?period=`의 관측 여부·월 부담·남은 회차·종료일을 표시한다. 계획/연결 쓰기는 유지한다. 자산·부채는 이미 T061에서 할부 잔여 카드를 제거해 추가 변경이 필요 없다.
- 데이터 사전: 현재 월 흐름표/자료 현황/전용 전망을 읽고 옛 큐와 거래처 평균 위젯은 현재 분류·분석·약정 화면으로 연결한다. 가져오기의 관측 범위는 `/read/data-status`, 수입 예상 설정의 근거는 `/read/month-projection`이다. `/schema`와 가져오기·설정 쓰기 계약은 그대로다.

## T056 이전 분류 입력 제거 (2026-11-17 PR A)

기존 규칙 화면에서 고정/변동·필수/재량·반복 구분 입력과 일괄 분류를 제거한다. 거래처 정규화와 대출 연결 규칙은 유지한다. 조정 가능성은 `/data/nature`, 정기 지급 주기는 `/commitments`에서 사람이 직접 정한다. 설정 화면의 반복 후보 검토·자동 적용 입력도 제거한다. 거래 생성에 분류 기본값을 미리 선택하지 않는다. 거래·할부 응답과 클라이언트 타입에서 이전 분류 필드를 제거하며, 기존 거래의 축·출처와 흐름표 줄 필터는 유지한다.

### T056 이행 약정 확인

T056 확인 보완: `/commitments`에 이행 약정의 확인 필요 배지·전체 대기 수·필터를 추가하고 기존 `/data/nature?tab=recurring&edit=…`로 연결한다. 작업대의 확인 필요 필터는 끝난 약정도 포함한다. 각 묶음에서 주기·금액을 고쳐 저장하거나 지금 값 그대로 확인한다. 빈 주기는 그대로 유지할 수 있다. 추천값·일괄 확인·새 페이지는 없다.


### T065 연결 확인 화면 보강

- 대출 거래 연결과 분류의 대출 후보: 등록 규칙/이력 제안·신뢰도·출금 수단/납부일/금액대/거래처 근거를 문자로 표시한다. 단일 추천 계좌를 미리 선택하고 모호하면 빈 선택과 확인 문구를 둔다. 연결은 사람 클릭으로만 수행한다. 거래 연결은 현재 페이지 또는 선택한 거래 중 high 추천을 일괄 확인하며 계좌별로 연결한다. 성공 후 거래처 규칙이 없으면 별도 규칙 추가 버튼을 제공한다.
- 휴대폰의 대출 목록은 카드와 선택/페이지 이동을 제공한다. 연결된 거래도 확인할 수 있다. 데스크톱은 기존 작업 표와 행별 연결 입력을 유지한다.
- 할부 계획 탭 상단에 할부 후보를 둔다. 관측 횟수/기간·월 금액·수단과 자료 시작 경계 주의를 표시한다. 총 할부 횟수는 빈 입력이며 사용자가 계획명/첫 납부일/총 횟수와 관측 연결을 확인해야 생성한다. 할부 아님·기각 포함·복원으로 사람이 후보를 관리한다. 구독일 수도 있다는 안내를 표시한다.
- 할부 거래 연결은 현재 페이지의 high·충돌 없음·직접 수정하지 않은 제안만 추천 일괄 수락으로 확인한다. 서버는 클릭 시 최신 제안을 재검증한다.


### 종료된 할부 (T077)

- 정리 항목의 **할부 연결 미확인**에서 거래를 선택하거나 계획 탭의 후보 묶음에서 **이미 종료 · 등록 생략**을 누른다. 확인창에서 선택 내역 또는 관측 기간과 건수를 확인한다. 미확인 목록의 전체 선택은 현재 페이지에만 적용된다.
- **등록 생략** 탭(`/data/installments?tab=completed`)은 일반 연결 필터와 별개다. 거래를 선택하고 **등록 생략 취소**를 확인하면 조건에 맞는 목록에 다시 나타난다. **할부 아님**은 종전과 같이 추천 패턴을 기각한다.
- 생략과 복원은 쓰기 권한이 있어야 한다. 대상이 바뀌면 다시 조회하고 선택을 초기화한다.

### 홈 정리와 작업대 (T079–T084)

- 홈의 두 흐름 카드는 데스크톱에서 같은 폭과 높이를 사용한다. 월별 표는 카드 안에서 스크롤하며 작은 화면은 한 열을 유지한다.
- 미분류 대분류는 `/data/transactions?uncategorized_major=1`로 연결한다. 전체 기간을 기본으로 원화 지출만 보고 필터 표시 옆에서 해제한다.
- 할부 관측에서는 실제 연결이 없는 완료·중단·기간 밖 계획에 **예정 없음**을 표시한다. 실제 결제와 예정월 누락은 구별한다.
- 정기 지급 생성·수정·합치기의 **이 글자 포함**은 같은 카테고리·기간에서 두 글자 이상을 비교한다. 직접 연결과 제외 설정이 우선한다.
- 투자 탭과 자산 메타의 현재 보유 종목은 계좌별 적용 소스를 따른다. 토스증권 API를 적용하면 뱅샐의 해당 종목 설정을 별도 접이식 **뱅샐 기록 설정**에 둔다. 수집 실패·오래된 평가·시점 혼합·추정 보류는 화면에 알린다. 과거 순자산과 비상금은 스냅샷 기준이다.
- 현금성은 저장값과 비상금 계산의 판단 근거를 구분한다. 자동 포함·제외, 판단 보류와 유동성 등급 미지정을 따로 표시한다.

### 토스증권 자산 메타 (T078)

- `/data/assets`에서 서버의 `toss_group`에 포함된 자산은 **토스증권** 한 줄에 합계·종목 수·미지정 수·유동성 등급·현금성을 표시한다. 값이 다르면 해당 항목에 **혼합**을 표시한다. 전체 및 미지정 개수의 단위는 원래 자산 행이다.
- **종목 펼치기**로 개별 편집을 유지한다. 미저장 개별 수정이 있으면 묶음 편집을 막는다. **일괄 편집**의 두 항목은 모두 **변경 안 함**으로 시작한다. **일괄 저장**에서 기준일·대상 수·설정값을 확인하고 **변경 적용**을 누른다. 충돌 시 최신 상태를 조회해 다시 선택한다.

## 일회성 지출 (T067)

- 작업대의 `/data/one-off`에서 묶음을 만들고 이름과 메모를 고치거나
  삭제한다. 상세에는 직접 소속 표와 상태 배지, 게시월별 귀속 순액과
  합계가 있다. 귀속 거래 링크는 흐름 줄 기준의 `one_off_event_id`를
  사용한다. 표의 거래처 링크는 직접 소속 거래 편집기를 연다.
- `/data/transactions` 공용 체크박스에서 거래를 여러 건 고른 뒤
  **일회성 묶음에 추가**에서 기존 묶음이나 새 이름을 선택한다.
  서버의 거래별 거절 사유는 이 패널에 표시한다. 편집기에서 직접 소속을
  보고 제거할 수 있다. 조회 조건에는 `one_off_event_id`와 `one_off`를
  저장한다.
- 월 결산의 마감월·진행월 표에서 **총지급 중 일회성**과 **경상 지급**을
  함께 본다. 링크는 해당 월과 지출 유형에 한정한 흐름 줄 거래를 연다.
  최근 12개월 카드(T076)는 기본 **경상 잔여**(수입 − 경상 지급) 막대를 보인다.
  **일회성 포함**을 켜면 **실제 잔여**(수입 − 총지급)를 보인다. **수입·지급 보기**는
  같은 지급 기준으로 수입과 지급 막대를 나란히 표시한다. 툴팁과 표도 함께 바뀐다.
  표의 일회성 열은 참고용 순액이다. 잔여율은 해당 잔여 ÷ 수입이며 수입이 0 이하면
  비워 둔다. 환불 부호와 자료 없는 달을 보존한다. 결산과 KPI는 항상 총지급 기준이다.
- 지출 분석의 변화 기여 카드는 경상 비교와 묶음별 일회성 참고액을 표시한다.
  한도 카드의 **그중 일회성**은 총 실적에 이미 포함된 금액이다.
