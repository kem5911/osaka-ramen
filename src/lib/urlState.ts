/**
 * 주소창(쿼리 문자열) ↔ 화면 상태 변환.
 *
 *   /                          소개 화면
 *   /?ward=kita                기타구 TOP 10
 *   /?view=all                 전체 라멘
 *   /?view=favorites           찜한 맛집
 *   &broth=shoyu&spice=2&sort=reviews   필터 (기본값이면 생략)
 *
 * 주소를 공유하면 같은 화면이 열리고, 브라우저 뒤로가기/앞으로가기로 이전 화면을 오갈 수 있다.
 * 잘못된 값은 조용히 무시하고 기본값을 쓴다.
 */
import { CORE_WARDS } from '../data/wards'
import { DEFAULT_FILTERS } from './ramenRepository'
import type { Broth, RamenFilters } from '../types/ramen'

export type View = 'intro' | 'ranking' | 'all' | 'favorites'

export interface UrlState {
  view: View
  ward: string | null
  filters: RamenFilters
}

const BROTHS: Broth[] = ['tonkotsu', 'shoyu', 'miso', 'shio', 'spicy']
const SPICES = ['0', '1', '2', '3'] as const
const SORTS = ['rating', 'reviews'] as const

export function parseUrlState(search: string): UrlState {
  const params = new URLSearchParams(search)
  const filters: RamenFilters = { ...DEFAULT_FILTERS }
  const broth = params.get('broth')
  if (broth && (BROTHS as string[]).includes(broth)) filters.broth = broth as Broth
  const spice = params.get('spice')
  if (spice && (SPICES as readonly string[]).includes(spice)) filters.spice = spice as RamenFilters['spice']
  const sort = params.get('sort')
  if (sort && (SORTS as readonly string[]).includes(sort)) filters.sort = sort as RamenFilters['sort']

  const ward = params.get('ward')
  if (ward && CORE_WARDS.some((w) => w.id === ward)) return { view: 'ranking', ward, filters }
  const view = params.get('view')
  if (view === 'all' || view === 'favorites') return { view, ward: null, filters }
  return { view: 'intro', ward: null, filters }
}

export function buildUrlSearch({ view, ward, filters }: UrlState): string {
  const params = new URLSearchParams()
  if (view === 'ranking' && ward) params.set('ward', ward)
  else if (view === 'all' || view === 'favorites') params.set('view', view)
  if (filters.broth !== DEFAULT_FILTERS.broth) params.set('broth', filters.broth)
  if (filters.spice !== DEFAULT_FILTERS.spice) params.set('spice', filters.spice)
  if (filters.sort !== DEFAULT_FILTERS.sort) params.set('sort', filters.sort)
  const text = params.toString()
  return text ? `?${text}` : ''
}
