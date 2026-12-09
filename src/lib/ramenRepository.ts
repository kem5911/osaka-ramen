import { collection, onSnapshot } from 'firebase/firestore'
import { db } from '../firebase'
import type { Broth, RamenFilters, RamenShop, RamenSort } from '../types/ramen'
import localData from '../data/ramen.json'

export const BROTH_LABELS: Record<Broth, string> = {
  tonkotsu: '돈코츠',
  shoyu: '쇼유',
  miso: '미소',
  shio: '시오',
  spicy: '매운맛',
}

export const DEFAULT_FILTERS: RamenFilters = {
  broth: 'all',
  spice: 'all',
  sort: 'rating',
}

function byRating(a: RamenShop, b: RamenShop): number {
  return b.rating - a.rating || (b.reviewCount || 0) - (a.reviewCount || 0)
}

function sortRamens(items: RamenShop[], sort: RamenSort): RamenShop[] {
  const copy = [...items]
  switch (sort) {
    case 'reviews': return copy.sort((a, b) => (b.reviewCount || 0) - (a.reviewCount || 0) || byRating(a, b))
    case 'rating': default: return copy.sort(byRating)
  }
}

// 구글 지도에서 폐점으로 확인된 가게는 목록·랭킹·검색 어디에도 보여 주지 않는다 (scripts/check-closed.mjs 가 표시)
export function isOpenShop(shop: RamenShop): boolean {
  return shop.businessStatus !== 'CLOSED_PERMANENTLY'
}

// ⭐ 파이어베이스 DB가 변할 때마다 즉시 화면을 새로고침 해주는 실시간 감지 함수
export function subscribeToRamens(
  callback: (shops: RamenShop[]) => void,
  onError?: (error: Error) => void,
) {
  return onSnapshot(
    collection(db, 'ramen_shops'),
    (snapshot) => {
      // 오프라인이면 Firestore 가 서버 대신 빈 캐시로 응답하는데, 이것은 '가게 0곳'이 아니라 '아직 못 받음'으로 본다
      if (snapshot.empty && snapshot.metadata.fromCache) return
      const shops = snapshot.docs.map(doc => doc.data() as RamenShop).filter(isOpenShop)
      callback(shops.sort(byRating))
    },
    (error) => {
      console.error('Firestore 구독 실패:', error)
      onError?.(error)
    },
  )
}

// Firestore 에 연결하지 못할 때 대신 보여 줄, 저장소에 함께 들어 있는 가게 데이터 (seed.mjs 가 올리는 것과 같은 원본)
export function getLocalRamens(): RamenShop[] {
  return (localData as RamenShop[]).filter(isOpenShop).map(({ price: _unused, ...shop }: RamenShop & { price?: number }) => shop).sort(byRating)
}

// 이 시간 안에 Firestore 응답이 없으면 저장된 데이터로 먼저 화면을 띄운다
export const LIVE_TIMEOUT_MS = 6000

export function filterRamens(items: RamenShop[], filters: RamenFilters): RamenShop[] {
  const filtered = items.filter((shop) => {
    if (filters.broth !== 'all' && shop.broth !== filters.broth) return false
    if (filters.spice !== 'all' && shop.spice !== Number(filters.spice)) return false
    return true
  })
  return sortRamens(filtered, filters.sort)
}

export const RANK_LIMIT = 10

// 한 구의 가게들 중 평점 상위 10곳만 남깁니다
export function topRanked(items: RamenShop[], limit = RANK_LIMIT): RamenShop[] {
  return [...items].sort(byRating).slice(0, limit)
}
