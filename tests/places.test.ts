import { expect, test } from 'vitest'
// @ts-expect-error 스크립트용 JS 모듈이라 타입 선언이 없다
import { nameFromMapsUrl, placeIdFromUrl, wardFromAddress } from '../scripts/lib/places.mjs'

test('finds the site ward from a Japanese Google Maps address', () => {
  expect(wardFromAddress('日本、〒530-0001 大阪府大阪市北区梅田1丁目')).toBe('kita')
  expect(wardFromAddress('〒532-0011 大阪府大阪市淀川区西中島3丁目')).toBe('yodogawa')
  // 이름이 비슷하지만 지도에 없는 구는 다른 구로 잘못 넣지 않는다
  expect(wardFromAddress('大阪府大阪市東淀川区東中島1丁目')).toBeNull()
  expect(wardFromAddress('大阪府大阪市西淀川区')).toBeNull()
  expect(wardFromAddress('大阪府堺市北区')).toBeNull()
})

test('reads the place id and shop name from Google Maps links', () => {
  expect(placeIdFromUrl('https://www.google.com/maps/search/?api=1&query=%E9%BA%BA&query_place_id=ChIJabc')).toBe('ChIJabc')
  expect(placeIdFromUrl('https://maps.app.goo.gl/zuh2kGaQgnv9FdNCA')).toBeNull()
  expect(nameFromMapsUrl('https://www.google.com/maps/place/%E9%BA%BA%E5%B1%8B+%E7%88%86%E7%99%BA/@34.7,135.5,17z')).toBe('麺屋 爆発')
  expect(nameFromMapsUrl('https://www.google.com/maps?q=%E4%B8%80%E8%98%AD')).toBe('一蘭')
})
