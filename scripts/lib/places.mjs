// 구글 Places API (New) 로 가게의 영업 상태(폐점 여부)를 확인하는 공용 함수들
//
// check-closed.mjs 와 add-shop.mjs 가 함께 쓴다.
// API 키는 osaka-ramen 폴더의 .env 파일에 GOOGLE_MAPS_API_KEY=... 로 적어 둔다 (.env 는 git 에 올라가지 않음).

import { existsSync, readFileSync, writeFileSync } from 'node:fs'

export const RAMEN_JSON = 'src/data/ramen.json'

// 사이트 지도에서 고를 수 있는 10개 구 (src/data/wards.ts 의 id 와 같아야 함)
export const WARDS = {
  chuo: { ko: '주오구', ja: '中央区' },
  kita: { ko: '기타구', ja: '北区' },
  naniwa: { ko: '나니와구', ja: '浪速区' },
  tennoji: { ko: '텐노지구', ja: '天王寺区' },
  fukushima: { ko: '후쿠시마구', ja: '福島区' },
  yodogawa: { ko: '요도가와구', ja: '淀川区' },
  nishi: { ko: '니시구', ja: '西区' },
  abeno: { ko: '아베노구', ja: '阿倍野区' },
  miyakojima: { ko: '미야코지마구', ja: '都島区' },
  joto: { ko: '조토구', ja: '城東区' },
}

export const STATUS_LABELS = {
  OPERATIONAL: '영업 중',
  CLOSED_TEMPORARILY: '임시 휴업',
  CLOSED_PERMANENTLY: '폐점',
}

/** 주소에서 오사카시의 구 이름을 찾아 사이트의 구 id 로 바꾼다. 10개 구 밖이면 null. */
export function wardFromAddress(address = '') {
  const match = address.match(/大阪市\s*([^\s区]+?区)/)
  if (!match) return null
  const found = Object.entries(WARDS).find(([, ward]) => ward.ja === match[1])
  return found ? found[0] : null
}

/** 주소에서 '○○区' 부분만 (안내 문구용) */
export function wardNameFromAddress(address = '') {
  return address.match(/大阪市\s*([^\s区]+?区)/)?.[1] ?? null
}

/** 구글 지도 주소에 들어 있는 place id (query_place_id=...) */
export function placeIdFromUrl(url) {
  if (!url) return null
  try {
    return new URL(url).searchParams.get('query_place_id')
  } catch {
    return null
  }
}

/** 구글 지도 주소에서 가게 이름을 꺼낸다 (/place/이름/... 또는 ?q=, ?query=) */
export function nameFromMapsUrl(url) {
  try {
    const parsed = new URL(url)
    const place = parsed.pathname.match(/\/place\/([^/]+)/)
    if (place) return decodeURIComponent(place[1]).replace(/\+/g, ' ')
    return parsed.searchParams.get('query') || parsed.searchParams.get('q') || null
  } catch {
    return null
  }
}

/** 사이트 카드의 '구글 지도' 버튼이 여는 주소 (기존 데이터와 같은 모양) */
export function buildMapUrl(nameJa, placeId) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(nameJa)}&query_place_id=${placeId}`
}

export function loadApiKey() {
  if (process.env.GOOGLE_MAPS_API_KEY) return process.env.GOOGLE_MAPS_API_KEY.trim()
  if (existsSync('.env')) {
    for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
      const match = line.match(/^\s*GOOGLE_MAPS_API_KEY\s*=\s*["']?([^"'\s#]+)/)
      if (match) return match[1]
    }
  }
  console.error('\n구글 API 키가 없습니다.')
  console.error('osaka-ramen 폴더에 .env 파일을 만들고 아래 한 줄을 적어 주세요. (.env.example 참고)')
  console.error('  GOOGLE_MAPS_API_KEY=여기에_발급받은_키')
  process.exit(1)
}

export function readShops() {
  return JSON.parse(readFileSync(RAMEN_JSON, 'utf8'))
}

export function writeShops(shops) {
  writeFileSync(RAMEN_JSON, JSON.stringify(shops, null, 2) + '\n')
}

export function today() {
  return new Date().toISOString().slice(0, 10)
}

/** API 가 거절했을 때 사람이 읽을 수 있는 이유를 붙여서 던진다 */
export class PlacesError extends Error {
  constructor(status, body) {
    const reason = body?.error?.status ?? ''
    let message = body?.error?.message ?? `HTTP ${status}`
    if (status === 429 || reason === 'RESOURCE_EXHAUSTED') message = '오늘 쓸 수 있는 무료 요청 수를 다 썼습니다. 내일 같은 명령을 다시 실행하면 이어서 진행합니다.'
    else if (status === 403 || reason === 'PERMISSION_DENIED') message = `API 키가 거절되었습니다. 키가 맞는지, 구글 클라우드에서 "Places API (New)" 가 켜져 있는지 확인해 주세요. (${message})`
    else if (status === 400 && /API key/i.test(message)) message = `API 키가 올바르지 않습니다. .env 의 키를 다시 확인해 주세요. (${message})`
    super(message)
    this.status = status
    this.reason = reason
    this.fatal = status === 429 || status === 403 || reason === 'RESOURCE_EXHAUSTED' || reason === 'PERMISSION_DENIED' || (status === 400 && /API key/i.test(message))
  }
}

const BASE_FIELDS = ['id', 'displayName', 'businessStatus', 'formattedAddress', 'googleMapsUri']
const RATING_FIELDS = ['rating', 'userRatingCount']

async function call(url, apiKey, fieldMask, init = {}) {
  const response = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': fieldMask, ...init.headers },
  })
  const body = await response.json().catch(() => ({}))
  if (response.status === 404) return null
  if (!response.ok) throw new PlacesError(response.status, body)
  return body
}

function simplify(place) {
  if (!place) return null
  return {
    placeId: place.id,
    name: place.displayName?.text ?? '',
    address: place.formattedAddress ?? '',
    // 구글이 영업 상태를 주지 않으면 영업 중으로 본다
    businessStatus: place.businessStatus ?? 'OPERATIONAL',
    googleMapsUri: place.googleMapsUri ?? '',
    rating: place.rating,
    reviewCount: place.userRatingCount,
  }
}

/** place id 로 가게 1곳 조회. 구글에서 사라진 id 면 null. */
export async function getPlace(apiKey, placeId, { ratings = false } = {}) {
  const fields = [...BASE_FIELDS, ...(ratings ? RATING_FIELDS : [])].join(',')
  const place = await call(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=ja`, apiKey, fields)
  return simplify(place)
}

/** 이름으로 오사카 시내에서 검색해 가장 잘 맞는 1곳. 없으면 null. */
export async function searchPlace(apiKey, query, { ratings = false } = {}) {
  const fields = [...BASE_FIELDS, ...(ratings ? RATING_FIELDS : [])].map((field) => `places.${field}`).join(',')
  const body = await call('https://places.googleapis.com/v1/places:searchText', apiKey, fields, {
    method: 'POST',
    body: JSON.stringify({
      textQuery: query,
      languageCode: 'ja',
      regionCode: 'JP',
      // 오사카 시내를 우선해서 찾는다
      locationBias: { circle: { center: { latitude: 34.6937, longitude: 135.5023 }, radius: 15000 } },
    }),
  })
  return simplify(body?.places?.[0])
}
