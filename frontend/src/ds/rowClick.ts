import type { MouseEvent } from 'react'

const INTERACTIVE = 'a,button,input,select,textarea,label,summary,[role="checkbox"]'

/** 줄 어디를 눌러도 이름 단추와 같은 일을 하게 한다. 줄 안의 다른 조작과 글자 선택은 건드리지 않는다. */
export function rowClick(action: () => void) {
  return (event: MouseEvent<HTMLElement>) => {
    if (!(event.target instanceof Element) || event.target.closest(INTERACTIVE)) return
    // 줄 안에서 연 창과 목록은 화면 다른 곳에 그려져도 눌림이 줄까지 올라온다.
    if (!event.currentTarget.contains(event.target)) return
    if (window.getSelection()?.toString()) return
    action()
  }
}
