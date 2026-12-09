import { afterEach, beforeAll, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { RamenShop } from '../src/types/ramen'

// Firestore 대신 테스트가 직접 데이터를 밀어 넣는다
let pushShops: (shops: RamenShop[]) => void = () => {}
let failLive: () => void = () => {}
let pushOfflineCache: () => void = () => {}
vi.mock('../src/firebase', () => ({ db: {} }))
vi.mock('firebase/firestore', () => ({
  collection: () => ({}),
  onSnapshot: (_ref: unknown, onNext: (snapshot: { empty: boolean, metadata: { fromCache: boolean }, docs: { data: () => RamenShop }[] }) => void, onError: (error: Error) => void) => {
    pushShops = (shops) => onNext({ empty: shops.length === 0, metadata: { fromCache: false }, docs: shops.map((shop) => ({ data: () => shop })) })
    failLive = () => onError(new Error('permission-denied'))
    pushOfflineCache = () => onNext({ empty: true, metadata: { fromCache: true }, docs: [] })
    return () => {}
  },
}))

import App from '../src/App'
import { setWardAndFilters } from '../src/state/useRamenState'
import { buildUrlSearch, parseUrlState } from '../src/lib/urlState'
import { DEFAULT_FILTERS, filterRamens, getLocalRamens, LIVE_TIMEOUT_MS, topRanked } from '../src/lib/ramenRepository'

function shop(ward: string, n: number, rating: number, extra: Partial<RamenShop> = {}): RamenShop {
  return { id: `${ward}-${n}`, ward, nameKo: `${ward} 가게 ${n}`, nameJa: `店${n}`, rating, reviewCount: 100 + n, spice: 0, broth: 'shoyu', description: '설명', thumbnail: '', specialty: '대표 메뉴', ...extra }
}
// 주오구 12곳 (4.9, 4.8, ... 3.8), 기타구 2곳
const chuo = Array.from({ length: 12 }, (_, i) => shop('chuo', i + 1, Number((4.9 - i * 0.1).toFixed(1))))
const kita = [shop('kita', 1, 4.2), shop('kita', 2, 4.6)]

afterEach(() => {
  cleanup()
  // 주소와 상태 스토어는 테스트 사이에 남으므로 처음 상태로 되돌린다
  window.history.replaceState(null, '', '/')
  setWardAndFilters(null, { ...DEFAULT_FILTERS })
})

beforeAll(() => {
  Element.prototype.scrollTo = vi.fn()
  Element.prototype.scrollIntoView = vi.fn()
  window.scrollTo = vi.fn()
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({ matches: false, media: query }))
  window.localStorage.clear()
})

test('topRanked keeps the ten best by rating, review count breaks ties', () => {
  const top = topRanked(chuo)
  expect(top).toHaveLength(10)
  expect(top[0].id).toBe('chuo-1')
  expect(top.at(-1)?.id).toBe('chuo-10')
  const tie = topRanked([shop('kita', 1, 4.5, { reviewCount: 10 }), shop('kita', 2, 4.5, { reviewCount: 900 })])
  expect(tie[0].id).toBe('kita-2')
  expect(filterRamens(chuo, { ...DEFAULT_FILTERS, sort: 'reviews' })[0].id).toBe('chuo-12')
})

test('ward ranking shows the top 10 and re-ranks live when a rating changes in the database', () => {
  render(<App />)
  act(() => pushShops([...chuo, ...kita]))

  fireEvent.click(screen.getByRole('button', { name: '주오구 라멘집 TOP 10 보기' }))
  expect(screen.getByRole('heading', { name: '주오구의 맛있는 순위' })).toBeTruthy()
  expect(screen.getByText('지역별 TOP 10', { exact: false })).toBeTruthy()
  // 12곳 중 10곳만, 한 페이지에 5곳씩
  expect(screen.getAllByRole('article')).toHaveLength(5)
  expect(screen.getAllByRole('article')[0].textContent).toContain('chuo 가게 1')
  fireEvent.click(screen.getByRole('button', { name: '2' }))
  expect(screen.getAllByRole('article')).toHaveLength(5)
  expect(screen.getAllByRole('article').at(-1)?.textContent).toContain('chuo 가게 10')
  expect(screen.queryByText('chuo 가게 11')).toBeNull()

  // DB 에서 11위 가게의 평점이 5.0 으로 오르면 1위로 진입하고 10위 가게는 밀려난다
  act(() => pushShops([...chuo.map((s) => (s.id === 'chuo-11' ? { ...s, rating: 5 } : s)), ...kita]))
  fireEvent.click(screen.getByRole('button', { name: '1' }))
  const first = screen.getAllByRole('article')[0]
  expect(first.textContent).toContain('chuo 가게 11')
  expect(first.textContent).toContain('01')
  fireEvent.click(screen.getByRole('button', { name: '2' }))
  expect(screen.queryByText('chuo 가게 10')).toBeNull()
  expect(screen.getAllByRole('article').at(-1)?.textContent).toContain('chuo 가게 9')

  // 리뷰 많은순으로 정렬해도 순위 번호는 평점 기준 그대로 (리뷰가 가장 많은 건 10위 가게)
  fireEvent.change(screen.getByRole('combobox', { name: '정렬 기준' }), { target: { value: 'reviews' } })
  const mostReviewed = screen.getAllByRole('article')[0]
  expect(mostReviewed.textContent).toContain('chuo 가게 11')
  expect(mostReviewed.textContent).not.toContain('¥')

  // 다른 구는 그 구의 가게만
  fireEvent.click(screen.getByRole('button', { name: '기타구 라멘집 TOP 10 보기' }))
  expect(screen.getAllByRole('article')).toHaveLength(2)
})

test('search finds a ramen shop by Korean or Japanese name and jumps to its card', () => {
  render(<App />)
  act(() => pushShops([...chuo, ...kita, shop('kita', 3, 3.1, { nameKo: '라멘 야시치', nameJa: 'らーめん弥七' })]))
  const box = screen.getByRole('combobox', { name: '지역·라멘집 검색 (한국어 또는 일본어)' })

  // 일본어 이름으로 검색 → 그 가게가 있는 구 랭킹으로 이동하고 카드가 강조된다
  fireEvent.change(box, { target: { value: '弥七' } })
  fireEvent.click(screen.getByRole('option', { name: /라멘 야시치/ }))
  expect(screen.getByRole('heading', { name: '기타구의 맛있는 순위' })).toBeTruthy()
  const card = screen.getAllByRole('article').find((el) => el.textContent?.includes('라멘 야시치'))
  expect(card?.className).toContain('is-searched')

  // TOP 10 안에 있지만 2페이지에 있는 가게(7위) → 2페이지로 이동
  fireEvent.change(box, { target: { value: 'chuo 가게 7' } })
  fireEvent.click(screen.getByRole('option', { name: /chuo 가게 7/ }))
  expect(screen.getByRole('heading', { name: '주오구의 맛있는 순위' })).toBeTruthy()
  expect(screen.getAllByRole('article').some((el) => el.textContent?.includes('chuo 가게 7'))).toBe(true)

  // TOP 10 밖(12위) 가게 → 전체 목록에서 보여 준다
  fireEvent.change(box, { target: { value: 'chuo 가게 12' } })
  fireEvent.click(screen.getByRole('option', { name: /chuo 가게 12/ }))
  expect(screen.getByRole('heading', { name: '오사카, 모든 라멘집' })).toBeTruthy()
  expect(screen.getAllByRole('article').some((el) => el.textContent?.includes('chuo 가게 12'))).toBe(true)

  // 구 이름 검색은 그대로 동작
  fireEvent.change(box, { target: { value: '北区' } })
  fireEvent.click(screen.getByRole('option', { name: /기타구/ }))
  expect(screen.getByRole('heading', { name: '기타구의 맛있는 순위' })).toBeTruthy()
})


test('shows the saved ramen.json data when Firestore fails, then switches to live data once it connects', () => {
  render(<App />)
  act(() => failLive())
  expect(screen.getByRole('status').textContent).toContain('저장된 데이터')
  fireEvent.click(screen.getByRole('button', { name: '전체 라멘' }))
  expect(screen.getByText(`${getLocalRamens().length}곳`, { exact: false })).toBeTruthy()
  expect(screen.getAllByRole('article')[0].textContent).toContain(getLocalRamens()[0].nameKo)

  act(() => pushShops([...chuo, ...kita]))
  expect(screen.queryByRole('status')).toBeNull()
  expect(screen.getAllByRole('article')[0].textContent).toContain('chuo 가게 1')
})

test('shows the saved data if Firestore does not answer in time', () => {
  vi.useFakeTimers()
  try {
    render(<App />)
    // 오프라인일 때 Firestore 가 보내는 빈 캐시 응답은 무시하고 계속 기다린다
    act(() => pushOfflineCache())
    expect(screen.getByText('파이어베이스와 실시간 연결 중', { exact: false })).toBeTruthy()
    act(() => { vi.advanceTimersByTime(LIVE_TIMEOUT_MS) })
    expect(screen.getByRole('status').textContent).toContain('저장된 데이터')
  } finally {
    vi.useRealTimers()
  }
})

test('saved data has no price field and is sorted by rating', () => {
  const local = getLocalRamens()
  expect(local.length).toBeGreaterThan(0)
  expect(local.every((shop) => !('price' in shop))).toBe(true)
  expect(local.every((shop, i) => i === 0 || local[i - 1].rating >= shop.rating)).toBe(true)
})


test('address bar keeps the ward and filters, and back/forward restore earlier screens', () => {
  render(<App />)
  act(() => pushShops([...chuo, ...kita]))
  expect(window.location.search).toBe('')

  fireEvent.click(screen.getByRole('button', { name: '주오구 라멘집 TOP 10 보기' }))
  expect(window.location.search).toBe('?ward=chuo')
  const historyLength = window.history.length
  // 필터만 바꾸면 방문 기록을 쌓지 않고 주소만 바뀐다
  fireEvent.change(screen.getByRole('combobox', { name: '정렬 기준' }), { target: { value: 'reviews' } })
  expect(window.location.search).toBe('?ward=chuo&sort=reviews')
  expect(window.history.length).toBe(historyLength)

  fireEvent.click(screen.getByRole('button', { name: '기타구 라멘집 TOP 10 보기' }))
  expect(window.location.search).toBe('?ward=kita&sort=reviews')

  // 뒤로가기: 주소를 이전 것으로 돌리고 popstate 를 보낸다 (jsdom 은 history.back 으로 화면을 안 바꾼다)
  act(() => {
    window.history.replaceState(null, '', '/?ward=chuo&sort=reviews')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  expect(screen.getByRole('heading', { name: '주오구의 맛있는 순위' })).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: '찜한 맛집 0' }))
  expect(window.location.search).toBe('?view=favorites&sort=reviews')
})

test('opening a shared link shows that ward with its filters', () => {
  window.history.replaceState(null, '', '/?ward=kita&sort=reviews')
  render(<App />)
  act(() => pushShops([...chuo, ...kita]))
  expect(screen.getByRole('heading', { name: '기타구의 맛있는 순위' })).toBeTruthy()
  expect((screen.getByRole('combobox', { name: '정렬 기준' }) as HTMLSelectElement).value).toBe('reviews')
  expect(screen.getAllByRole('article')).toHaveLength(2)
})

test('url state ignores unknown values', () => {
  expect(parseUrlState('?ward=nowhere&broth=pizza&spice=9&sort=x')).toEqual({ view: 'intro', ward: null, filters: DEFAULT_FILTERS })
  expect(parseUrlState('?view=all&broth=miso')).toEqual({ view: 'all', ward: null, filters: { ...DEFAULT_FILTERS, broth: 'miso' } })
  expect(buildUrlSearch({ view: 'intro', ward: null, filters: DEFAULT_FILTERS })).toBe('')
  expect(buildUrlSearch(parseUrlState('?ward=joto&spice=2'))).toBe('?ward=joto&spice=2')
})

test('permanently closed shops are hidden and temporarily closed ones are marked', () => {
  render(<App />)
  act(() => pushShops([
    ...kita,
    shop('kita', 3, 4.9, { nameKo: '폐점한 가게', businessStatus: 'CLOSED_PERMANENTLY' }),
    shop('kita', 4, 4.8, { nameKo: '쉬는 가게', businessStatus: 'CLOSED_TEMPORARILY' }),
  ]))
  fireEvent.click(screen.getByRole('button', { name: '기타구 라멘집 TOP 10 보기' }))
  expect(screen.queryByText('폐점한 가게')).toBeNull()
  const cards = screen.getAllByRole('article')
  expect(cards).toHaveLength(3)
  expect(cards[0].textContent).toContain('쉬는 가게')
  expect(cards[0].textContent).toContain('임시 휴업')
  expect(getLocalRamens().some((s) => s.businessStatus === 'CLOSED_PERMANENTLY')).toBe(false)
})
