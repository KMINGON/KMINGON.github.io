+++
date = '2026-07-06T14:00:00+09:00'
draft = false
title = '[Lab] PortSwigger Access Control - 서버의 권한 판단 기준 분석'
summary = "PortSwigger Access Control 13문제에서 서버가 권한을 판단할 때 확인한 값과 확인하지 않은 값을 비교하고, 같은 요청을 세션만 바꿔 보내는 진단 순서를 정리"
toc = true
tags = ["Access Control", "Authorization", "IDOR", "Privilege Escalation", "PortSwigger"]
aliases = ['/note/note-portswigger---access-control-토픽-정리-및-실습/']
+++

---

## 들어가며

일반 계정으로 로그인하면 관리자 메뉴는 보이지 않는다. 메뉴가 없으니 그 기능도 쓸 수 없는 것처럼 보인다.

그런데 PortSwigger의 [Access Control 첫 문제](/write-up/portswigger/access-control/write-up-portswigger---unprotected-admin-functionality/)에서는 `robots.txt`에 관리자 페이지의 주소가 적혀 있다.

```text
User-agent: *
Disallow: /administrator-panel
```

이 주소를 열면 로그인도 하지 않았는데 사용자 관리 화면이 나오고, 다른 사용자를 삭제할 수도 있다.

> 서버는 무엇을 보고 이 요청을 관리자의 요청이라고 판단한 걸까?

---

## 주소를 알고 있으면 관리자

첫 문제에서 서버가 확인한 것은 아무것도 없다. 주소를 아는 사람은 관리자뿐일 것이라는 예상만 있었다.

그렇다면 주소를 맞힐 수 없게 만들면 될까? [다음 문제](/write-up/portswigger/access-control/write-up-portswigger---unprotected-admin-functionality-with-unpredictable-url/)의 관리자 주소는 `/admin-chaer7`이고 `robots.txt`에도 없다. 하지만 모든 사용자가 받는 페이지에 다음 스크립트가 들어 있다.

```javascript
var isAdmin = false;
if (isAdmin) {
   …
   adminPanelTag.setAttribute('href', '/admin-chaer7');
```

`isAdmin`이 `false`라서 화면에 링크가 만들어지지 않을 뿐, 주소는 이미 브라우저에 전달되었다. 화면에 보이지 않는 것과 접근할 수 없는 것은 따로 확인해야 한다.

---

## 요청에 적힌 역할

그러면 서버가 관리자인지를 확인하기만 하면 될까? [세 번째 문제](/write-up/portswigger/access-control/write-up-portswigger---user-role-controlled-by-request-parameter/)의 서버는 로그인할 때 쿠키를 두 개 준다.

```http
Set-Cookie: Admin=false; Secure; HttpOnly
Set-Cookie: session=<session>; Secure; HttpOnly; SameSite=None
```

`/admin`을 열 때 서버는 `Admin` 쿠키를 확인한다. 하지만 쿠키는 브라우저가 보내는 값이라 `Admin=true`로 바꿔 보내면 관리자 화면이 열린다. `HttpOnly`는 스크립트가 쿠키를 읽지 못하게 할 뿐, 사용자가 요청을 직접 고치는 것은 막지 않는다.

[네 번째 문제](/write-up/portswigger/access-control/write-up-portswigger---user-role-can-be-modified-in-user-profile/)는 역할을 쿠키에 넣지 않고 서버에 저장한다. 요청을 고쳐도 서버에 있는 값은 바뀌지 않으니 안전해 보인다.  
그런데 이메일을 바꾸는 요청을 보내면 응답에 보낸 적 없는 값이 하나 들어 있다.

```json
{
  "username": "wiener",
  "email": "access@a.com",
  "apikey": "wsyacnhEunYlN6UKGCbbQzdV6f5jb2Ds",
  "roleid": 1
}
```

응답에 `roleid`가 있다면, 요청에 `roleid`를 넣었을 때 서버가 그 값도 저장하지 않을까?

```json
{
  "email": "access@a.com",
  "roleid": 2
}
```

실제로 `roleid`가 `2`로 바뀌고 `/admin`이 열린다. 서버는 저장된 역할을 제대로 확인했다. 문제는 그 역할을 이메일 변경 기능으로 바꿀 수 있었다는 데 있다.

---

## 누구인지는 알고 있었다

역할이 필요 없는 기능에서도 같은 일이 생긴다. 로그인하면 내 계정 페이지는 `/my-account?id=wiener`로 열린다.

[여기서 `id`를 `carlos`로 바꾸면](/write-up/portswigger/access-control/write-up-portswigger---user-id-controlled-by-request-parameter/) 세션 쿠키는 그대로인데 `carlos`의 API Key가 나온다. 서버는 세션 쿠키로 이 요청이 `wiener`의 것임을 알 수 있었다. 그런데 어떤 계정을 보여 줄지는 `id`로 정했고, 두 값이 같은 사람인지는 비교하지 않았다.

`id`가 짐작할 수 없는 값이면 막을 수 있을까? [GUID를 쓰는 문제](/write-up/portswigger/access-control/write-up-portswigger---user-id-controlled-by-request-parameter-with-unpredictable-user-ids/)에서는 값을 맞힐 수 없지만, `carlos`가 쓴 블로그 글의 작성자 링크에 그의 GUID가 들어 있다.

```html
<a href="/blogs?userId=1c7e9576-441a-4a38-b09b-2704c729f1dd">carlos</a>
```

[채팅 기록을 내려받는 문제](/write-up/portswigger/access-control/write-up-portswigger---insecure-direct-object-references/)는 파일 이름이 `2.txt`다. `1.txt`를 요청하면 다른 사람의 대화가 나오고, 그 안에 비밀번호가 있다.

다른 사용자의 정보를 보는 데서 끝나지 않는 경우도 있다. [비밀번호 변경 폼에 현재 비밀번호가 채워져 있는 문제](/write-up/portswigger/access-control/write-up-portswigger---user-id-controlled-by-request-parameter-with-password-disclosure/)에서는 화면에 점으로 표시되지만 HTML에는 `value='…'`로 들어 있다. `id`를 `administrator`로 바꾸면 관리자의 비밀번호가 나오고, 그대로 관리자로 로그인할 수 있다.

---

## 302로 막았는데 데이터는 나갔다

지금까지의 문제는 서버가 권한을 확인하지 않았다. 그런데 [이 문제](/write-up/portswigger/access-control/write-up-portswigger---user-id-controlled-by-request-parameter-with-data-leakage-in-redirect/)에서는 `id`를 `carlos`로 바꾸자 로그인 페이지로 돌아간다. 화면만 보면 제대로 막은 것이다.

프록시에서 응답을 확인하면 다르다.

```http
HTTP/2 302 Found
Location: /login
Content-Length: 3749
```

다른 페이지로 보내는 응답인데 본문이 3,749바이트나 된다. 본문에는 `carlos`의 계정 페이지가 그대로 있다.

```html
<p>Your username is: carlos</p>
<div>Your API Key is: lvPhkxPDILikqbnwzeDfbFeQaO3y0jKZ</div>
```

브라우저는 302를 받으면 본문을 보여 주지 않고 바로 이동한다. 그래서 브라우저만 보면 서버가 데이터를 보냈다는 사실을 알 수 없다. 이 서버는 접근하면 안 되는 요청이라는 것까지 판단했지만, 그때는 이미 페이지를 만든 뒤였다.

---

## 검사는 있는데 지나간 요청

남은 네 문제는 모두 관리자 기능에 검사가 있다. 일반 계정으로 평범하게 요청하면 거부된다. 어떤 요청이 검사를 지나갔는지 나란히 놓으면 다음과 같다.

| 서버가 검사한 것 | 지나간 요청 |
| --- | --- |
| [앞단 프록시가 본 주소](/write-up/portswigger/access-control/write-up-portswigger---url-based-access-control-can-be-circumvented/) | 주소는 `/`, 헤더에 `X-Original-URL: /admin` |
| [`POST` 요청](/write-up/portswigger/access-control/write-up-portswigger---method-based-access-control-can-be-circumvented/) | 같은 내용의 `OPTIONS` 요청 |
| [역할을 바꾸는 첫 요청](/write-up/portswigger/access-control/write-up-portswigger---multi-step-process-with-no-access-control-on-one-step/) | `confirmed=true`를 붙인 확인 요청 |
| [`Referer`가 `/admin`인지](/write-up/portswigger/access-control/write-up-portswigger---referer-based-access-control/) | `Referer`를 `/admin`으로 적은 일반 계정의 요청 |

첫 번째 문제에서는 앞에 있는 프록시가 `/admin`으로 가는 요청을 막는다. 그런데 뒤에 있는 애플리케이션은 `X-Original-URL` 헤더가 있으면 그 주소로 요청을 처리한다. 프록시는 `/`를 확인하고 통과시켰고, 애플리케이션은 `/admin`을 실행했다.

```http
GET /?username=carlos HTTP/2
X-Original-URL: /admin/delete
```

두 번째와 세 번째 문제는 역할을 바꾸는 같은 기능에 요청하는 방법이 여러 개 있고, 그중 하나에만 검사가 있다. 확인 단계의 요청은 앞 단계를 거쳐야만 보낼 수 있을 것 같지만, 서버에서는 각각 독립된 요청이다. 앞 단계 없이 다음 요청만 보내도 `wiener`가 관리자가 된다.

```http
POST /admin-roles HTTP/2
Cookie: session=<wiener의 세션>

action=upgrade&confirmed=true&username=wiener
```

[CSRF 문제](/lab/portswigger-csrf/)에서 `POST`일 때만 토큰을 검증하던 것과 같은 구조다.

마지막 문제는 `/admin` 페이지에서 온 요청인지 `Referer`로 확인한다. `/admin`은 관리자만 열 수 있으니 거기서 온 요청도 관리자의 것이라고 본 것이다. 하지만 `Referer`도 요청에 적어 보내는 값이라, 프록시에서 `/admin`이라고 적으면 통과한다.

---

## 같은 요청을 세션만 바꿔 보낸다

앞의 문제들은 화면만 봐서는 찾기 어렵다. 메뉴는 보이지 않고, 로그인 페이지로 돌아가고, 일반 계정으로는 거부되는 화면이 나온다.

그래서 나는 권한을 진단할 때 계정을 두 개 이상 준비하고, 한 계정으로 보낸 요청을 다른 계정의 세션으로 바꿔 그대로 다시 보내는 것이 가장 확실하다고 생각한다. 숨은 주소를 추측하는 것보다 실제로 있는 기능을 빠짐없이 확인할 수 있기 때문이다.

관리자 계정으로 기능을 하나씩 사용해 요청을 모아 두었다면, 요청마다 다음과 같이 하나씩만 바꿔 본다.

| 바꿔 볼 것 | 확인할 것 |
| --- | --- |
| 세션 쿠키를 지운다 | 로그인하지 않아도 처리되는지 |
| 일반 계정의 세션을 넣는다 | 역할을 확인하는지 |
| 같은 역할의 다른 계정 세션을 넣는다 | 데이터의 주인을 확인하는지 |
| 메서드를 바꾼다 | 다른 메서드에도 검사가 있는지 |
| 여러 단계 중 마지막 요청만 보낸다 | 단계마다 검사가 있는지 |
| 응답에만 있던 필드를 요청에 넣는다 | 바꾸면 안 되는 값까지 저장하는지 |

결과를 볼 때는 상태 코드와 함께 응답 본문의 길이도 비교한다. 302나 403이어도 본문에 데이터가 있을 수 있고, 200이어도 내용은 오류 메시지일 수 있다.  
이 확인은 성공하면 실제로 계정이 삭제되거나 권한이 바뀐다. 삭제나 역할 변경은 진단용으로 받은 계정만 대상으로 해야 한다.

관리자 계정을 받지 못했다면 `robots.txt`와 스크립트에서 주소를 찾는 일부터 시작하게 된다. 찾은 주소마다 위의 표를 똑같이 적용하면 된다.

---

## 마치며

처음의 질문으로 돌아가면, 서버가 관리자라고 판단할 때 본 것은 주소, `Admin` 쿠키, `Referer`처럼 요청을 보내는 사람이 정할 수 있는 값이었다.  
다른 사용자의 데이터를 보여 줄 때도 `id`와 파일 이름을 보았고, 검사가 있을 때는 검사하지 않는 메서드와 단계가 남아 있었다.

대부분의 문제에서 서버는 세션 쿠키로 누가 요청했는지 알 수 있었다. 빠진 것은 그 사람이 이 일을 해도 되는지를 비교하는 과정이었다.  
그래서 권한은 세션에 연결된 사용자를 기준으로, 데이터를 꺼내거나 바꾸는 코드 바로 앞에서 확인해야 한다고 생각한다. 그 자리에 있으면 주소나 메서드, 단계를 바꿔도 같은 검사를 거치게 된다.

---

> 참고자료  
> https://portswigger.net/web-security/access-control  
> https://portswigger.net/web-security/access-control/idor  
> https://owasp.org/Top10/A01_2021-Broken_Access_Control/
