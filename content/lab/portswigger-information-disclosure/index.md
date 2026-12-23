+++
date = '2026-08-01T15:30:00+09:00'
draft = false
title = '[Lab] PortSwigger Information Disclosure - 노출된 정보와 후속 공격 분석'
summary = "PortSwigger Information Disclosure 5문제에서 노출된 정보가 다음 공격으로 이어지는 과정을 따라가고, 진단에서 위험도를 판단하는 기준을 정리"
toc = true
tags = ["Information Disclosure", "Sensitive Data Exposure", "Debugging", "Version Control", "PortSwigger"]
aliases = ['/note/portswigger-information-disclosure/']
+++

---

## 들어가며

상품 페이지의 `productId`에 숫자 대신 `x`를 넣으면 [오류 화면](/write-up/portswigger/information-disclosure/information-disclosure-in-error-messages/)에 긴 스택 트레이스가 나온다. 마지막 줄에는 사용 중인 프레임워크의 이름과 버전이 적혀 있다.

```text
Apache Struts 2 2.3.31
```

이 문제는 버전 번호를 찾아 제출하면 끝난다. 하지만 이 번호로 로그인을 할 수 있는 것도 아니고, 다른 사용자의 정보를 볼 수 있는 것도 아니다.

> 버전 번호가 보이는 것이 왜 취약점일까?

---

## 버전 번호로 찾은 취약점

버전 번호로 할 수 있는 일은 검색이다. Struts의 보안 공지 중 [S2-045](https://cwiki.apache.org/confluence/display/WW/S2-045)에는 다음과 같이 적혀 있다.

| 항목 | 내용 |
| --- | --- |
| 영향을 받는 버전 | 2.3.5 ~ 2.3.31, 2.5 ~ 2.5.10 |
| 고쳐진 버전 | 2.3.32, 2.5.10.1 |
| 영향 | `Content-Type` 헤더로 원격 코드 실행 |

2.3.31은 영향을 받는 범위의 마지막 버전이다. 오류 화면에 적힌 숫자 하나로 어떤 공격을 시도해 볼지가 정해진 셈이다.

물론 버전이 범위에 들어간다고 해서 반드시 공격이 되는 것은 아니다. 이 취약점은 Jakarta Multipart 파서를 쓸 때 해당하고, 번호는 그대로 두고 수정만 적용한 서버도 있을 수 있다. 버전 번호는 취약하다는 증거보다 다음에 확인할 것을 알려 주는 정보에 가깝다.

---

## 바로 쓰는 정보와 이어서 쓰는 정보

[Information Disclosure 문제 5개](/write-up/portswigger/information-disclosure/)에서 노출된 것과 그것으로 한 일을 나란히 놓으면 다음과 같다.

| 노출된 것 | 그것으로 한 일 |
| --- | --- |
| [오류 화면의 프레임워크 버전](/write-up/portswigger/information-disclosure/information-disclosure-in-error-messages/) | 알려진 취약점을 찾을 수 있다 |
| [`phpinfo()`의 환경 변수](/write-up/portswigger/information-disclosure/information-disclosure-on-debug-page/) | 비밀키를 읽었다 |
| [백업 파일의 소스 코드](/write-up/portswigger/information-disclosure/source-code-disclosure-via-backup-files/) | 데이터베이스 비밀번호를 읽었다 |
| [`TRACE` 응답의 헤더 이름](/write-up/portswigger/information-disclosure/authentication-bypass-via-information-disclosure/) | 관리자 화면을 열었다 |
| [공개된 `.git` 폴더](/write-up/portswigger/information-disclosure/information-disclosure-in-version-control-history/) | 지운 비밀번호를 찾아 관리자로 로그인했다 |

비밀키와 비밀번호는 읽는 순간 바로 쓸 수 있다. 버전과 헤더 이름은 그 자체로는 쓸 데가 없고, 다음 행동으로 이어져야 의미가 생긴다.

그렇다고 비밀번호가 화면에 그냥 적혀 있던 것은 아니다. 두 번째와 세 번째 문제에서도 그 앞에는 별것 아닌 것처럼 보이는 정보가 하나씩 있었다.

---

## 비밀키보다 먼저 보인 것

[두 번째 문제](/write-up/portswigger/information-disclosure/information-disclosure-on-debug-page/)에서는 잘못된 값을 넣어도 자세한 오류가 나오지 않는다. 대신 페이지의 HTML에 주석이 하나 남아 있다.

```html
<!-- <a href=/cgi-bin/phpinfo.php>Debug</a> -->
```

화면에는 보이지 않지만 주석도 브라우저까지 전달된다. 이 주소를 열면 PHP의 설정과 환경 변수가 모두 나오는 `phpinfo()` 화면이 있고, 그 안에 `SECRET_KEY`가 있다.

[세 번째 문제](/write-up/portswigger/information-disclosure/source-code-disclosure-via-backup-files/)의 `robots.txt`에는 검색 엔진이 수집하지 말라고 적어 둔 `/backup` 폴더가 있다. 이 폴더를 열면 파일 목록이 나오고, 그중 `ProductTemplate.java.bak`에 데이터베이스 비밀번호가 적혀 있다.

`.java` 파일은 서버에서 컴파일되어 실행되지만, 이름 뒤에 `.bak`이 붙으면 서버는 그것을 일반 파일로 보고 내용을 그대로 보내 준다.

두 문제 모두 비밀값보다 그 값이 있는 곳의 위치가 먼저 보였다. 주석과 `robots.txt`에는 비밀값이 없지만, 그 줄을 따라가면 비밀값이 나온다.

---

## 헤더 이름 하나로 열린 관리자 화면

[네 번째 문제](/write-up/portswigger/information-disclosure/authentication-bypass-via-information-disclosure/)에서 `/admin`을 열면 내부 사용자만 접근할 수 있다는 응답이 나온다.

```text
Admin interface only available to local users
```

서버는 요청이 내부에서 왔는지를 어떻게 구분할까? 브라우저에서 보낸 요청만 보아서는 알 수 없다. 앞단의 프록시가 요청을 서버로 넘기면서 무언가를 덧붙였을 수 있기 때문이다.

HTTP에는 서버가 받은 요청을 그대로 돌려주는 [`TRACE`](https://datatracker.ietf.org/doc/html/rfc9110#name-trace)라는 메서드가 있다. `GET`을 `TRACE`로 바꿔 보내면 프록시를 거친 뒤의 요청을 볼 수 있다.

```http
TRACE /admin HTTP/1.1
X-Custom-IP-Authorization: <내 IP>
```

보낸 적 없는 헤더가 하나 있다. 프록시가 접속한 IP를 적어 넣은 것이다. 그렇다면 이 헤더에 서버 자신의 주소를 적어 보내면 내부에서 온 요청으로 처리되지 않을까?

```http
GET /admin HTTP/2
X-Custom-IP-Authorization: 127.0.0.1
```

관리자 화면이 열리고 사용자를 삭제할 수 있다. 헤더 이름은 비밀번호도 키도 아니다. 하지만 이 서버는 이 헤더를 사용자가 직접 보내는 경우를 막지 않았고, 이름을 아는 것이 관리자 화면을 여는 데 필요한 전부였다. [Access Control 문제](/lab/portswigger-access-control/)에서 쿠키와 `Referer`를 고쳐 보냈던 것과 같은 결함이다.

---

## 지운 비밀번호가 남아 있던 곳

[마지막 문제](/write-up/portswigger/information-disclosure/information-disclosure-in-version-control-history/)에서는 `/.git/` 폴더가 공개되어 있다. 가장 최근의 커밋 메시지는 다음과 같다.

```text
Remove admin password from config
```

설정 파일에서 관리자 비밀번호를 지웠다는 뜻이다. 지금 파일을 보아서는 비밀번호를 알 수 없다. 그런데 이 메시지는 이전 커밋에 비밀번호가 있었다는 사실도 함께 알려 준다.

Git은 커밋과 폴더, 파일을 각각 오브젝트라는 압축 파일로 저장한다. `.git/logs/HEAD`에서 첫 커밋의 해시를 찾고, 오브젝트를 하나씩 풀어 가면 그 안에 다음 해시가 적혀 있다.

```text
커밋 c987d411…  →  폴더 72cdd412…  →  admin.conf 481d9f8b…
```

마지막 오브젝트를 풀면 지우기 전의 설정이 그대로 나온다.

```python
import zlib

data = zlib.decompress(open("1d9f8b27941078d860649421cdd420556c2b41", "rb").read())
print(data.decode("latin1"))
```

```text
blob 36\0ADMIN_PASSWORD=gdm6xgq4wbdn1zpyro99
```

지웠는데 왜 남아 있을까? Git은 파일을 고치면 이전 오브젝트를 바꾸지 않고, 고친 내용으로 새 오브젝트를 만든다. 같은 방법으로 저장소를 만들어 비밀번호를 지우고 커밋한 뒤에도, 지우기 전의 내용이 담긴 오브젝트는 그대로 있었다.  
비밀번호를 지운 커밋은 비밀번호가 없는 파일을 하나 더 저장했고, 메시지로 어디를 보아야 하는지까지 남겼다.

---

## 어디까지 이어지는지로 판단한다

다섯 문제를 같은 '정보 노출'로 묶어 적으면 버전 번호와 관리자 비밀번호의 차이가 드러나지 않는다. 진단 결과에는 무엇이 보였는지와 함께, 그것으로 다음에 무엇을 할 수 있는지를 적어야 한다고 생각한다.

| 노출된 것 | 이어서 확인할 것 |
| --- | --- |
| 제품 이름과 버전 | 알려진 취약점의 영향을 받는 버전인지 |
| 숨은 주소와 폴더 | 로그인하지 않고 열리는지 |
| 내부에서 쓰는 헤더 이름 | 직접 보내도 처리하는지 |
| 소스 코드와 백업 파일 | 비밀번호나 키가 적혀 있는지 |
| `.git` 폴더 | 이전 커밋에 지운 값이 있는지 |

버전만 보이고 이어지는 취약점이 없다면 낮은 위험도로 적는 것이 맞다고 본다. 반대로 영향을 받는 버전이라면, 실제로 공격해 보지 않았더라도 해당하는 취약점의 번호를 함께 적어야 받는 쪽에서 얼마나 급한 일인지 판단할 수 있다.

찾은 비밀번호나 키는 허용된 범위를 확인하기 전에 사용하지 않는다. 다른 시스템에서도 쓰는 값일 수 있기 때문이다.

---

## 마치며

버전 번호만으로는 아무 일도 일어나지 않는다. 다만 그 번호를 본 사람은 무엇을 시도할지 알게 된다.  
주석은 디버그 페이지의 위치를, `TRACE`는 헤더의 이름을, 커밋 메시지는 지운 비밀번호가 있는 곳을 알려 주었다. 다섯 문제에서 노출된 정보는 모두 다음에 볼 곳을 가리키고 있었다.

오류 화면과 디버그 페이지, `TRACE`는 끄면 되고 백업 파일과 `.git`은 공개된 폴더에서 치우면 된다. 하지만 이미 노출된 비밀번호와 키는 화면에서 지워도 계속 쓸 수 있다. 노출된 곳을 막은 뒤에는 그 값도 새로 바꿔야 끝난다.

---

> 참고자료  
> https://portswigger.net/web-security/information-disclosure  
> https://portswigger.net/web-security/information-disclosure/exploiting  
> https://cwiki.apache.org/confluence/display/WW/S2-045  
> https://git-scm.com/book/en/v2/Git-Internals-Git-Objects
