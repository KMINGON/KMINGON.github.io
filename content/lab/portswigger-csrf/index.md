+++
date = '2026-06-26T14:00:00+09:00'
draft = false
title = '[Lab] PortSwigger CSRF - 토큰·SameSite·Referer 검증 우회 분석'
summary = "PortSwigger CSRF 12문제에서 토큰, SameSite, Referer 검증을 통과한 요청을 비교하고, 서버와 브라우저가 실제로 무엇을 확인했는지 정리"
toc = true
tags = ["CSRF", "SameSite", "PortSwigger"]
aliases = ['/note/note-portswigger---cross-site-request-forgerycsrf-토픽-정리/']
+++

---

## 들어가며

이메일 변경 요청에 `csrf` 파라미터가 있으면, 값을 아무렇게나 바꿔 보내 보는 것이 보통 첫 번째 확인이다.  
PortSwigger의 문제에서도 이렇게 보내면 요청이 거부된다.

```http
HTTP/2 400 Bad Request

"Invalid CSRF token"
```

토큰을 검증하고 있으니 CSRF는 막혀 있는 것처럼 보인다.  
그런데 [같은 요청](/write-up/portswigger/csrf/write-up-portswigger---csrf-where-token-validation-depends-on-token-being-present/)에서 `csrf` 파라미터를 이름까지 지우고 보내면 이메일이 바뀐다.

> 틀린 토큰은 거부하면서, 토큰이 아예 없는 요청은 왜 통과시켰을까?

---

## 토큰으로 무엇을 비교했나

CSRF는 피해자가 공격자의 페이지를 열었을 때, 피해자의 브라우저가 대상 사이트로 요청을 보내게 만드는 공격이다. [아무 방어도 없는 문제](/write-up/portswigger/csrf/write-up-portswigger---csrf-vulnerability-with-no-defenses/)에서는 이메일 변경과 같은 모양의 폼을 만들어 자동으로 제출하면 끝난다. 브라우저가 피해자의 쿠키를 붙여 주기 때문에 서버에서는 피해자가 직접 보낸 요청과 구분되지 않는다.

토큰은 이 구분을 위해 넣는 값이다. 공격자는 피해자의 페이지에 적힌 토큰을 읽을 수 없으니, 토큰이 맞으면 피해자가 직접 보낸 요청이라고 볼 수 있다.

[CSRF 문제 12개](/write-up/portswigger/csrf/) 중 토큰을 쓰는 문제는 다섯 개다. 다섯 문제 모두 토큰을 비교하지만, 비교하는 조건과 대상이 조금씩 다르다.

| 서버가 확인한 것 | 통과한 요청 |
| --- | --- |
| [`POST`일 때만 토큰을 비교](/write-up/portswigger/csrf/write-up-portswigger---csrf-where-token-validation-depends-on-request-method/) | 토큰 없이 보낸 `GET` |
| [파라미터가 있을 때만 비교](/write-up/portswigger/csrf/write-up-portswigger---csrf-where-token-validation-depends-on-token-being-present/) | `csrf`를 지운 `POST` |
| [발급한 적이 있는 토큰인지](/write-up/portswigger/csrf/write-up-portswigger---csrf-where-token-is-not-tied-to-user-session/) | 공격자 계정으로 받은 토큰 |
| [`csrfKey` 쿠키와 짝이 맞는지](/write-up/portswigger/csrf/write-up-portswigger---csrf-where-token-is-tied-to-non-session-cookie/) | 공격자의 `csrfKey`와 토큰 |
| [`csrf` 쿠키와 같은 값인지](/write-up/portswigger/csrf/write-up-portswigger---csrf-where-token-is-duplicated-in-cookie/) | 쿠키와 파라미터를 모두 `csrf`로 맞춘 요청 |

처음의 의문은 두 번째 줄에 해당한다. 서버는 토큰이 있으면 값을 비교했지만, 토큰이 반드시 있어야 하는지는 확인하지 않았다. 첫 번째 문제도 마찬가지로 `GET` 요청에는 비교하는 과정이 없다.

세 번째 문제부터는 토큰이 없으면 거부된다. 하지만 공격자도 자기 계정으로 로그인하면 정상적인 토큰을 받을 수 있다. 서버가 그 토큰을 누구에게 주었는지 확인하지 않으면, 공격자의 토큰을 피해자의 요청에 넣어도 통과한다.

---

## 피해자의 브라우저에 쿠키 심기

표의 아래쪽 두 문제는 토큰을 쿠키와 비교한다. 쿠키는 피해자의 브라우저에 있으니 공격자가 바꿀 수 없을 것 같다.

그런데 두 문제에는 검색어를 쿠키에 저장하는 기능이 있다.

```http
Set-Cookie: LastSearchTerm=csrf; Secure; HttpOnly
```

HTTP 헤더는 줄바꿈으로 나뉜다. 그래서 검색어에 줄바꿈(`%0D%0A`)을 넣으면 그 뒤가 새로운 헤더가 된다.

```text
/?search=csrf%3B%0D%0ASet-Cookie%3A+csrfKey%3D<공격자의 키>%3B+SameSite%3DNone
```

```http
Set-Cookie: LastSearchTerm=csrf;
Set-Cookie: csrfKey=<공격자의 키>; SameSite=None; Secure; HttpOnly
```

피해자가 이 주소를 한 번 요청하기만 하면 공격자가 정한 쿠키가 저장된다. 공격 페이지에서는 이 주소를 `<img>`로 부르고, 이미지가 아니어서 `onerror`가 실행되면 폼을 제출한다.

쿠키와 비교하는 방식은 공격자가 피해자의 쿠키를 바꿀 수 없다는 조건에서만 의미가 있다. 이메일 변경 기능만 보면 이상이 없는데, 검색 기능 때문에 그 조건이 깨진 것이다.

---

## 토큰이 없는데 막히는 요청

반대로 [토큰이 전혀 없는데도](/write-up/portswigger/csrf/write-up-portswigger---samesite-lax-bypass-via-method-override/) 폼을 자동으로 제출하는 방법이 통하지 않는 문제가 있다. 요청은 전송되지만 세션 쿠키가 붙지 않아서 서버가 피해자를 알아보지 못한다.

이번에는 서버가 아니라 브라우저가 막은 것이다. 쿠키의 `SameSite` 속성은 다른 사이트에서 시작된 요청에 쿠키를 붙일지 정한다. 어떤 요청에 쿠키가 붙는지 보기 위해 속성만 바꿔 가며 다른 사이트에서 요청을 보냈다.

| 다른 사이트에서 보낸 요청 | 미지정 | `Lax` | `Strict` |
| --- | :---: | :---: | :---: |
| 페이지 이동 (`GET`) | **O** | **O** | X |
| 폼 제출 (`POST`) | **O** | X | X |
| `<img>` | X | X | X |
| 대상 사이트의 302를 거친 이동 | **O** | **O** | X |
| 대상 사이트의 스크립트를 거친 이동 | **O** | **O** | **O** |
| 서브도메인에서 폼 제출 (`POST`) | **O** | **O** | **O** |

*쿠키가 붙으면 O. Chrome 156에서 쿠키를 받은 직후에 확인한 결과*

`Lax`에서도 페이지를 이동하는 `GET` 요청에는 쿠키가 붙는다. 그래서 [`Lax`가 적용된 문제](/write-up/portswigger/csrf/write-up-portswigger---samesite-lax-bypass-via-method-override/)는 이메일 변경을 `GET`으로 보내면 된다. 앞의 `GET` 문제에서는 `<img>` 하나로 충분했지만, 그 문제의 쿠키는 `SameSite=None`이었다. `Lax`에서는 페이지를 직접 이동시켜야 한다.  
서버가 `POST`만 받더라도, 주소에 `_method=POST`를 붙이면 `POST`로 처리하는 프레임워크가 있다.

```text
/my-account/change-email?_method=POST&email=csrf4%40csrf.com
```

그렇다면 `Strict`는 안전할까? 표의 아래 두 줄에서는 `Strict` 쿠키도 붙었다.

[댓글 확인 페이지](/write-up/portswigger/csrf/write-up-portswigger---samesite-strict-bypass-via-client-side-redirect/)는 3초 뒤에 `postId`로 만든 주소로 이동한다. 여기에 `../my-account/change-email…`을 넣으면 이메일 변경 주소로 이동하는데, 이 이동은 대상 사이트의 스크립트가 시작했으므로 `Strict` 쿠키가 붙는다. 서버가 302로 보낸 이동에는 붙지 않는다. 브라우저가 302는 다른 사이트에서 시작된 요청의 연장으로 처리하기 때문이다.

[채팅 문제](/write-up/portswigger/csrf/write-up-portswigger---samesite-strict-bypass-via-sibling-domain/)에서는 서브도메인을 이용한다. `SameSite`의 사이트는 도메인 전체를 기준으로 하므로 `cms-`로 시작하는 서브도메인도 같은 사이트다. CSS 파일의 응답 헤더에서 이 서브도메인을 찾았고, 그곳의 로그인 페이지에 있는 XSS로 피해자의 채팅 기록을 가져왔다.

두 문제 모두 요청을 시작할 자리를 대상 사이트의 다른 기능에서 찾았다.

---

## 2분 동안만 붙는 쿠키

표에는 이상한 칸이 하나 있다. `SameSite`를 지정하지 않고 폼을 제출한 칸이다. Chrome은 이런 쿠키를 `Lax`로 처리하는데, 결과는 `Lax`와 다르다.

쿠키를 받고 125초 뒤에 같은 폼을 제출하면 쿠키가 붙지 않는다. Chrome은 속성을 지정하지 않은 쿠키에 한해서, 만들어진 지 2분이 지나지 않았으면 다른 사이트의 `POST`에도 붙여 준다. 로그인 도중에 다른 사이트를 거쳐 `POST`로 돌아오는 기능이 깨지지 않게 하려는 [임시 규칙](https://datatracker.ietf.org/doc/html/draft-ietf-httpbis-rfc6265bis-22#name-lax-allowing-unsafe-enforce)이다.

피해자가 언제 로그인했는지는 알 수 없으니 2분 안에 공격하기는 어렵다. 그러면 쿠키를 다시 받게 만들면 2분도 다시 시작될까?

[이 문제](/write-up/portswigger/csrf/write-up-portswigger---samesite-lax-bypass-via-cookie-refresh/)를 풀 때 명세부터 찾아보았다. [명세](https://datatracker.ietf.org/doc/html/draft-ietf-httpbis-rfc6265bis-22#name-storage-model)에는 같은 쿠키를 다시 받으면 새 쿠키가 이전 쿠키의 생성 시각을 그대로 물려받는다고 되어 있다. 이대로라면 다시 받아도 2분은 늘어나지 않는다.

하지만 명세만으로는 브라우저가 정확히 어떤 조건에서 어떻게 동작하는지 알기 어려웠다. 나는 소프트웨어공학을 전공해서, 말로 된 설명보다 코드로 보는 편이 확실하고 명확하다. 그래서 Chromium의 [구현 코드](https://github.com/chromium/chromium/blob/cacf92d40170916473d72b4de58b6f9594687e37/net/cookies/cookie_monster.cc#L1609-L1610)를 확인했다.

```cpp
if (deletion_candidate->IsValueEqual(cookie_being_set)) {
  creation_date_to_inherit = deletion_candidate->CreationDate();
```

이전 쿠키와 값이 같을 때만 생성 시각을 물려받는다. 값이 달라지면 새로 만든 쿠키로 처리되어 2분이 다시 시작된다.

| 폼을 제출하기 전에 한 일 | 쿠키 |
| --- | --- |
| 쿠키를 받은 직후 | **붙음** |
| 제한 시간이 지난 뒤 | 안 붙음 |
| 제한 시간이 지난 뒤 같은 값으로 다시 받음 | 안 붙음 |
| 제한 시간이 지난 뒤 다른 값으로 다시 받음 | **붙음** |

*Chrome 156에서 2분을 10초로 줄이는 시험용 설정을 켜고 확인한 결과*

이 문제의 사이트는 `/social-login`에 들어가면 비밀번호를 다시 묻지 않고 새로운 세션 쿠키를 준다. 피해자가 페이지를 클릭할 때 이 주소를 새 창으로 열고, 5초 뒤에 폼을 제출하면 이메일이 바뀐다.

---

## Referer가 없으면 통과한다

토큰 대신 요청이 어느 페이지에서 왔는지를 확인하는 문제도 있다. `Referer`를 다른 도메인으로 바꾸면 `Invalid referer header`로 거부된다.

그런데 [`Referer` 헤더를 지우면](/write-up/portswigger/csrf/write-up-portswigger---csrf-where-referer-validation-depends-on-header-being-present/) 통과한다. 처음에 본 토큰 문제와 같은 구조다. 있으면 값을 비교하고, 없으면 비교하지 않는다.

`Referer`는 스크립트에서 원하는 값으로 바꿀 수 없지만, 보내지 않게 할 수는 있다. 공격자의 페이지에서 요청을 보내면서 확인한 결과는 다음과 같다.

| `fetch()`에 지정한 옵션 | 서버가 받은 `Referer` |
| --- | --- |
| 없음 | 공격자의 도메인 |
| `headers`에 대상 사이트의 `Referer` | 공격자의 도메인 |
| `referrerPolicy: 'no-referrer'` | 없음 |
| `referrerPolicy: 'unsafe-url'` | 공격자의 도메인과 경로 |

*Chrome 156에서 다른 도메인으로 `POST` 요청을 보낸 결과*

마지막 줄은 [헤더를 지워도 거부하는 문제](/write-up/portswigger/csrf/write-up-portswigger---csrf-with-broken-referer-validation/)에서 쓴다. 이 문제는 `Referer`에 대상 도메인이 들어 있는지만 확인하므로, 공격 페이지의 경로를 대상 도메인과 같은 이름으로 만들면 통과한다. 기본 설정에서는 경로가 빠지고 도메인만 전송되기 때문에 `unsafe-url`을 함께 지정해야 한다.

---

## 토큰이 보이면 보내 볼 요청

값을 바꿔서 거부되는 것까지만 확인하면 앞의 토큰 문제 다섯 개를 모두 놓친다. 토큰이 있는 요청이라면 최소한 다음 다섯 가지는 보내 보아야 한다.

| 보내 볼 요청 | 통과하면 알 수 있는 것 |
| --- | --- |
| 토큰 파라미터를 이름까지 지운다 | 토큰이 있을 때만 비교한다 |
| `GET`으로 바꾸고 토큰을 뺀다 | 메서드에 따라 비교하지 않는다 |
| 다른 계정에서 받은 토큰을 넣는다 | 누구의 토큰인지 확인하지 않는다 |
| 토큰과 관련된 쿠키도 함께 바꾼다 | 세션이 아닌 쿠키와 비교한다 |
| `Referer`를 지우거나 경로에 도메인을 넣는다 | 헤더가 없거나 문자열만 맞아도 통과한다 |

여기서 통과했다면 세션 쿠키의 `SameSite`를 확인한다. 토큰을 지운 요청이 Burp에서 성공했더라도 브라우저가 쿠키를 붙이지 않으면 실제 공격은 되지 않는다.  
사이트에 XSS가 있다면 순서가 달라진다. 같은 사이트에서 실행되는 스크립트는 [피해자의 토큰을 직접 읽을 수 있다](/write-up/portswigger/xss/write-up-portswigger---exploiting-xss-to-bypass-csrf-defenses/).

확인할 때 헷갈리기 쉬운 결과도 두 가지 있었다. `fetch()`로 보낸 요청은 콘솔에 CORS 오류가 떠도 서버에서는 이미 처리되었을 수 있다. 반대로 요청이 통과했는데 이메일이 바뀌지 않았다면, 앞에서 [이미 사용한 주소](/write-up/portswigger/csrf/write-up-portswigger---csrf-vulnerability-with-no-defenses/)인지 먼저 확인한다.

---

## 마치며

처음 요청에서 서버는 토큰이 틀렸는지만 확인했다. 토큰이 반드시 있어야 한다는 조건은 어디에도 없었다.  
나머지 토큰 문제에서도 비교는 이루어졌다. 다만 그 토큰을 지금 요청한 사용자에게 준 것인지까지는 이어지지 않았다.

`Referer`에서도 헤더가 없으면 통과했고, `SameSite`에서는 지정하지 않은 쿠키에만 2분의 예외가 있었다. 값이 틀렸을 때보다 값이 없을 때 어떻게 처리하는지가 결과를 갈랐다.  
그래서 거부 응답을 받았다면, 그 값을 지웠을 때도 같은 응답이 나오는지까지 보아야 막혀 있다고 말할 수 있다.

막는 쪽에서는 토큰을 세션에 묶어 저장하고, 상태를 바꾸는 요청이라면 메서드와 관계없이 토큰이 없을 때도 거부해야 한다. 세션 쿠키의 `SameSite`는 브라우저의 기본값에 맡기지 말고 직접 지정하는 편이 낫다.

---

> 참고자료  
> https://portswigger.net/web-security/csrf  
> https://portswigger.net/web-security/csrf/bypassing-token-validation  
> https://portswigger.net/web-security/csrf/bypassing-samesite-restrictions  
> https://datatracker.ietf.org/doc/html/draft-ietf-httpbis-rfc6265bis-22  
> https://github.com/chromium/chromium/blob/cacf92d40170916473d72b4de58b6f9594687e37/net/cookies/cookie_monster.cc
