import { createBrowserRouter, Navigate } from 'react-router-dom'
import { AppShell } from './shell/AppShell'
import { LegacyDataRedirect } from './shell/LegacyDataRedirect'
import { LegacySpendingRedirect } from './shell/LegacySpendingRedirect'
import { LEGACY_REDIRECTS } from './shell/legacyRoutes'
import { SECTIONS } from './shell/navigation'
import { SectionLayout } from './shell/SectionLayout'
import { MonthClosePage } from './features/monthclose/MonthClosePage'
import { SpendingAnalysisPage } from './features/spending-analysis/SpendingAnalysisPage'
import { NetWorthPage } from './features/networth/NetWorthPage'
import { CommitmentsPage } from './features/commitments/CommitmentsPage'
import { ClassificationPage } from './features/workbench/ClassificationPage'
import { DataStatusPage } from './features/workbench/DataStatusPage'
import { CategoryDefaultsPage, RecurringCommitmentsPage } from './features/workbench/NatureSettingsPages'
import { TransferPurposePage } from './features/workbench/TransferPurposePage'
import { OneOffEventsPage } from './features/one-off/OneOffEventsPage'
import { TransactionsPage } from './features/data/TransactionsPage'
import { LoansPage } from './features/data/LoansPage'
import { InstallmentsPage } from './features/data/InstallmentsPage'
import { AssetMetaPage } from './features/data/AssetMetaPage'
import { RulesPage } from './features/data/RulesPage'
import { SettingsPage } from './features/data/SettingsPage'
import { ImportPage } from './features/data/ImportPage'
import { ReferencePage } from './features/data/ReferencePage'

// IA — Implentation-plan.md 3.1. 메뉴는 여덟 개(홈·지출 분석·자산·부채·약정·거래 원장·정리·자료·설정)이고,
// 정리·자료·설정만 하위 화면을 가진다 (T087). 예전 주소는 shell/legacyRoutes.ts 한 표에서 넘긴다.

export const routes = [
  {
    path: '/',
    element: <AppShell />,
    children: [
      { index: true, element: <MonthClosePage /> },
      { path: 'analysis', element: <SpendingAnalysisPage /> },
      { path: 'commitments', element: <CommitmentsPage /> },
      { path: 'net-worth', element: <NetWorthPage /> },
      { path: 'ledger', element: <TransactionsPage /> },
      { path: 'cleanup', element: <SectionLayout section={SECTIONS.cleanup} />, children: [
        { index: true, element: <Navigate to="/cleanup/inbox" replace /> },
        { path: 'inbox', element: <ClassificationPage /> },
        { path: 'defaults', element: <CategoryDefaultsPage /> },
        { path: 'recurring', element: <RecurringCommitmentsPage /> },
        { path: 'transfers', element: <TransferPurposePage /> },
        { path: 'one-off', element: <OneOffEventsPage /> },
        { path: 'loans', element: <LoansPage /> },
        { path: 'installments', element: <InstallmentsPage /> },
        { path: 'assets', element: <AssetMetaPage /> },
      ] },
      { path: 'records', element: <SectionLayout section={SECTIONS.records} />, children: [
        { index: true, element: <Navigate to="/records/status" replace /> },
        { path: 'status', element: <DataStatusPage /> },
        { path: 'import', element: <ImportPage /> },
        { path: 'reference', element: <ReferencePage /> },
      ] },
      { path: 'settings', element: <SectionLayout section={SECTIONS.settings} />, children: [
        { index: true, element: <Navigate to="/settings/limits" replace /> },
        { path: 'limits', element: <SettingsPage view="limits" /> },
        { path: 'income', element: <SettingsPage view="income" /> },
        { path: 'rules', element: <RulesPage /> },
        { path: 'basis', element: <SettingsPage view="basis" /> },
        { path: 'investments', element: <SettingsPage view="investments" /> },
      ] },
    ],
  },
  // 예전 /spending?lens=… 는 탭에 따라 나뉜다 (shell/LegacySpendingRedirect.tsx)
  { path: '/spending', element: <LegacySpendingRedirect /> },
  ...LEGACY_REDIRECTS.map(({ from, to }) => ({ path: from, element: <Navigate to={to} replace /> })),
  { path: '/data', element: <LegacyDataRedirect /> },
  { path: '/data/:view', element: <LegacyDataRedirect /> },
  { path: '*', element: <Navigate to="/" replace /> },
]

export const router = createBrowserRouter(routes)
