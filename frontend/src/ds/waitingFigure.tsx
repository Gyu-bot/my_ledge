import type { Figure } from './layout'
import { Skeleton } from './Skeleton'

/** 값이 들어올 자리. 숫자와 같은 높이를 잡아, 자료가 없다는 말을 먼저 보이지 않는다. */
export const WAITING_FIGURE: Pick<Figure, 'value' | 'note'> = {
  value: <span className="inline-block align-middle"><Skeleton className="h-5 w-24 md:h-7 md:w-32" /></span>,
  note: <span className="inline-block align-middle"><Skeleton className="h-3 w-28" /></span>,
}
