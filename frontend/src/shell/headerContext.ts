import { createContext } from 'react'
import type { ReactNode } from 'react'

/** 페이지 제목 줄 오른쪽에 공통으로 붙는 자료 기준일. AppShell이 채운다. */
export const HeaderStatusContext = createContext<ReactNode>(null)

/** 하위 화면이 있는 메뉴 안에서는 PageHeader가 h2가 된다. */
export const InSectionContext = createContext(false)
