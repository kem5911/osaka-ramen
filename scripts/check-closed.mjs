// ramen.json 의 가게들이 지금도 영업 중인지 구글 지도에서 확인하는 스크립트
//
//   node scripts/check-closed.mjs             최근 7일 안에 확인하지 않은 가게만 확인
//   node scripts/check-closed.mjs --all       모든 가게를 다시 확인
//   node scripts/check-closed.mjs --ratings   평점·리뷰 수도 구글 지도 값으로 갱신
//
// 결과는 ramen.json 의 businessStatus(영업 상태), placeId, checkedAt(확인한 날)에 저장된다.
// 폐점(CLOSED_PERMANENTLY)으로 나온 가게는 사이트에서 자동으로 숨겨진다.
// 확인이 끝나면 node scripts/seed.mjs 로 Firestore 에 올려야 사이트에 반영된다.
// osaka-ramen 폴더에서 실행해야 합니다.

import { getPlace, loadApiKey, placeIdFromUrl, readShops, searchPlace, STATUS_LABELS, today, wardFromAddress, WARDS, writeShops, buildMapUrl } from './lib/places.mjs'

const RECHECK_DAYS = 7

const args = process.argv.slice(2)
const all = args.includes('--all')
const ratings = args.includes('--ratings')

const apiKey = loadApiKey()
const shops = readShops()

const recentlyChecked = (shop) => {
  if (all || !shop.checkedAt) return false
  return Date.now() - new Date(shop.checkedAt).getTime() < RECHECK_DAYS * 24 * 60 * 60 * 1000
}
const targets = shops.filter((shop) => !recentlyChecked(shop))

console.log(`\n가게 ${shops.length}곳 중 ${targets.length}곳을 확인합니다.` + (targets.length < shops.length ? ` (${shops.length - targets.length}곳은 ${RECHECK_DAYS}일 안에 확인해서 건너뜀, 전부 다시 보려면 --all)` : ''))

const changed = []
const notFound = []
const wardMismatch = []
let checked = 0
let stoppedBy = null

for (const shop of targets) {
  try {
    let place = null
    let foundBy = 'id'
    const knownId = shop.placeId || placeIdFromUrl(shop.mapUrl)
    if (knownId) place = await getPlace(apiKey, knownId, { ratings })
    if (!place) {
      // place id 를 모르거나 구글에서 사라졌으면 일본어 이름 + 구 이름으로 검색
      foundBy = 'search'
      const wardJa = WARDS[shop.ward]?.ja ?? ''
      place = await searchPlace(apiKey, `${shop.nameJa} 大阪市${wardJa}`, { ratings })
    }
    checked += 1
    if (!place) {
      notFound.push(shop)
      process.stdout.write(`  ?  ${shop.nameKo} — 구글 지도에서 찾지 못함\n`)
      continue
    }

    const before = shop.businessStatus ?? 'OPERATIONAL'
    shop.placeId = place.placeId
    shop.businessStatus = place.businessStatus
    shop.checkedAt = today()
    if (!shop.mapUrl) shop.mapUrl = buildMapUrl(shop.nameJa, place.placeId)
    if (ratings && typeof place.rating === 'number') shop.rating = place.rating
    if (ratings && Number.isInteger(place.reviewCount)) shop.reviewCount = place.reviewCount

    const mark = place.businessStatus === 'OPERATIONAL' ? '  ✓ ' : place.businessStatus === 'CLOSED_PERMANENTLY' ? '  ✗ ' : '  ! '
    const searchedNote = foundBy === 'search' ? `  (이름으로 찾음: ${place.name} / ${place.address})` : ''
    process.stdout.write(`${mark}${shop.nameKo} — ${STATUS_LABELS[place.businessStatus] ?? place.businessStatus}${searchedNote}\n`)

    if (before !== place.businessStatus) changed.push({ shop, before, after: place.businessStatus })
    const addressWard = wardFromAddress(place.address)
    if (foundBy === 'search' && addressWard && addressWard !== shop.ward) wardMismatch.push({ shop, place })
  } catch (error) {
    if (error.fatal) {
      stoppedBy = error.message
      break
    }
    console.log(`  ?  ${shop.nameKo} — 확인 실패: ${error.message}`)
  }
}

// 중간에 멈춰도 그때까지 확인한 결과는 저장한다
writeShops(shops)

console.log(`\n${checked}곳을 확인했고 결과를 src/data/ramen.json 에 저장했습니다.`)

if (changed.length > 0) {
  console.log('\n[바뀐 가게]')
  for (const { shop, before, after } of changed) console.log(` - ${shop.nameKo}: ${STATUS_LABELS[before] ?? before} → ${STATUS_LABELS[after] ?? after}`)
}

const closed = shops.filter((shop) => shop.businessStatus === 'CLOSED_PERMANENTLY')
const temporary = shops.filter((shop) => shop.businessStatus === 'CLOSED_TEMPORARILY')
if (closed.length > 0) console.log(`\n[폐점 ${closed.length}곳] 사이트에서 자동으로 숨깁니다: ${closed.map((shop) => shop.nameKo).join(', ')}`)
if (temporary.length > 0) console.log(`\n[임시 휴업 ${temporary.length}곳] 사이트 카드에 '임시 휴업' 표시가 붙습니다: ${temporary.map((shop) => shop.nameKo).join(', ')}`)
if (notFound.length > 0) console.log(`\n[찾지 못함 ${notFound.length}곳] 구글 지도에서 직접 확인해 주세요: ${notFound.map((shop) => shop.nameKo).join(', ')}`)
if (wardMismatch.length > 0) {
  console.log('\n[확인 필요] 이름으로 찾은 가게의 주소가 다른 구입니다. 엉뚱한 가게를 찾았을 수 있으니 구글 지도에서 확인해 주세요.')
  for (const { shop, place } of wardMismatch) console.log(` - ${shop.nameKo} → ${place.name} (${place.address})`)
}

if (stoppedBy) {
  console.log(`\n[중단] ${stoppedBy}`)
  process.exit(1)
}

console.log('\n사이트에 반영하려면 이어서 실행하세요:  node scripts/seed.mjs')
