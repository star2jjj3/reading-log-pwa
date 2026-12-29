# 독서 기록 (reading-log-pwa)

읽는 중 · 읽을 책 · 다 읽은 책을 정리하고, 날짜별로 읽은 쪽수·감상·기억하고 싶은 문장을 남기는 정적 PWA입니다.
서버 없이 동작하며, 모든 기록은 기기 브라우저의 `localStorage`(key `reading_log_pwa_v1`)에만 저장됩니다.

- 라이브: https://star2jjj3.github.io/reading-log-pwa/
- 저장소: https://github.com/star2jjj3/reading-log-pwa
- 책 검색 프록시(Cloudflare Worker): https://reading-log-aladin.kimstella0222.workers.dev

## 기능 (v3)

1. **책 검색·추가 (알라딘)** — Cloudflare Worker 프록시(`/search`)로 알라딘 국내도서 검색 결과를 최대 10건 가져옵니다(제목·부제·저자·출판사·출간연도·알라딘 표지). 결과를 고르면 `/detail`로 **총 페이지 수·ISBN 13자리·`cover500` 큰 표지**를 자동으로 채워 폼을 엽니다. Worker에 연결되지 않거나 결과가 없으면 Google Books → Open Library로 넘어가고, 검색이 안 되는 책은 `직접 입력`으로 추가합니다.
2. **서재 3분류** — `읽는 중` / `읽을 책` / `다 읽은 책` 필터와 상태 변경. 책 카드에 진행률 바와 `416쪽 중 42쪽 · 10%` 형식의 수치를 표시합니다. 책 정보 수정·삭제(앱 내 확인 모달)를 지원합니다.
3. **책 상세 & 날짜별 기록** — 날짜(기본 오늘), 몇 쪽까지 읽었는지(현재 쪽·진행률 자동 연동), 그날의 감상, 문장(쪽수·그 문장에 대한 감상 포함)을 한 기록에 여러 개 저장합니다. 기록 수정·삭제 가능. `문장만 추가`로 문장만 따로 남길 수도 있습니다.
4. **문장 탭** — 모든 책의 문장을 책 이름·저자·쪽수·날짜와 함께 모아 보고, 문장별 감상·느낌까지 표시합니다. 키워드 검색과 책 필터를 지원합니다.
5. **연력 (1년 달력)** — 하단 `연력` 탭에서 12개월을 세로로 스크롤하며 7열 달력 격자를 봅니다. 상단에 연도 전환(`< 2026 >`)과 `2026년 · 읽은 날 4일 · 기록 6개 · 완독 2권` 요약. 기록이 있는 날짜 칸에는 그날 읽은 책 제목이 최대 2줄(+`+N`)로 표시되고, 칸을 누르면 그날의 책·쪽수·문장·감상 시트가 열려 `책 보기`로 책 상세로 이동합니다. `격자 보기` / `한눈에 보기`(날짜별 리스트) 토글.
6. **JSON 백업** — 설정 탭에서 JSON 내보내기(다운로드)와 가져오기(병합 / 덮어쓰기 선택)를 제공합니다. v1/v2 백업과 그대로 호환됩니다.
7. **사진 스캔 · 글자 변환(OCR) · .txt 저장** — 독서 기록/문장 추가 화면의 `기억하고 싶은 문장`에서 `사진 찍어 스캔`(카메라, `capture="environment"`) 또는 `앨범에서 선택`(사진·스크린샷·이미지 파일, capture 없음)으로 이미지를 고르면, 스캔 시트에서 `선명하게 보정`(그레이스케일 + 대비 자동 보정, 기본 켜짐)과 `90° 회전`으로 다듬은 뒤 브라우저 안에서 Tesseract.js(`kor+eng`)로 글자를 읽어 옵니다. 스캔 결과 시트에서 변환된 텍스트를 고치고 **이 페이지 쪽수·이 페이지 감상·느낌**을 적어 `문장·감상 저장`(기록까지 바로 저장) 또는 `문장 칸에 넣기`를 누릅니다. `텍스트(.txt)로 저장` 버튼은 책 제목·출판사·ISBN·날짜·쪽수·문장·감상을 담은 `.txt` 파일을 Blob으로 만들어 내려받습니다. 사진 원본은 저장하지 않고(로컬 저장소에는 변환된 텍스트만 저장) 서버로 보내지 않습니다.
8. **PWA** — `manifest.webmanifest`, PNG 아이콘, 서비스 워커(`sw.js`, 캐시 `reading-log-v3.1`)로 같은 출처의 정적 자산만 오프라인 캐시합니다. 외부 요청(알라딘 프록시 Worker API, 알라딘 표지 이미지, Google Books/Open Library, Tesseract.js CDN)은 서비스 워커가 가로채지 않습니다.
9. **모바일 가상 키보드 대응 (v3.1)** — `viewport`에 `interactive-widget=resizes-content`를 넣고, `window.visualViewport`의 `resize`/`scroll`마다 CSS 변수 `--vv-height`·`--vv-top`·`--vv-bottom`을 갱신해 모달(`.overlay`)이 항상 키보드 위 가시 영역 안에 놓이게 합니다. 키보드가 올라와 가시 영역이 크게 줄면(`html.vv-compact`) 시트를 위쪽 정렬로 바꿔 `책 추가` 검색 입력칸·`검색` 버튼·결과 상단이 바로 보이고, 시트 안 `<input>`/`<textarea>`에 포커스가 가면 그 칸이 가려지지 않게 `sheet-body`를 스크롤합니다.

## 디자인

- 쿨톤 미니멀리즘: 바탕 `#F4F6F9`, 카드 `#FFFFFF`, 보더 `#E2E8F0`, 글자 `#0F172A` / `#64748B`, 포인트 컬러 `#2563EB` 하나.
- Pretendard / 시스템 한글 산세리프 폰트 스택(외부 폰트 요청 없음), 터치 타깃 44px 이상, 375~390px 모바일 우선(320px까지 가로 넘침 0).

## 알라딘 프록시 Worker (`worker/`)

- 소스: `worker/worker.js` (ES module), 설정: `worker/wrangler.toml`
- 배포 이름: `reading-log-aladin` · 계정 서브도메인: `kimstella0222.workers.dev`
- 엔드포인트
  - `GET /search?q=<검색어>` → `{ ok, source:'aladin', query, count, results:[{ itemId, title, subtitle, author, publisher, year, cover, link }] }` (국내도서만, 최대 10건, 전자책·중고 제외)
  - `GET /detail?itemId=<ItemId>` → `{ ok, totalPages, isbn, cover, title, author, publisher, year, link }` (`416쪽` 패턴·ISBN 13자리·`cover500` 표지)
  - `GET /cover?url=<https://image.aladin.co.kr/...>` → 표지 이미지 프록시(호스트 `image.aladin.co.kr`만 허용)
  - `GET /` → 상태 확인
- CORS: `https://star2jjj3.github.io` 와 로컬 테스트용 `http://localhost:<port>`·`http://127.0.0.1:<port>`만 허용.
- 시크릿/토큰 없음: 공개 알라딘 HTML을 읽어 JSON으로 돌려주기만 합니다. Worker 코드·프런트엔드에 계정 키가 들어가지 않습니다.
- 배포: `cd worker && npx wrangler deploy` (Cloudflare 로그인) 또는 Cloudflare 대시보드의 Worker 편집기, 또는 Workers Scripts:Edit API 토큰으로 `PUT /accounts/{account_id}/workers/scripts/reading-log-aladin` 업로드.
- 로컬 파싱 검증: `python3 worker/tests/test_parse.py` (`돈의 심리학` 416쪽 / `사피엔스` 648쪽 / `돈의 속성` 416쪽, 표지 URL 29개 200 확인, 결과 `worker/tests/parse-report.json`).
- 프런트엔드의 Worker 주소는 `app.js`의 `ALADIN_API_BASE` 상수입니다. 로컬 QA에서는 `localStorage.setItem('reading_log_api_base', 'http://127.0.0.1:8802')`로 목 API를 끼워 테스트합니다(`qa/qa_v3_local.py`).

## 폰 홈 화면에 설치 (안드로이드 크롬)

1. 크롬에서 https://star2jjj3.github.io/reading-log-pwa/ 를 엽니다.
2. 오른쪽 위 ⋮ 메뉴 → **홈 화면에 추가** → **설치**를 누릅니다.
3. 홈 화면의 **독서 기록** 아이콘으로 엽니다.

## 파일

| 파일 | 설명 |
| --- | --- |
| `index.html` | 앱 셸 (PWA 메타태그 포함) |
| `styles.css` | 쿨톤 스타일시트 (연력 달력 포함) |
| `app.js` | 앱 로직 (라우팅·저장·검색·스캔·백업) |
| `manifest.webmanifest` | PWA 매니페스트 |
| `sw.js` | 서비스 워커 (정적 자산 캐시 `reading-log-v3.1`) |
| `icons/` | `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`, `favicon-32.png` |
| `worker/worker.js` | 알라딘 검색/상세/표지 Cloudflare Worker |
| `worker/wrangler.toml` | Worker 배포 설정 |
| `worker/tests/test_parse.py` | 알라딘 HTML 파싱 로컬 검증(quickjs로 worker.js 파서 실행) |

## 참고

- 알라딘 표지(`image.aladin.co.kr`)는 `referrerPolicy="no-referrer"`로 바로 불러오고, 실패하면 Worker의 `/cover` 프록시로 한 번 더 시도합니다. 검색·상세·서재 모두 `cover500` 큰 표지를 씁니다.
- 알라딘 검색 결과는 Worker 캐시(검색 10분·상세 1시간·표지 1일)를 거칩니다. 알라딘 페이지 구조가 바뀌면 `worker.js`의 파서를 고쳐 다시 배포합니다.
- 사진 글자 인식은 첫 사용 때 `cdn.jsdelivr.net`의 Tesseract.js와 `tessdata.projectnaptha.com`의 한국어·영어 인식 데이터(약 15MB)를 내려받아야 해서 인터넷이 필요합니다. 이후에는 브라우저 캐시(IndexedDB)를 재사용합니다. 사진 자체는 외부로 전송되지 않습니다.
- 스캔 이미지는 메모리에서만 처리하며(최대 1800px로 축소) localStorage에는 텍스트만 저장합니다.
- 브라우저 데이터를 지우면 기록이 사라집니다. 설정 탭의 **JSON 백업 내보내기**로 가끔 백업해 두세요.
- 배포: `main` 브랜치 push → GitHub Pages(legacy, branch `main` / root) 빌드. `gh-pages` 브랜치도 같은 커밋으로 유지합니다.
