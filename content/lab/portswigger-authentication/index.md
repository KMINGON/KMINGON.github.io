+++
date = '2026-07-12T14:00:00+09:00'
draft = false
title = '[Lab] PortSwigger Authentication - 로그인부터 2단계 인증까지의 우회 분석'
summary = "PortSwigger Authentication 14문제에서 로그인 문구, 응답 시간, 계정 잠금, 비밀번호 변경, 2단계 인증이 어떤 힌트를 주었는지 비교하고 진단할 때 확인할 곳을 정리"
toc = true
tags = ["Authentication", "Username Enumeration", "Brute Force", "Multi-Factor Authentication", "PortSwigger"]
aliases = ['/note/note-portswigger---authentication-토픽-정리-및-실습/']
+++

---

## 들어가며

로그인에 실패하면 대부분의 사이트는 “아이디 또는 비밀번호가 올바르지 않습니다”라고 알려 준다. 둘 중 무엇이 틀렸는지는 말해 주지 않아서, 가입한 아이디가 기억나지 않을 때는 꽤 불편하다.

PortSwigger의 [Authentication 첫 문제](/write-up/portswigger/authentication/write-up-portswigger---username-enumeration-via-different-responses/)는 이를 구분해서 알려 준다. 없는 아이디에는 `Invalid username`, 있는 아이디에는 `Incorrect password`가 나온다.  
이 문제에서 주어지는 아이디 후보는 101개, 비밀번호 후보는 100개다. 짝을 모두 맞춰 보려면 10,100번을 시도해야 하지만, 아이디를 먼저 찾고 나서 비밀번호를 찾으면 많아야 201번이면 끝난다.

그래서 문구를 하나로 합친 것인데, [나머지 문제들](/write-up/portswigger/authentication/)은 문구가 같아도 풀린다.

> 어느 쪽이 틀렸는지 알려 주지 않는데, 힌트는 어디서 나온 걸까?

---

## 똑같아 보이는 문구

[다음 문제](/write-up/portswigger/authentication/write-up-portswigger---username-enumeration-via-subtly-different-responses/)는 어떤 아이디를 넣어도 `Invalid username or password.`가 나온다. 눈으로는 차이가 없어서, 후보를 모두 보낸 뒤 Turbo Intruder로 다른 응답과 가장 다른 것을 찾았다.

```text
Invalid username or password.
Invalid username or password
```

`arcsight`를 넣었을 때만 마침표가 없다. 있는 아이디와 없는 아이디를 처리하는 코드가 나뉘어 있고, 한쪽 문구에서 마침표가 빠진 것으로 추측된다.

그렇다면 글자 하나까지 똑같이 맞추면 될까? [응답 시간 문제](/write-up/portswigger/authentication/write-up-portswigger---username-enumeration-via-response-timing/)는 문구도 길이도 같다. 대신 비밀번호를 아주 길게 넣으면 `arcsight`의 응답만 늦게 온다.  
아이디가 없으면 바로 실패로 끝나지만, 아이디가 있으면 입력한 비밀번호를 확인하는 과정을 한 번 더 거치기 때문이다. 화면에 나오는 것을 모두 같게 만들어도 서버가 한 일의 양은 달랐다.

---

## 계정이 잠기면 알 수 있는 것

비밀번호를 계속 틀리면 계정을 잠그는 사이트가 많다. 더 시도할 수 없게 하니, 아이디를 알아내는 것도 막아 줄 것 같다.

[계정 잠금 문제](/write-up/portswigger/authentication/write-up-portswigger---username-enumeration-via-account-lock/)에서 아이디 후보를 한 번씩 보내면 응답이 모두 같다. 그런데 같은 아이디로 다섯 번씩 보내면 `agenda`에서만 다른 문구가 나온다.

```text
You have made too many incorrect login attempts. Please try again in 1 minute(s).
```

없는 계정은 잠글 수 없다. 잠겼다는 안내가 나온 것만으로 `agenda`가 실제로 있는 계정이라는 사실이 드러난다.

아이디는 알아냈지만 계정이 잠겼으니 비밀번호는 더 시도할 수 없을 것 같다. 그래도 후보 100개를 그대로 보내 보면, `amanda`를 넣었을 때만 잠금 안내가 나오지 않는다. 로그인은 막았지만 비밀번호가 맞는지는 계속 확인하고 있었고, 그 결과가 응답에 남은 것이다.

14문제 중에서 이 문제가 가장 흥미로웠다. 공격을 막으려고 넣은 기능이 아이디를 알려 주었고, 잠긴 뒤에도 비밀번호까지 알려 주었기 때문이다.

---

## 무엇을 한 번으로 세었나

위 문제에서는 시도 횟수를 제한해도 응답이 힌트를 주었다. 제한 자체를 지나가는 문제도 세 개 있다. 세 서버 모두 실패한 횟수를 세지만, 세는 기준이 다르다.

| 서버가 횟수를 센 방법 | 제한을 지나간 요청 |
| --- | --- |
| [`X-Forwarded-For`에 적힌 IP별로 센다](/write-up/portswigger/authentication/write-up-portswigger---username-enumeration-via-response-timing/) | 요청마다 다른 IP를 적는다 |
| [로그인에 성공하면 0으로 되돌린다](/write-up/portswigger/authentication/write-up-portswigger---broken-brute-force-protection-ip-block/) | 두 번 틀릴 때마다 내 계정으로 로그인한다 |
| [요청 하나를 한 번으로 센다](/write-up/portswigger/authentication/write-up-portswigger---broken-brute-force-protection-multiple-credentials-per-request/) | 비밀번호를 배열로 한꺼번에 보낸다 |

`X-Forwarded-For`는 프록시가 원래 사용자의 IP를 알려 줄 때 쓰는 헤더지만, 사용자가 직접 적어 보낼 수도 있다. 그래서 요청마다 숫자를 바꾸면 매번 처음 온 사람으로 세어진다.

두 번째 문제에서는 이 헤더가 통하지 않는다. 네 번째 실패부터 차단되는데, 성공하면 횟수가 초기화되는 것을 이용했다. `carlos`로 두 번 틀리고 `wiener`로 한 번 성공하는 순서를 반복하면 차단될 만큼 쌓이지 않는다.

세 번째 문제는 로그인 정보를 JSON으로 보낸다. JSON에는 값 여러 개를 배열로 넣을 수 있다.

```json
{
  "username": "carlos",
  "password": ["123456", "password", "12345678", "…"]
}
```

서버는 배열에 있는 비밀번호를 모두 확인하면서도 요청은 한 번으로 세었다. 후보 전체를 넣은 요청 하나로 로그인된다.

---

## 로그인 화면 밖에서 비밀번호를 확인하는 곳

로그인 화면에 빈틈이 없으면 어떨까? [비밀번호 변경 문제](/write-up/portswigger/authentication/write-up-portswigger---password-brute-force-via-password-change/)는 로그인 화면을 쓰지 않는다. 비밀번호를 바꿀 때도 현재 비밀번호가 맞는지 확인하기 때문이다.

이 요청에는 `username`이 들어 있어서 `carlos`로 바꿔 보낼 수 있다. 새 비밀번호 두 칸을 일부러 다르게 넣으면 응답이 이렇게 나뉜다.

| 현재 비밀번호 | 응답 |
| --- | --- |
| 틀림 | `Current password is incorrect` |
| 맞음 | `New passwords do not match` |

새 비밀번호가 서로 달라서 실제로 변경되지는 않는다. 로그아웃되지도 않으니, 현재 비밀번호가 맞을 때까지 계속 보낼 수 있다.

로그인 상태를 유지하는 쿠키도 비밀번호를 확인하는 곳이 된다. [Stay logged in 문제](/write-up/portswigger/authentication/write-up-portswigger---brute-forcing-a-stay-logged-in-cookie/)의 쿠키를 base64로 디코딩하면 다음 값이 나온다.

```text
wiener:51dc30ddc473d43a6011e9ebba6ca770
```

뒤쪽은 `wiener`의 비밀번호 `peter`를 MD5로 해시한 값이다. 비밀번호 후보마다 `carlos`의 쿠키를 만들어 계정 페이지에 보내면, 로그인 화면을 거치지 않고 비밀번호를 맞혀 볼 수 있다.  
[이 쿠키를 XSS로 훔친 경우](/write-up/portswigger/authentication/write-up-portswigger---offline-password-cracking/)에는 서버에 보낼 필요도 없다. 내 컴퓨터에서 후보를 해시해 비교하면 되므로 횟수를 제한할 방법이 없다.

---

## 비밀번호를 몰라도 되는 요청

비밀번호를 잊은 사람도 계정을 쓸 수 있어야 하므로, 재설정 기능은 처음부터 비밀번호 없이 동작한다. 대신 이메일로 보낸 토큰을 확인한다.

토큰은 무작위로 만든 긴 값이라 맞히기 어렵다. 두 문제 모두 토큰은 그대로 두고 그 주변을 바꾼다.

[첫 번째 문제](/write-up/portswigger/authentication/write-up-portswigger---password-reset-broken-logic/)는 새 비밀번호를 보내는 요청에 `username`이 함께 들어 있다. 내 이메일로 받은 토큰을 쓰면서 `username`만 `carlos`로 바꾸면 `carlos`의 비밀번호가 바뀐다. 서버는 토큰이 유효한지만 확인하고 누구에게 보낸 토큰인지는 확인하지 않았다.

[두 번째 문제](/write-up/portswigger/authentication/write-up-portswigger---password-reset-poisoning-via-middleware/)는 이메일에 적힐 링크의 주소를 바꾼다. 재설정을 요청할 때 `X-Forwarded-Host`에 공격자의 도메인을 적으면, `carlos`는 진짜 토큰이 붙은 공격자의 링크를 받는다. 링크를 누르는 순간 토큰이 공격자의 서버에 기록된다.

---

## 2단계 인증이 남아 있다면

지금까지의 방법으로 비밀번호를 알아냈더라도 2단계 인증이 있으면 코드가 하나 더 필요하다. 그런데 세 문제 모두 코드를 받지 않고 들어갈 수 있다.

| 문제 | 코드를 받지 않고 들어간 방법 |
| --- | --- |
| [simple bypass](/write-up/portswigger/authentication/write-up-portswigger---2fa-simple-bypass/) | 코드 입력 화면에서 `/my-account`로 바로 이동한다 |
| [broken logic](/write-up/portswigger/authentication/write-up-portswigger---2fa-broken-logic/) | `verify=carlos` 쿠키만 보내 코드를 처음부터 대입한다 |
| [brute-force](/write-up/portswigger/authentication/write-up-portswigger---2fa-bypass-using-a-brute-force-attack/) | 틀릴 때마다 다시 로그인하며 코드를 대입한다 |

첫 번째 문제는 비밀번호만 맞으면 이미 로그인된 상태가 된다. 코드 입력 화면은 그다음에 나오는 페이지일 뿐이어서 건너뛸 수 있다.

두 번째 문제에서는 누구의 코드를 확인할지 `verify` 쿠키로 정한다. 세션 쿠키를 지워도 처리되기 때문에 `carlos`의 비밀번호를 몰라도 코드를 대입할 수 있다. 코드는 네 자리 숫자라 많아야 10,000번이다.

마지막 문제는 대입을 어렵게 만들어 두었다. 한 번 틀리면 로그아웃되고, 요청마다 CSRF 토큰도 바뀐다. 처음에는 횟수를 제한하는 것처럼 보이지만, 다시 로그인하면 또 시도할 수 있다.  
그래서 응답에서 새 세션과 토큰을 꺼내 다음 요청에 넣는 과정을 스크립트로 이어 붙였다. 코드 `0912`에서 로그인될 때까지 틀린 코드마다 요청이 세 번씩, 모두 2,737번 필요했다. 요청 수가 늘어났을 뿐 시도할 수 있는 횟수는 줄지 않았다.

---

## 진단할 때 확인할 곳

로그인 기능은 다른 취약점보다 조심해서 확인해야 한다. 실제 사용자의 계정이 잠길 수 있고, 많은 요청은 서비스에도 부담이 된다.  
그래서 대입을 끝까지 성공시키는 것보다, 제한이 있는지와 응답에 차이가 있는지를 적은 횟수로 확인하는 편이 맞다고 본다. 테스트 계정으로만 확인하고, 잠금이나 대입 시험이 필요하면 시간과 횟수를 담당자와 먼저 정한다.

| 보내 볼 요청 | 비교할 것 |
| --- | --- |
| 있는 아이디와 없는 아이디로 한 번씩 로그인 | 문구, 응답 길이, 시간 |
| 테스트 계정으로 정한 횟수만큼 실패 | 막히는 횟수, 성공하면 초기화되는지 |
| 잠긴 계정에 맞는 비밀번호와 틀린 비밀번호 | 두 응답이 같은지 |
| 비밀번호 변경·재설정의 `username`을 다른 테스트 계정으로 | 누구의 비밀번호가 바뀌는지 |
| 로그인 유지 쿠키를 base64로 디코딩 | 아이디나 해시가 들어 있는지 |
| 2단계 코드를 넣지 않고 다음 페이지로 이동 | 페이지가 열리는지 |

아이디와 비밀번호 후보를 모두 넣어 보지 않아도, 두 응답의 차이만 확인되면 취약하다고 설명할 수 있다.

---

## 마치며

힌트는 서버가 아이디나 비밀번호를 확인하는 곳마다 나왔다.  
마침표 하나, 늦게 온 응답, 잠금 안내, 비밀번호 변경의 오류 메시지가 모두 `Incorrect password`와 같은 역할을 했다.

“아이디 또는 비밀번호가 올바르지 않습니다”라는 문구는 그중 한 곳만 막아 준다. 로그인 화면의 횟수를 제한해도 비밀번호 변경이나 로그인 유지 쿠키에 제한이 없으면 그곳에서 이어서 시도할 수 있다.  
그래서 로그인 기능을 진단한다면, 이 서비스에서 비밀번호를 확인하는 곳이 모두 몇 군데인지부터 세어 보는 것이 순서일 것 같다.

---

> 참고자료  
> https://portswigger.net/web-security/authentication  
> https://portswigger.net/web-security/authentication/password-based  
> https://portswigger.net/web-security/authentication/multi-factor  
> https://portswigger.net/web-security/authentication/other-mechanisms
