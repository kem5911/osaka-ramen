# 오사카 라멘 랭킹

호서대학교 데이터베이스 개인 과제로 만든 React · TypeScript 웹사이트입니다. 오사카 10개 구의 라멘집을 구글 지도 평점 기준으로 순위를 매겨 보여 주고, 데이터는 Firebase Firestore에서 실시간으로 읽습니다.

데스크톱에서는 좌측 40%에 지도·검색·필터를, 우측 60%에 라멘 소개 또는 랭킹을 배치합니다. 휴대폰에서는 두 영역이 세로로 쌓입니다.

## 바로 실행하기

Node.js 22와 pnpm 11.25.0을 사용합니다.

```bash
pnpm install
pnpm dev          # http://localhost:3000 에서 열림
```

Firebase 설정은 `src/firebase.ts`에 이미 들어 있으므로 따로 준비할 것이 없습니다. 인터넷이 끊겼거나 Firestore에 연결하지 못해도 사이트는 저장소에 함께 들어 있는 `src/data/ramen.json`으로 목록을 보여 줍니다. 이때 화면 위에 "저장된 데이터를 보여 주고 있어요" 안내가 뜨고, 연결되면 자동으로 실시간 순위로 바뀝니다.

그 밖의 명령은 다음과 같습니다.

```bash
pnpm test         # 화면 상호작용 테스트 (Firestore는 가짜로 대체)
pnpm typecheck    # TypeScript 검사
pnpm build        # TypeScript 검사 + dist/ 정적 빌드
```

## 사용 방법

- **지역 고르기**: 좌측 지도에서 구를 누르거나 소개 화면의 인기 지역 버튼을 누르면 그 구의 TOP 10 랭킹이 나옵니다. 키보드로는 Tab으로 구를 고르고 Enter나 Space로 선택합니다.
- **검색**: 검색창에 구 이름(한국어·일본어, 예: `기타구`, `北区`, `우메다`)이나 가게 이름(예: `弥七`)을 넣습니다. 가게를 고르면 그 가게 카드가 있는 페이지로 이동해 강조됩니다. 구 TOP 10 밖의 가게는 전체 목록에서 보여 줍니다.
- **필터와 정렬**: 육수 종류, 맵기, 정렬(평점 높은순·리뷰 많은순)을 바꾸면 목록이 바로 다시 계산됩니다. 정렬을 바꿔도 순위 번호는 평점 기준 그대로입니다. 결과가 없으면 ‘필터 초기화’를 누르세요.
- **찜하기**: 카드의 하트를 누르면 상단 ‘찜한 맛집’에 모입니다. 같은 브라우저에서는 새로고침 후에도 유지됩니다.
- **구글 지도**: 카드에서 지도 버튼을 누르면 그 가게의 구글 지도 페이지가 열립니다. 휴대폰에서는 같은 탭에서 열려 지도 앱으로 넘어갑니다.
- **주소 공유와 뒤로가기**: 선택한 화면, 구, 필터가 주소창에 남습니다(예: `/?ward=kita&broth=shoyu`, `/?view=all`, `/?view=favorites`). 이 주소를 공유하거나 새로고침해도 같은 화면이 열리고, 브라우저 뒤로가기·앞으로가기로 이전 화면을 오갈 수 있습니다. 필터만 바꿀 때는 방문 기록을 쌓지 않습니다.
- **처음으로**: 브랜드 로고나 ‘지역별 탐색’을 누르면 소개 화면으로 돌아갑니다.

목록은 한 페이지에 5곳씩 보여 줍니다. 구별 랭킹은 평점이 높은 10곳만 보여 주고, 평점이 같으면 리뷰가 많은 가게가 위로 갑니다. Firestore에서 평점이 바뀌면 새로고침 없이 순위가 다시 계산됩니다.

## 가게 데이터 고치고 올리기

가게 데이터의 원본은 `src/data/ramen.json`입니다(현재 90곳). 평점과 리뷰 수는 구글 지도에 표시된 값을 직접 옮겨 적은 것입니다. 고친 뒤에는 아래 스크립트로 Firestore에 올립니다. 반드시 `osaka-ramen` 폴더에서 실행하세요.

```bash
node scripts/seed.mjs --check   # 데이터 검사만 하고 올리지 않음
node scripts/seed.mjs           # 검사 후 Firestore에 올림 (같은 id는 덮어씀)
node scripts/seed.mjs --prune   # 올린 뒤, ramen.json에 없는 문서는 Firestore에서 삭제
```

검사 단계에서 구별 가게 수, 평점이나 리뷰 수가 0으로 남은 가게, 빠진 값을 알려 줍니다. 오류가 있으면 올리지 않습니다. `ramen.json`을 고치면 Firestore에 연결하지 못할 때 보여 주는 대체 데이터도 함께 바뀝니다.

## 폐점한 가게 자동으로 거르기, 가게 쉽게 추가하기

구글 지도에 "폐업" 또는 "임시 휴업"으로 나오는 가게를 하나씩 찾아볼 필요 없이, 스크립트가 구글 지도(Places API)에 물어봐서 표시해 줍니다.

- **폐점**(`CLOSED_PERMANENTLY`): 사이트의 랭킹·검색·전체 목록 어디에도 나오지 않습니다. 데이터는 지우지 않고 남겨 둡니다.
- **임시 휴업**(`CLOSED_TEMPORARILY`): 목록에는 그대로 두고 카드에 "임시 휴업" 표시가 붙습니다.

### 처음 한 번: 구글 API 키 받기

1. [Maps Demo Key 페이지](https://developers.google.com/maps/demo-key)에서 개인 구글 계정으로 로그인하고 약관에 동의하면 키가 바로 나옵니다. **카드 등록이 필요 없고 요금이 나가지 않습니다.** 대신 하루에 100번까지만 물어볼 수 있습니다(가게 90곳을 하루에 한 번 확인하기에 충분).
2. `osaka-ramen` 폴더의 `.env.example` 을 복사해서 이름을 `.env` 로 바꾸고, `GOOGLE_MAPS_API_KEY=` 뒤에 키를 붙여 넣습니다. `.env` 는 git 에 올라가지 않습니다.

### 폐점 확인하기

```bash
node scripts/check-closed.mjs            # 최근 7일 안에 확인하지 않은 가게만 확인
node scripts/check-closed.mjs --all      # 전부 다시 확인
node scripts/check-closed.mjs --ratings  # 평점·리뷰 수도 구글 지도 값으로 갱신
node scripts/seed.mjs                    # 결과를 Firestore 에 올려 사이트에 반영
```

결과는 `ramen.json` 의 `businessStatus`(영업 상태), `placeId`, `checkedAt`(확인한 날)에 저장됩니다. 하루 한도를 다 쓰면 그때까지의 결과를 저장하고 멈추므로, 다음 날 같은 명령을 다시 실행하면 남은 가게부터 이어서 확인합니다. 구글 지도 주소에 가게 id 가 없는 가게는 일본어 상호로 검색해서 찾고, 찾은 가게가 다른 구에 있으면 "확인 필요"로 알려 줍니다.

### 가게 추가하기

```bash
node scripts/add-shop.mjs                              # 물어보는 대로 입력
node scripts/add-shop.mjs https://maps.app.goo.gl/...  # 구글 지도 공유 링크를 바로 넣기
```

구글 지도 앱에서 가게의 "공유 → 링크 복사"로 얻은 주소나 일본어 상호를 넣으면 일본어 상호, 평점, 리뷰 수, 영업 상태, 구를 자동으로 채웁니다. 한국어 이름, 주소용 영문 이름, 육수, 맵기, 대표 메뉴, 한 줄 소개만 입력하면 됩니다. 폐점한 가게, 지도에 없는 구의 가게, 이미 있는 가게는 추가하지 않습니다. 다 넣은 뒤 `node scripts/seed.mjs` 로 올리세요.

## Firestore 구조

```text
ramen_shops/{shopId}            # shopId 예: chuo-choro (구id-가게이름)
  ward: string                  # chuo, kita, naniwa, tennoji, fukushima,
                                # yodogawa, nishi, abeno, miyakojima, joto
  nameKo: string                # 한국어 상호
  nameJa: string                # 일본어 상호
  rating: number                # 구글 지도 평점 0~5
  reviewCount: number           # 리뷰 수
  spice: number                 # 맵기 0~3
  broth: tonkotsu | shoyu | miso | shio | spicy
  description: string           # 카드의 한 줄 소개
  thumbnail: string             # 비우면 육수별 기본 그림 사용
  specialty: string             # 대표 메뉴
  mapUrl?: string               # 구글 지도 주소, 비우면 가게 이름으로 검색
  placeId?: string              # 구글 지도 place id (check-closed.mjs 가 채움)
  businessStatus?: string       # OPERATIONAL | CLOSED_TEMPORARILY | CLOSED_PERMANENTLY
                                # 폐점이면 사이트에서 숨김, 비어 있으면 영업 중으로 봄
  checkedAt?: string            # 영업 상태를 확인한 날 (YYYY-MM-DD)
```

`ramen.json`에 있는 `price`는 더 이상 화면에 쓰지 않아서 Firestore에는 올리지 않습니다. 찜 목록은 Firestore가 아니라 브라우저 localStorage(`osakaram:favorites`)에 저장됩니다.

사이트는 `ramen_shops`를 읽기만 하므로 Firestore 규칙은 다음처럼 두는 것을 권장합니다. 데이터를 올릴 때만 잠시 쓰기를 열거나, Firebase 콘솔에서 직접 고치세요.

```js
match /ramen_shops/{shopId} {
  allow read: if true;
  allow write: if false;
}
```

## 배포 (Firebase Hosting)

`firebase.json`과 `.firebaserc`에 Hosting 설정이 들어 있습니다.

```bash
pnpm build
firebase deploy --only hosting
```

## 코드 구조

```text
src/
├── App.tsx                    # 소개/랭킹/전체/찜 화면, 실시간 구독, 페이지네이션
├── firebase.ts                # Firebase 초기화와 Firestore 인스턴스
├── components/
│   ├── WardMap.tsx            # SVG 지도, Hover/Active, 확대/축소, 키보드 선택
│   ├── WardSearch.tsx         # 구·가게 검색 (한국어/일본어)
│   ├── Filters.tsx            # 육수/맵기/정렬
│   ├── Introduction.tsx       # 5종 육수 소개, 인기 지역
│   ├── RamenCard.tsx          # 상호, 썸네일, 별점, 맵기, 구글 지도, 찜
│   └── Icons.tsx              # SVG 아이콘
├── data/
│   ├── wards.ts               # 24개 구 경계, 선택 가능한 10개 구
│   └── ramen.json             # 가게 데이터 원본 (Firestore 업로드 및 대체 표시용)
├── types/ramen.ts             # RamenShop, RamenFilters 타입
├── lib/ramenRepository.ts     # Firestore 구독, 대체 데이터, 필터·정렬·TOP 10
├── lib/urlState.ts            # 주소창 ↔ 화면·구·필터 변환
├── state/useRamenState.ts     # 선택 구 / 필터 / 찜 상태
└── styles/app.css             # 레이아웃과 테마
scripts/seed.mjs               # ramen.json 검사 후 Firestore 업로드
scripts/check-closed.mjs       # 구글 지도로 영업 상태(폐점) 확인
scripts/add-shop.mjs           # 구글 지도 링크로 가게 추가
scripts/lib/places.mjs         # 두 스크립트가 함께 쓰는 Places API 호출
tests/app.test.tsx             # 화면 상호작용 테스트
```

## 출처

지도 경계와 이미지의 출처는 [DATA_SOURCES.md](./DATA_SOURCES.md)를 참고하세요.
