// 구글 지도 링크(또는 가게 이름)만 넣으면 가게를 ramen.json 에 추가하는 스크립트
//
//   node scripts/add-shop.mjs                                  물어보는 대로 입력
//   node scripts/add-shop.mjs https://maps.app.goo.gl/xxxx     링크를 바로 넣기
//   node scripts/add-shop.mjs "麺屋 ○○"                         가게 이름(일본어)으로 찾기
//
// 구글 지도에서 일본어 상호, 평점, 리뷰 수, 영업 상태, 구를 자동으로 채우고
// 한국어 이름·육수·맵기·대표 메뉴·한 줄 소개만 물어본다.
// 폐점한 가게는 추가하지 않는다.
// 다 넣은 뒤 node scripts/seed.mjs 로 Firestore 에 올려야 사이트에 반영된다.
// osaka-ramen 폴더에서 실행해야 합니다.

import { createInterface } from 'node:readline'
import { stdin as input, stdout as output } from 'node:process'
import { buildMapUrl, getPlace, loadApiKey, nameFromMapsUrl, placeIdFromUrl, readShops, searchPlace, STATUS_LABELS, today, wardFromAddress, wardNameFromAddress, WARDS, writeShops } from './lib/places.mjs'

const BROTHS = [
  ['tonkotsu', '돈코츠'],
  ['shoyu', '쇼유'],
  ['miso', '미소'],
  ['shio', '시오'],
  ['spicy', '매운맛'],
]

const apiKey = loadApiKey()
const rl = createInterface({ input, output })

// 붙여 넣기처럼 여러 줄이 한꺼번에 들어와도 한 줄씩 차례로 답으로 쓴다
const pendingLines = []
const waiting = []
let inputClosed = false
rl.on('line', (line) => (waiting.length ? waiting.shift()(line) : pendingLines.push(line)))
rl.on('close', () => {
  inputClosed = true
  while (waiting.length) waiting.shift()('')
})
function readLine(prompt) {
  output.write(prompt)
  if (pendingLines.length) {
    const line = pendingLines.shift()
    if (!input.isTTY) output.write(line + '\n')
    return Promise.resolve(line)
  }
  if (inputClosed) {
    output.write('\n')
    return Promise.resolve('')
  }
  return new Promise((resolve) => waiting.push(resolve))
}

async function ask(question, { fallback = '', check } = {}) {
  for (;;) {
    if (inputClosed && !pendingLines.length) throw new Error('입력이 끝나서 멈췄습니다. 이 가게는 추가하지 않았습니다.')
    const answer = (await readLine(question)).trim() || fallback
    const problem = check?.(answer)
    if (!problem) return answer
    console.log(`  → ${problem}`)
  }
}

/** 링크나 이름을 받아 구글 지도의 가게 1곳을 찾는다 */
async function findPlace(text) {
  if (/^https?:\/\//.test(text)) {
    let url = text
    // maps.app.goo.gl 같은 짧은 링크는 실제 주소로 펼친다
    try {
      const response = await fetch(text, { redirect: 'follow' })
      url = response.url || text
    } catch {
      // 펼치지 못해도 원래 주소로 계속 시도
    }
    const placeId = placeIdFromUrl(url)
    if (placeId) {
      const place = await getPlace(apiKey, placeId, { ratings: true })
      if (place) return place
    }
    const name = nameFromMapsUrl(url)
    if (name) return searchPlace(apiKey, name, { ratings: true })
    console.log('  → 링크에서 가게를 알아내지 못했습니다. 가게 이름(일본어)으로 다시 넣어 주세요.')
    return null
  }
  return searchPlace(apiKey, `${text} 大阪`, { ratings: true })
}

async function addOne(text) {
  const shops = readShops()
  const place = await findPlace(text)
  if (!place) {
    console.log('  → 구글 지도에서 찾지 못했습니다.')
    return
  }

  console.log(`\n찾은 가게: ${place.name}`)
  console.log(`주소: ${place.address}`)
  console.log(`평점: ${place.rating ?? '-'} (리뷰 ${place.reviewCount ?? 0}개) · 상태: ${STATUS_LABELS[place.businessStatus] ?? place.businessStatus}`)

  if (place.businessStatus === 'CLOSED_PERMANENTLY') {
    console.log('\n✗ 이 가게는 폐점했다고 나옵니다. 추가하지 않았습니다.')
    return
  }
  const ward = wardFromAddress(place.address)
  if (!ward) {
    console.log(`\n✗ 이 가게는 ${wardNameFromAddress(place.address) ?? '오사카시 밖'}에 있어서 사이트 지도(10개 구)에서 보여 줄 수 없습니다. 추가하지 않았습니다.`)
    console.log(`   지도에 있는 구: ${Object.values(WARDS).map((w) => w.ko).join(', ')}`)
    return
  }
  const duplicate = shops.find((shop) => shop.placeId === place.placeId || shop.nameJa === place.name)
  if (duplicate) {
    console.log(`\n✗ 이미 목록에 있는 가게입니다: ${duplicate.nameKo} (${duplicate.id})`)
    return
  }
  if (place.businessStatus === 'CLOSED_TEMPORARILY') console.log('\n! 지금은 임시 휴업 중입니다. 추가하면 카드에 "임시 휴업" 표시가 붙습니다.')

  const ok = await ask(`\n${WARDS[ward].ko}의 이 가게가 맞나요? (Enter = 예, n = 아니오) `)
  if (ok.toLowerCase().startsWith('n')) return

  const nameKo = await ask('한국어 이름: ', { check: (v) => (v ? null : '비워 둘 수 없습니다.') })
  const slug = await ask(`영문 짧은 이름 (주소에 쓰임, 예: ichiran): ${ward}-`, {
    check: (v) => {
      if (!/^[a-z0-9-]+$/.test(v)) return '영어 소문자, 숫자, - 만 쓸 수 있습니다.'
      if (shops.some((shop) => shop.id === `${ward}-${v}`)) return `${ward}-${v} 는 이미 있습니다. 다른 이름을 넣어 주세요.`
      return null
    },
  })
  const brothNumber = await ask(`육수 (${BROTHS.map(([, label], i) => `${i + 1} ${label}`).join(', ')}): `, {
    check: (v) => (/^[1-5]$/.test(v) ? null : '1~5 중 하나를 넣어 주세요.'),
  })
  const spice = await ask('맵기 (0 순한맛, 1 살짝 매콤, 2 매운맛, 3 아주 매운맛) [0]: ', {
    fallback: '0',
    check: (v) => (/^[0-3]$/.test(v) ? null : '0~3 중 하나를 넣어 주세요.'),
  })
  const specialty = await ask('대표 메뉴: ', { check: (v) => (v ? null : '비워 둘 수 없습니다.') })
  const description = await ask('카드에 보일 한 줄 소개: ', { check: (v) => (v ? null : '비워 둘 수 없습니다.') })

  const shop = {
    id: `${ward}-${slug}`,
    ward,
    nameKo,
    nameJa: place.name,
    rating: place.rating ?? 0,
    reviewCount: place.reviewCount ?? 0,
    spice: Number(spice),
    broth: BROTHS[Number(brothNumber) - 1][0],
    description,
    thumbnail: '',
    specialty,
    mapUrl: buildMapUrl(place.name, place.placeId),
    placeId: place.placeId,
    businessStatus: place.businessStatus,
    checkedAt: today(),
  }
  // 다른 사람이 그사이 파일을 고쳤을 수도 있으니 저장 직전에 다시 읽는다
  const latest = readShops()
  latest.push(shop)
  writeShops(latest)
  const inWard = latest.filter((s) => s.ward === ward && s.businessStatus !== 'CLOSED_PERMANENTLY').length
  console.log(`\n✓ ${nameKo} 을(를) 추가했습니다. (${WARDS[ward].ko} ${inWard}곳)`)
}

try {
  const fromArgs = process.argv.slice(2).filter((arg) => !arg.startsWith('--'))
  if (fromArgs.length > 0) {
    for (const text of fromArgs) await addOne(text)
  } else {
    console.log('구글 지도 링크나 가게 이름(일본어)을 넣으면 가게를 추가합니다. 끝내려면 그냥 Enter.')
    for (;;) {
      const text = (await readLine('\n구글 지도 링크 또는 가게 이름: ')).trim()
      if (!text) break
      await addOne(text)
    }
  }
  console.log('\n사이트에 반영하려면 이어서 실행하세요:  node scripts/seed.mjs')
} catch (error) {
  console.error(`\n[중단] ${error.message}`)
  process.exitCode = 1
} finally {
  rl.close()
}
