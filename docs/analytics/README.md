# 블로그 방문 통계 운영

코드 갱신일·마지막 운영 확인일: 2026-12-15. 대상: `KMINGON.github.io` main, `https://blog.mingon.dev/`.

## 현재 구성

블로그는 Cloudflare Web Analytics 하나만 쓴다. 2026-12-15 사용자 결정으로 GA4·GTM 로드 코드, Google 통계 동의 배너와 설정 버튼, 개인정보·방문 통계 안내 페이지(`/privacy/`)를 사이트에서 제거했다. 수집·통계·쿠키 관련 고지 문구는 두지 않는다.

| 항목 | 값 |
| --- | --- |
| Web Analytics 사이트 | `blog.mingon.dev` |
| 공개 사이트 토큰 | `ba6343dfd33a4e5998a37308989dd022` (`hugo.toml`의 `cloudflareAnalyticsToken`, API 인증키 아님) |
| 설치 방식 | 수동 스니펫. Cloudflare 자동 삽입은 쓰지 않는다(GitHub Pages는 DNS 전용 CNAME이라 자동 삽입 대상도 아니다) |
| 삽입 위치 | `layouts/partials/head.html` → `layouts/partials/analytics/cloudflare.html` 한 곳 |
| 실행 조건 | production 빌드, baseURL `https://blog.mingon.dev/`, 404 제외. 런타임에 `location.origin === 'https://blog.mingon.dev'`를 다시 확인한다 |
| 조회 | Cloudflare Dashboard → Web Analytics → `blog.mingon.dev` |

Google 계정 쪽 GA4 속성 `G-GGY59YGHKJ`와 GTM 컨테이너 `GTM-KLNKCLLG`는 그대로 남아 있다. 사이트에서 더 이상 로드하지 않으며, 정리는 사용자가 따로 한다.

## 동작

`cloudflare.html`은 Hugo fingerprint·SRI를 붙인 로컬 로더 `assets/js/cloudflare-analytics.js`를 `<script id="blog-cloudflare" data-token="…">`로 한 번 넣는다. 로더는 origin과 토큰 형식을 확인한 뒤 공식 beacon `https://static.cloudflareinsights.com/beacon.min.js`를 `type="module"`과 `data-cf-beacon` JSON으로 추가한다. 이미 Cloudflare beacon이 문서에 있으면 추가하지 않는다. 쿠키·localStorage는 읽거나 쓰지 않는다.

수집 요청은 beacon이 `https://cloudflareinsights.com/cdn-cgi/rum`으로 보낸다. 사용자 정의 이벤트는 보내지 않는다.

## 검사

CI(`.github/workflows/deploy.yml`)는 `hugo --minify` 직후 `scripts/check-analytics.mjs`를 돌리고, 실패하면 배포하지 않는다.

- 로더 단위 테스트: 1회 로드, 중복 방지, 제외 origin, 잘못된 토큰, 저장소 미사용.
- 빌드 HTML 전수: 404를 뺀 모든 Hugo 페이지에 로더 1개·토큰 1회, 404와 `--excluded` 빌드는 0개. 모든 HTML·JS에 Google 분석 참조(GTM·gtag·GA 측정 ID)와 동의 UI 잔재 0개. HTML에 beacon을 직접 넣은 흔적 0개.

`scripts/check-analytics-browser.mjs`는 선택 실행이다. Chromium에서 로컬 빌드를 제공하고 beacon을 스텁으로 바꿔 데스크톱·모바일의 beacon 1개, Google 요청 0건, 쿠키 0개, 제외 origin·404·JavaScript 비활성·저장소 차단을 확인한다. 모든 요청을 로컬 응답 또는 차단으로 처리해 실제 수집이 일어나지 않는다.

```bash
bash scripts/run.sh hugo --minify --cleanDestinationDir
bash scripts/run.sh node scripts/check-analytics.mjs public

# 로더가 빠져야 하는 빌드
bash scripts/run.sh hugo --environment development --destination /tmp/blog-cf-development
bash scripts/run.sh node scripts/check-analytics.mjs /tmp/blog-cf-development --excluded

# 브라우저 검사: Playwright는 저장소 밖 임시 경로에 설치한다.
npm install --prefix /tmp/blog-analytics-test --no-save playwright
/tmp/blog-analytics-test/node_modules/.bin/playwright install chromium
BLOG_PLAYWRIGHT_MODULE=file:///tmp/blog-analytics-test/node_modules/playwright/index.mjs \
  bash scripts/run.sh node scripts/check-analytics-browser.mjs public
# 설치된 Chromium을 쓸 때는 BLOG_CHROMIUM_EXECUTABLE에 실행 파일 경로를 지정한다.
```

배포 후 운영 확인은 실제 조회로 집계되므로 최소한으로 한다. HTML은 `curl`로 로더 개수만 세고, 브라우저 확인은 홈 1회로 `beacon.min.js` 200, `POST /cdn-cgi/rum` 204, Google 도메인 요청 0건, 쿠키 0개를 본다.

## 운영 배포 (2026-12-15)

구현 커밋 `a533f49`, [배포 실행 49445406190](https://github.com/KMINGON/KMINGON.github.io/actions/runs/49445406190) build·deploy 성공(CI 분석 검사 통과).

- 운영 사이트맵 337페이지(`/privacy/` 빠짐)를 `curl`로 받아 모두 200, 로더 1개, Google 분석·동의 UI 참조 0개를 확인했다. `/privacy/`와 없는 주소는 404, 404 페이지에는 로더가 없다.
- 격리된 브라우저 컨텍스트에서 홈을 1회 조회했다: `beacon.min.js` 200, `POST https://cloudflareinsights.com/cdn-cgi/rum` 204(siteToken `ba6343df…`), Google 도메인 요청 0건, 쿠키 0개(rum 응답에 Set-Cookie 없음), `dataLayer` 없음, 동의·통계 고지 UI 없음, 푸터는 저작권 표기만 남음. 이 조회 1건은 Cloudflare 통계에 집계된다.

## CSP

사이트에는 CSP가 없다(GitHub Pages 응답 헤더·meta 모두 없음). 나중에 CSP를 넣는다면 `script-src`에 `https://static.cloudflareinsights.com/beacon.min.js`, `connect-src`에 `https://cloudflareinsights.com`이 필요하다. `script-src-elem`을 따로 쓰면 그 지시자에도 넣는다.

## 한계

- 수동 스니펫은 자동 삽입 설정의 'Enable, excluding visitor data in the EU'를 상속하지 않는다. 지역 제외는 구현하지 않았다.
- Cloudflare Web Analytics는 최근 6개월만 조회할 수 있고, 사용자 정의 이벤트를 지원하지 않는다.

## 유지보수

- 스니펫은 `cloudflare.html` 한 곳에서만 넣는다. 다른 템플릿이나 Cloudflare 자동 삽입을 함께 켜면 비콘이 두 개가 되어 검사가 실패한다.
- 테마를 갱신하면 로컬 `head.html`·`footer.html`과 upstream 차이를 확인한다. 테마 footer의 직접 GA 삽입은 로컬 `footer.html` 오버라이드가 막고 있다.
- Cloudflare 수집을 멈추려면 `cloudflareAnalyticsToken`을 비우고, `check-analytics.mjs`의 로더 1개 기대를 함께 고친 뒤 배포한다.

## 이력

- 2026-09-23 직접 GA를 동의 기반 GTM(`GTM-KLNKCLLG`)으로 이관: `b5c356d`
- 2026-09-29 Cloudflare 기본 통계 추가: `5ae28d7`
- 2026-10-07 Cloudflare 끄기 설정 제거, Google 동의 유지: `39385af`
- 2026-12-15 GA4·GTM·동의 UI·개인정보 안내 제거, Cloudflare 단독

당시 운영·검증 기록(GTM 내보내기, 검증 JSON)은 위 커밋들과 `docs/analytics/` 이력에 있다.
