import {
  Baby, Banknote, Bus, Car, CircleHelp, Coffee, Dumbbell, Gift, GraduationCap, HeartPulse, House, Landmark, Leaf, PawPrint,
  Plane, Receipt, Repeat, Shield, ShoppingBag, Smartphone, Sparkles, Tag, Ticket, Utensils, Wallet, Wine, type LucideIcon,
} from 'lucide-react'

// 앞에 있는 규칙이 먼저 맞는다. 아이콘은 장식이며 이름을 대신하지 않는다.
const RULES: Array<[RegExp, LucideIcon]> = [
  [/미분류/, CircleHelp],
  [/카페|간식|커피/, Coffee],
  [/식비|식사|음식|외식|마트/, Utensils],
  [/술|유흥/, Wine],
  [/통신|휴대폰|인터넷/, Smartphone],
  [/구독|멤버십/, Repeat],
  [/여행|숙박|항공/, Plane],
  [/자동차|차량|주유/, Car],
  [/교통|택시|버스/, Bus],
  [/의료|건강|병원/, HeartPulse],
  [/보험/, Shield],
  [/뷰티|미용/, Sparkles],
  [/쇼핑|패션|의류/, ShoppingBag],
  [/주거|주택|월세|관리비/, House],
  [/대출|금융|이자/, Landmark],
  [/세금|공과금/, Receipt],
  [/교육|학습|강습/, GraduationCap],
  [/자녀|육아/, Baby],
  [/반려/, PawPrint],
  [/경조|선물|기부/, Gift],
  [/운동/, Dumbbell],
  [/문화|여가|공연/, Ticket],
  [/생활/, Leaf],
  [/급여|수입|용돈|상여/, Banknote],
  [/이체|저축|투자/, Wallet],
]

export function categoryIcon(name: string | null | undefined): LucideIcon {
  if (!name) return Tag
  return RULES.find(([pattern]) => pattern.test(name))?.[1] ?? Tag
}
