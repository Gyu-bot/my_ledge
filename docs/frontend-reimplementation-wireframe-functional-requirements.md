# Frontend Reimplementation Functional Requirements

**Status:** Active
**Intent:** 현재 프론트엔드(T086 · T087 · T088)를 다시 만들거나 후속 정렬할 때 보존해야 하는 기능 기준

## Purpose

이 문서는 시각 스타일 자체가 아니라 현재 프론트엔드의 기능 표면을 고정한다.
화면 구성은 [page-wireframes.md](frontend/page-wireframes.md)가 자세히 적고, 여기에는 모양이 바뀌어도 지켜야 하는 것만 둔다.

보존 대상:

- canonical route 구조와 legacy redirect
- shell navigation과 page header 구조
- 페이지별 정보 계층
- loading, empty, error 상태
- write access와 destructive confirmation 흐름
- API 의존성 형태

보존 대상이 아닌 것:

- 구 컴포넌트 파일 구조
- 예전 `/data/*`, `/analysis/*`, `/operations/*` 주소 체계(넘기기만 한다)
- 과거 차트 구현

디자인 토큰 기준은 `docs/frontend-design-tokens.md`, 화면 구성 기준은 `docs/frontend/page-wireframes.md`를 본다.

## Current Live Routes

| Route | Role |
| --- | --- |
| `/` | 홈: 마감월의 돈의 흐름, 12개월, 진행월 누적과 월말 추정, 정리할 것 |
| `/analysis` | 지출 분석: 카테고리, 월 흐름, 줄일 수 있는 돈 |
| `/net-worth` | 자산·부채: 순자산 추이와 대조, 구성, 현금으로 버틸 수 있는 달, 대출·투자·보험 |
| `/commitments` | 약정: 대출 / 끝이 있는 약정 / 계속되는 약정 |
| `/ledger` | 거래 원장 |
| `/cleanup/{inbox,defaults,recurring,transfers,one-off,loans,installments,assets}` | 정리: 지출 분류, 카테고리 기본값, 정기 지급 묶음, 이체 목적, 일회성 지출, 대출 연결, 할부 연결, 자산 정보 |
| `/records/{status,import,reference}` | 자료: 자료 현황, 가져오기, 데이터 사전 |
| `/settings/{limits,income,rules,basis,investments}` | 설정: 한도와 목표, 들어올 돈, 규칙, 분석 기준, 투자 출처 |

예전 주소는 조건(쿼리)과 위치(hash)를 가지고 지금 주소로 바로 간다. 전체 표는 [page-wireframes.md](frontend/page-wireframes.md#예전-주소)와 `frontend/src/shell/legacyRoutes.ts`에 있다. 새 화면을 예전 주소에 따로 만들지 않는다.

## App Shell Requirements

- 메뉴는 여덟 개다: 홈, 지출 분석, 자산·부채, 약정, 거래 원장, 정리, 자료, 설정. 넓은 화면, 아이콘 사이드바, 좁은 화면의 위쪽 메뉴가 같은 여덟 개를 보인다.
- 정리·자료·설정은 하위 화면을 가지며 하위 화면마다 주소가 있다. 정리의 하위 메뉴에는 그 화면에서 정할 건수를 보이되 단위가 달라 더하지 않는다. 화면 목록과 세는 것이 다르면 숫자를 싣지 않는다.
- 모든 화면 머리에서 거래 기준일과 종류별 스냅샷 날짜를 확인할 수 있다. 날짜를 하나로 합치지 않는다. 쓰기 권한이 없으면 `읽기 전용`을 보인다.
- 뒤로 가기로 돌아오면 보던 스크롤 위치를 되살린다.
- 제목·도움말·조작은 `PageHeader`가 맡는다. 주소는 `router.tsx`, 메뉴는 `shell/navigation.ts`, 예전 주소는 `shell/legacyRoutes.ts`가 정한다.

## Shared Requirements

- 모든 page/section은 loading, empty, error 상태를 분리한다. 불러오는 동안 자료가 없다고 말하지 않고, 불러온 뒤 본문이 밀리지 않게 자리를 잡아 둔다.
- 탭, 거르기, 보기 전환은 주소에 남아 새로 고침과 링크 공유 뒤에도 그대로다.
- 확인창은 Esc로 닫히고 열려 있는 동안 초점이 창 안에 머문다. 처리 중에는 닫히지 않는다.
- 서버 상태는 TanStack Query hooks를 통해 읽는다.
- write 기능은 API key가 없으면 read-only 상태를 명확히 드러낸다.
- destructive/bulk 작업은 backend preview와 settings-driven confirmation을 따른다.
- dense table은 filtering, pagination, selection state를 안정적으로 유지한다.
- 뜻을 색으로만 전하지 않는다. 달 칸, 그래프, 상태에는 글자·부호·빗금 가운데 하나를 함께 두고, 그래프마다 읽기 도구용 요약 문장과 필요한 값의 글 또는 표를 둔다.
- 자료가 없는 달은 0원이 아니다. 부분만 기록된 달과 진행월을 마감월처럼 비교하지 않는다.
- 합계와 상태는 서버 응답 값을 그대로 보인다. 화면에서 다시 집계하지 않는다.
- 추정 색과 `추정` 글자는 월말 추정과 그 가정에만 쓴다. 월말 너머의 추정, 다음 결제 예정, 시세·이자 추정은 두지 않는다.
- 시스템이 분류를 제안하거나 미리 고르지 않는다. 사람이 고른 값만 저장한다.
- 360px 너비에서도 화면 전체가 가로로 넘치지 않는다.

## Page Requirements

### 홈

- 첫 화면은 가장 최근 마감월이다. 마감월을 고를 수 있다(`?month=`).
- 들어온 돈이 약정, 보호, 조정 가능, 미정, 남은 돈으로 갈라지는 그림과, 같은 값의 모든 줄(산식과 기호 포함)을 오갈 수 있다. 수입이 없거나 음수 줄이 있으면 그림 대신 줄을 보이고 이유를 적는다.
- 모든 금액에서 산식, 포함·제외, 해당 거래가 같은 자리에서 열린다. 거래 목록은 금액과 같은 줄 조건으로 거르고 목록 합계가 같은지 밝힌다.
- 최근 12개월은 자료 없는 달을 비우고 일회성 포함·제외를 바꿀 수 있다. 같은 내용의 표가 있다.
- 진행월은 날짜별 누적(`/read/daily-flow`)과 월말 추정(`/read/month-projection`)을 구분해 보인다. 누적은 계좌 잔액이 아니라고 적는다. 추정에는 가정, 기준일, 빠진 것과 이유, 지난달 되짚기 오차가 있다. 부분 합계를 전체 추정이라고 부르지 않는다.
- 정리할 것은 종류마다 건수·금액·이유와 고칠 곳을 보이고 합치지 않는다.

### 지출 분석

- 대상 달(`?period=`)은 마감월이나 진행월이다. 진행월은 같은 경과일까지와 비교한다.
- 카테고리 → 거래처 → 거래로 좁힌다. 거래처는 카테고리 안에서만 센다. 구성(금액·비중), 6개월 중앙값 또는 직전 달과의 차이 폭포를 보인다.
- 대출을 뺀 보기, 일회성 포함·제외·일회성만 보기를 제공하고 걸리지 않는 값에는 그렇다고 적는다.
- 줄일 수 있는 돈은 보호·조정 가능·정기 지급·미정을 나눠 보이고, 조정 가능한 정기 지급마다 최근 12개월에 실제 나간 달과 합계를 보인다.
- 사후 검토할 거래(`/read/review-items`)를 올라온 이유와 함께 보인다. 위험도·우선순위·신뢰도 점수는 싣지 않는다.

### 자산·부채

- 순자산, 자산, 부채와 기간별 추이를 보인다. 스냅샷 날짜는 종류마다 따로 보인다.
- 스냅샷 두 시점 사이의 변화를 남은 돈, 대출 잔액 감소, 투자 평가 변동, 설명되지 않는 차이로 나눈다(`?start=&end=`). 보류한 값은 `계산 보류`와 이유로 보이고 화면에서 대신 계산하지 않는다. 구간 상태, 종류별 짝, 이체 목적 미정 비중을 함께 보인다.
- 현금으로 버틸 수 있는 달 = 현금성 자산 ÷ 한 달 보호 지급. 기록된 비율이며 조언이 아님을 밝힌다.
- 대출 잔액·투자·보험은 스냅샷 값이다. 투자 현재값은 출처와 시점을 적고 순자산 스냅샷에 섞지 않는다.

### 약정

- 대출, 끝이 있는 약정(할부와 종료가 정해진 정기 지급), 계속되는 약정을 다른 구역으로 나누고 구역마다 월 부담 합계와 합계에서 뺀 건수를 보인다.
- 끝이 있는 약정은 전체 기간을 달마다 한 칸으로 보인다. 연결된 거래가 있는 달, 기록 시작 전 회차, 연결된 거래가 없는 달, 아직 알 수 없는 달, 남은 기간을 구분한다. 연결된 거래가 없다는 것이 내지 않았다는 뜻은 아니며 "미납"이라는 말을 쓰지 않는다.
- 대출은 기간 칸과 마지막 스냅샷 잔액을 따로 보인다. 칸은 갚은 원금 비율이 아니다. 할부의 남은 금액은 `월 금액 × 남은 회차`라는 식과 함께만 보인다. 이자·원금 추정은 없다.
- 계속되는 약정은 남은 달을 보이지 않고 카테고리별로 월 부담과 최근 12개월을 보인다.
- 확인 필요 상태를 수와 함께 거를 수 있고, 저장은 사람이 누른 값만 한다.

### 거래 원장과 거래 편집

- 날짜별 묶음과 하루 소계, 조건 전체의 합계(서버 계산), 카테고리 칩을 보인다. 조건은 주소에 남는다.
- 여러 거래의 거래처·대분류·조정 가능성·일회성 소속을 바꾸고, 삭제·복원은 미리보기와 확인을 거친다.
- 거래 편집창은 어느 화면에서든 화면을 떠나지 않고 열린다. 거래처·카테고리·유형·메모, 조정 가능성(값과 근거), 이체 목적, 정기 지급과 일회성 소속을 고친다. 유형은 원본을 함께 보이고, 저장 전에 부호 안내와 풀리거나 새로 적용되는 연결을 보이며, 원본으로 되돌릴 수 있다. 키보드로 열고 저장하고 닫을 수 있으며 닫으면 연 버튼으로 초점이 돌아간다.

### 정리

- **지출 분류**: 조정 가능성이 미정인 지출을 금액이 큰 묶음부터 보인다. 카테고리 기본값이나 그 거래들의 값을 한 번에 정하고 되돌릴 수 있다.
- **카테고리 기본값**: 카테고리·소분류 기본값을 정하고 지운다.
- **정기 지급 묶음**: 등록, 고치기, 끝내기, 합치기, 지우기(확인 문구). 후보를 자동으로 등록하지 않는다.
- **이체 목적**: 이체를 금액 순으로 지금 목적과 근거와 함께 보이고 투자 / 저축 / 계좌 간 이동 / 카드결제대금 / 대출 원금 상환으로 정한다. 거래처·카테고리 규칙을 만들고 고치고 지우며, 규칙마다 모두 / 보낸 이체만 / 받은 이체만을 고른다. 자산·부채에서 온 구간으로 돌아갈 수 있다.
- **일회성 지출**: 묶음을 만들고 거래를 넣고 빼며, 달별로 귀속된 금액을 보인다.
- **대출 연결**: 계좌 조건(기간, 상환 방식, 월 상환액), 연결 규칙, 거래 연결과 해제, 후보 확인.
- **할부 연결**: 계획, 회차 연결, 등록하지 않기로 한 할부와 되돌리기.
- **자산 정보**: 자산의 현금성 판정과 근거. 대출 정보는 대출 연결에서 고친다.

### 자료

- **자료 현황**: 무엇이 언제까지 기록됐는지 달마다 칸으로 보이고, 빈 달·부분 달·최근 가져오기·분류 상태를 구분한다.
- **가져오기**: 파일 미리보기(추가될 거래, 건너뛸 거래와 이유)를 본 뒤 확인하고 넣는다. 최근 가져오기, 되돌리기, 초기화가 있으며 되돌리기와 초기화는 닫힌 채 시작하는 칸에서 확인 문구를 거친다.
- **데이터 사전**: 월말 추정 근거, 월별 값, 읽기 표면과 스키마를 확인한다.

### 설정

- **한도와 목표**: 한도의 단위·대상·금액·시작월은 사람이 직접 넣는다. 바꾸거나 없애면 새 시작월의 기록이 더해지고 이전 기록은 남는다. 마감된 달의 실적하고만 비교하며 진행월·부분월·미설정은 이유로 적는다. 초과·미만은 문장으로 구분한다.
- **들어올 돈**: 급여 기대값. 최근에 실제로 들어온 달을 함께 보인다.
- **규칙**: 거래처 정규화와 대출 연결 규칙, 기존 거래에 적용. 조정 가능성과 정기 지급은 정리에서 정한다.
- **분석 기준**: 바꿀 수 있는 값과 기본값을 함께 보이고 바뀐 것만 저장한다. 저장만 하고 아직 계산에 쓰지 않는 값은 따로 둔다.
- **투자 출처**: 증권사별 출처를 미리보기 뒤 확인하고 바꾼다. 현재값의 조회 시점, 환율, 대체 사유를 보인다.

### 드물게 나가는 지출과 한도 대비 (T062)

자료가 완전한 12개월에서 양수 순지출 월이 1~2개인 유효 대분류·소분류 쌍과 사람이 등록한 연간 약정을 보인다. 12개월 순액과 월 환산은 참고값이며 지출 합계에 더하지 않는다고 적는다. 사람이 등록한 연간 약정이면 그렇다고 적고, 기록된 달을 칸으로 보인다. 판정과 금액은 `/read/spending-reference` 응답 그대로다. 환불로 순액이 0이나 음수여도 줄이 남으면 그대로 보인다.

## API Dependency Shape

### Read APIs

- transactions list (줄 필터 `flow_row`, `payment_form`, `adjustability`, 조건 전체 요약 `include_summary`), filter options
- read surface `/read/commitments`(`include_history`), `/read/daily-flow`, `/read/month-projection`, `/read/review-items`, `/read/spending-reference`, `/read/hygiene-summary`, `/read/data-status`; nature axes `/nature/*`; transfer purpose per transaction
- asset snapshots, net worth history, investments, loans, profile
- net worth reconciliation `/metrics/net-worth/intervals`, `/metrics/net-worth/reconciliation`, `/metrics/net-worth/emergency-fund`; transfer purposes `/transfer-purposes/transactions`, `/transfer-purposes/rules` (T061)
- metric contract `/metrics/monthly-flow`, `/metrics/spend-cube`, `/metrics/comparison/*`
- settings defaults/saved/effective
- upload logs and schema/canonical reference
- runtime config (API base URL only, never a secret) from `window.__MY_LEDGE_RUNTIME_CONFIG__`
- login cookie for auth; a 401 returns to the login screen

### Write APIs

- transaction update/delete/restore/bulk update
- category adjustability defaults, recurring commitment bundles, transaction-level adjustability, transaction transfer purpose (T059)
- transfer purpose rules create/update/delete (T061)
- bulk delete/restore preview and execute
- loan transaction link/unlink
- installment plan and link management
- asset metadata and loan metadata update
- rule create/update/delete/apply
- settings update
- upload and data reset

## Source Of Truth Hierarchy

프론트엔드 현재 기준 문서는 아래 순서를 따른다.

1. 실제 frontend source: `frontend/src/**`
2. route and page composition: `docs/frontend/page-wireframes.md`
3. component inventory: `docs/frontend/components-and-design-token-inventory.md`
4. token contract: `docs/frontend-design-tokens.md`
5. remake design package: `docs/frontend-remake/**`
6. this functional requirements file

`docs/archive/frontend/` 아래 문서는 historical record이며 현재 기준이 아니다.
