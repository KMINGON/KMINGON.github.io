+++
date = '2026-09-21T20:00:00+09:00'
lastmod = '2026-12-22'
draft = false
title = '[Analysis] Email Parser Differential 분석'
summary = "회사 도메인으로 검사를 통과한 주소의 인증 메일이 다른 사람에게 가는 이유를, 검사하는 쪽과 보내는 쪽이 같은 주소를 어떻게 읽는지 비교하며 분석"
toc = true
tags = ["Access Control", "Parser Differential", "Email", "Canonicalization"]
url = '/analysis/email-parser-differential/'
+++

---

## 들어가며

협업 도구에 회사 메일로 가입하면, 따로 초대를 받지 않았는데도 우리 회사의 공간이 바로 열리는 경우가 있다. 학생 할인도 학교 메일로 온 링크를 한 번 누르면 적용된다.  
사원증이나 학생증을 보여 준 적은 없지만 이상하게 느껴지지는 않는다. 그 도메인의 메일함을 열 수 있는 사람은 구성원뿐일 테니, 인증 메일을 받았다면 확인은 끝난 셈이다.

그런데 PortSwigger의 Gareth Heyes는 2024년에 공개한 [Splitting the email atom](https://portswigger.net/research/splitting-the-email-atom)에서, 테스트용 GitHub 계정에 `microsoft.com`, `mozilla.com`, `github.com`의 주소를 인증된 이메일로 등록해 보였다.

![GitHub 계정의 이메일 설정에 microsoft.com으로 끝나는 주소가 Primary로 지정된 화면](images/github-verified-emails.png)

*그림 1. 연구에 사용된 GitHub 계정의 이메일 설정 화면 일부. (출처: [PortSwigger](https://portswigger.net/research/splitting-the-email-atom))*

앞부분이 이상하게 생기긴 했지만 `microsoft.com`으로 끝나는 주소이고, 계정의 대표 이메일(Primary)로까지 지정되어 있다.  
연구자가 이 회사들의 메일함을 연 것은 아니었다. 인증 메일이 연구자에게 도착한 것이다.

> “주소는 분명 `@microsoft.com`으로 끝나는데, 인증 메일은 왜 다른 사람에게 갔을까?”

이번 글에서는 도메인을 검사하는 코드와 메일을 보내는 라이브러리에 같은 주소를 넣어 보고, 둘의 결과가 어디서부터 달라지는지 따라가며 이 의문을 풀어 본다.

---

## 실험: 검사한 주소와 메일이 가는 주소

회사 메일만 받는 가입 코드를 단순하게 옮기면 다음과 같다. 입력에서 `@` 뒤를 꺼내 회사 도메인인지 비교하고, 통과하면 같은 입력으로 인증 메일을 보낸다.

```js
const domain = input.slice(input.lastIndexOf('@') + 1);

if (domain !== 'company.example') {
  throw new Error('회사 메일로만 가입할 수 있습니다.');
}

await transporter.sendMail({
  from, to: input, subject: '가입 인증', text: link
});
```

이 메일이 실제로 어디로 가는지는 받은 메일의 `받는 사람`만 봐서는 알 수 없다. 숨은 참조로 받은 메일에는 내 주소가 어디에도 적혀 있지 않은데 내 메일함에 도착한다.  
배달할 곳을 정하는 것은 메일에 적힌 내용과 별개로, 보내는 쪽이 메일 서버에 건네는 [`RCPT TO`](https://www.rfc-editor.org/rfc/rfc5321.html#section-3.3) 명령이기 때문이다.

그래서 받은 명령을 그대로 기록하는 SMTP 서버를 로컬에 띄우고, Node.js의 메일 라이브러리인 Nodemailer 7.0.6으로 보냈을 때 `RCPT TO`에 무엇이 적히는지를 비교한다.

```text
입력   reader@company.example
검사   company.example → 통과
전송   RCPT TO:<reader@company.example>
```

`@`가 하나뿐이니 그 뒤가 도메인이고, 검사한 곳과 메일이 간 곳도 같다.

### `@`가 두 개인 주소

그렇다면 `@`가 두 개일 때는 어느 쪽이 도메인일까?

```text
"reader@outside.example x"@company.example
```

잘못된 주소처럼 보이지만 [RFC 5322](https://www.rfc-editor.org/rfc/rfc5322.html#section-3.4.1)는 `@`의 앞부분인 local-part를 큰따옴표로 감싸는 것을 허용하고, [따옴표로 감싼 내용은 한 덩어리로 취급](https://www.rfc-editor.org/rfc/rfc5322.html#section-3.2.4)한다. 따옴표 안에서는 `@`도 그냥 글자이므로 이 주소의 도메인은 `company.example`이다.

마지막 `@`를 기준으로 자르는 앞의 검사 코드도 같은 답을 낸다. 규격에 맞게 읽었으니 메일도 회사로 가야 할 것이다.

```text
입력   "reader@outside.example x"@company.example
검사   company.example → 통과
전송   RCPT TO:<reader@outside.example>
```

그러나 인증 메일은 따옴표 안에 적혀 있던 바깥 주소로 가 버렸다.

---

## 따옴표가 사라진 뒤의 주소

이유는 Nodemailer의 [주소 파서](https://github.com/nodemailer/nodemailer/blob/v7.0.6/lib/addressparser/index.js#L73-L103)에 있었다.

파서는 먼저 따옴표나 괄호, `<` 같은 기호를 기준으로 입력을 쪼갠다. 이때 따옴표는 구분하는 역할만 하고 빠지며, 양쪽에 있던 글자는 다시 이어 붙는다.

```text
"reader@outside.example x"@company.example
 →  reader@outside.example x@company.example
```

그다음 `<주소>`처럼 적힌 부분이 따로 없으면, 이 문자열에서 주소처럼 생긴 것을 정규식으로 찾는다.

```js
/\s*\b[^@\s]+@[^\s]+\b\s*/
```

공백이 나오기 전까지를 주소 하나로 보기 때문에 앞에 있는 `reader@outside.example`이 먼저 걸린다. 이미 따옴표가 사라진 뒤여서, 이것이 local-part의 일부였다는 사실은 알 방법이 없다.

따옴표 안에 굳이 공백과 `x`를 붙여 둔 이유도 여기서 드러난다. 공백을 빼고 보내면 주소가 둘로 갈라지지 않는다.

```text
입력   "reader@outside.example"@company.example
전송   RCPT TO:<reader@outside.example@company.example>
```

즉, 검사 코드는 따옴표가 있는 문자열을 읽었고 Nodemailer는 따옴표가 없는 문자열을 읽었다.  
이렇게 같은 입력을 서로 다른 파서가 다르게 해석하는 것을 Parser Differential이라고 한다. 이 문제는 [CVE-2025-13033](https://github.com/nodemailer/nodemailer/security/advisories/GHSA-mm7p-fcc7-pg87)으로 등록되었고, 7.0.7부터는 따옴표 안에서 주소를 꺼내지 않는다.

---

## 의문: GitHub에 등록된 주소에는 `@`가 하나뿐인데?

그림 1의 주소도 같은 방법이었을 것 같지만, 다시 보면 따옴표가 없고 `@`도 하나뿐이다. 긴 식별자를 `collab`으로 줄이면 다음과 같고, `psres.net`은 연구자가 메일을 받는 도메인이다.

```text
=?x?q?collab=40psres.net=3e=00?=foo@microsoft.com
```

앞의 검사 코드로 읽어도 도메인은 `microsoft.com`이고, 이번에는 잘못 고를 다른 주소조차 보이지 않는다.

그런데 `=?`로 시작해 `?=`로 끝나는 모양은 메일을 쓰는 사람이라면 이미 여러 번 받아 본 것이다. 제목을 `인증 메일`이라고 쓴 메일의 원문을 열어 보면 다음과 같이 적혀 있다.

```text
Subject: =?UTF-8?B?7J247KadIOuplOydvA==?=
```

메일 헤더에는 원래 ASCII만 쓸 수 있어서, 한글 같은 문자는 `=?문자 집합?방식?내용?=`으로 바꿔 싣고 읽는 쪽에서 되돌린다. 이 형식을 [encoded-word](https://www.rfc-editor.org/rfc/rfc2047.html#section-2)라고 한다.  
방식이 `B`이면 Base64이고, `Q`이면 `=` 뒤에 16진수를 적는다. 위의 주소에서 `=40`은 `@`, `=3e`는 `>`, `=00`은 널 문자가 된다.

다만 [RFC 2047](https://www.rfc-editor.org/rfc/rfc2047.html#section-5)은 encoded-word를 주소 안에 쓰지 못하게 한다. 규격대로라면 주소에 들어 있는 `=40`은 디코딩되지 않고 세 글자로 남아야 한다.  
하지만 연구자가 주소를 디코딩해 버리는 사이트들을 찾아보니 공통점은 Ruby였고, 모두 `mail`이라는 라이브러리를 쓰는 것으로 보였다.

### 디코딩으로 생긴 `@`와 `>`

`mail` 2.8.1에 같은 모양의 주소를 넣으면 결과는 다음과 같다.

```ruby
input = '=?x?q?reader=40outside.example=3e=00?=foo@company.example'
address = Mail::Address.new(input)

address.domain
# => "company.example"
address.address
# => "reader@outside.example>\u0000foo@company.example"
```

`mail`은 주소를 local-part와 도메인으로 먼저 나눈 다음 [local-part를 디코딩한다](https://github.com/mikel/mail/blob/2.8.1/lib/mail/elements/address.rb#L108-L111). 그래서 도메인을 물어보면 여전히 `company.example`이라고 답하지만, 주소 전체에는 처음에 없던 `@`와 `>`가 생겨 있다.

이 주소로 메일을 보내면 디코딩된 값이 `RCPT TO`의 `<`와 `>` 사이에 그대로 들어간다. (`\0`은 널 문자이다.)

```text
RCPT TO:<reader@outside.example>\0foo@company.example>
```

XSS에서 `">`를 넣어 속성을 닫고 빠져나오는 것과 같은 모양이다. `<` 뒤의 주소를 읽던 메일 서버는 공격자가 만든 `>`에서 주소가 끝났다고 보게 되고, 검사를 통과한 `company.example`은 주소 밖으로 밀려난다.

![가입 검사와 mail 라이브러리는 도메인을 company.example로 읽지만, 디코딩으로 생긴 닫는 꺾쇠 때문에 메일 서버는 reader@outside.example을 수신자로 읽는 과정](images/three-readers.svg)

*그림 2. 같은 주소가 세 곳에서 읽히는 모습.*

물론 뒤에 남은 `foo@company.example>` 때문에 이 명령은 문법에 맞지 않는다. 실제로 Python의 `aiosmtpd`로 만든 서버에 보내면 `501` 오류로 거절된다.  
`=00`이 필요했던 이유가 여기에 있다. 연구에 따르면 GitHub에서는 널 문자를 넣자 메일을 보내는 쪽이 그 뒤를 모두 무시했다. GitLab에서는 널 문자 대신 공백(`=20`)이 필요했고, Postfix를 쓰는 GitLab Enterprise 서버에서는 `>`도 없이 공백 하나로 충분했다.

결국 GitHub에 등록된 주소가 `@microsoft.com`으로 끝난다는 것은 디코딩하기 전까지만 맞는 말이었다. 메일 서버가 받은 주소는 연구자의 도메인인 `psres.net`에서 이미 끝나 있었다.

---

## 변환을 먼저 끝내고 검사한 경우

검사한 다음에 디코딩해서 생긴 문제라면, 변환을 모두 끝낸 뒤에 검사하면 되지 않을까?  
도메인에서는 실제로 그렇게 하는 경우가 많다. 주소창에 `한글.com`을 입력하면 브라우저는 이를 `xn--bj0bj06e.com`으로 바꿔서 접속한다. DNS에 등록된 이름이 ASCII이기 때문이고, 메일을 보낼 때도 같은 변환이 필요하다.

이번에는 검사하기 전에 도메인을 먼저 변환한다.

```js
const raw = input.slice(input.lastIndexOf('@') + 1);
const domain = url.domainToASCII(raw);
```

입력한 주소는 `company` 중간에 소프트 하이픈(U+00AD)을 넣은 것이다. 줄이 바뀌는 자리에서만 하이픈으로 나타나는 문자라, 화면에는 보통 `reader@company.example`로 보인다.  
따옴표 문제가 고쳐진 뒤의 버전인 Nodemailer 9.0.6으로 보낸 결과는 다음과 같다.

```text
입력   reader@compa{U+00AD}ny.example
검사   company.example → 통과
전송   RCPT TO:<reader@xn--company-pka.example>
```

변환을 먼저 끝냈는데도 메일은 또 다른 도메인으로 갔다.

Node.js의 `url.domainToASCII`는 브라우저와 같이 [UTS #46](https://www.unicode.org/reports/tr46/)을 따른다. 전각 문자를 일반 영문자로 바꾸고, 소프트 하이픈처럼 [무시하도록 정해진 문자](https://www.unicode.org/Public/idna/latest/IdnaMappingTable.txt)를 지운 다음에 ASCII로 인코딩한다.  
반면 Nodemailer 9.0.6이 [인코딩하기 전에 하는 일](https://github.com/nodemailer/nodemailer/blob/v9.0.6/lib/mime-node/index.js#L1334-L1346)은 소문자로 바꾸는 것뿐이다.

```js
encodedDomain = punycode.toASCII(domain.toLowerCase());
```

지워지지 않은 소프트 하이픈까지 [Punycode](https://www.rfc-editor.org/rfc/rfc3492.html)로 인코딩되면서 `xn--company-pka`라는 전혀 다른 이름이 만들어진 것이다. 이 문제는 [GHSA-wmmp-3585-3rmp](https://github.com/nodemailer/nodemailer/security/advisories/GHSA-wmmp-3585-3rmp)로 공개되었고, 9.1.0부터는 Nodemailer도 UTS #46을 적용한다.  
(권고문에 따르면 `.com`에는 소프트 하이픈이 들어간 이름을 등록할 수 없으므로, `xn--company-pka.com`을 사서 메일을 가로채는 것까지는 어렵다.)

검사 코드가 변환해 얻은 `company.example`은 비교하는 데만 쓰였고, 메일 라이브러리에 넘어간 것은 여전히 처음의 `input`이었다. 순서를 바꿔도 검사한 값과 보낸 값이 따로 있었던 것이다.

---

## 또 다른 의문: 최신 버전으로 올리면 끝날까?

앞에서 본 Nodemailer의 두 문제는 모두 고쳐졌다. 그렇다면 라이브러리만 최신으로 유지하면 되는 것 아닐까?

이메일 주소에는 따옴표 말고 주석도 넣을 수 있다. [RFC 5322](https://www.rfc-editor.org/rfc/rfc5322.html#section-3.2.2)에서 괄호로 감싼 부분은 주석이고, 공백과 같은 자리에 놓인다.  
SQL Injection에서 공백이 막혔을 때 `UNION/**/SELECT`처럼 주석을 넣는 것을 떠올리면 된다. 주석을 공백처럼 취급하면 두 단어로 읽히지만, 주석을 지우고 앞뒤를 붙여 버리면 `UNIONSELECT`라는 한 단어가 된다.

Nodemailer가 한 일은 후자였다. 다음 세 주소를 버전별로 넣으면 `RCPT TO`에 적힌 도메인이 이렇게 달라진다.

```text
① "reader@outside.example x"@company.example
② reader@company.example(x)outside.example
③ "reader"@company.example(x)outside.example
```

| 버전 | ① 따옴표 | ② 주석 | ③ 따옴표와 주석 |
| --- | --- | --- | --- |
| 7.0.6 | `outside.example` | `company.exampleoutside.example` | ②와 같음 |
| [7.0.7](https://github.com/nodemailer/nodemailer/security/advisories/GHSA-mm7p-fcc7-pg87) | 회사 도메인 | `company.exampleoutside.example` | ②와 같음 |
| [9.1.0](https://github.com/nodemailer/nodemailer/security/advisories/GHSA-cc9r-2j5m-2m83) | 회사 도메인 | 회사 도메인 | `company.example outside.example` |
| [10.0.9](https://github.com/nodemailer/nodemailer/security/advisories/GHSA-g57g-f23g-4646) | 회사 도메인 | 회사 도메인 | 회사 도메인 |

`company.exampleoutside.example`은 회사 이름으로 시작하지만 `exampleoutside.example`에 속한 도메인이라, 그 도메인을 가진 사람이 메일을 받게 된다.  
②는 앞의 검사 코드라면 막혔을 주소이다. 하지만 Python 3.12의 `email` 모듈로 읽으면 `company.example`이 나온다. 규격에 맞지 않는 주소라서 `InvalidHeaderDefect`라는 오류도 함께 남기지만, 도메인만 꺼내 비교하면 그대로 통과한다.

9.1.0에서 주석을 고치자 이번에는 ③에서 공백이 낀 주소가 만들어졌다. `aiosmtpd`는 이 주소를 거절했고 권고문에서도 실제 배달까지는 확인되지 않았다. 다만 앞의 GitLab Enterprise 사례에서 본 것처럼, 공백이 낀 주소를 어떻게 읽을지는 받는 서버에 따라 달라진다.

버전을 올리면 알려진 모양은 막히지만, 따옴표와 주석과 encoded-word를 계속 읽어 주는 한 이들을 조합한 다음 모양까지 막혔다고 보기는 어렵다.

---

## 대응 방안

라이브러리가 이 문법들을 모두 읽을 수 있다고 해서 가입 폼까지 받아 줄 필요는 없다. [RFC 5321](https://www.rfc-editor.org/rfc/rfc5321.html#section-4.1.2)도 메일을 받는 쪽에서 따옴표가 필요한 사서함은 만들지 않도록 권한다.

소프트 하이픈의 경우만 보면 검사한 값을 그대로 보내는 것으로 충분하다. 그러나 `"reader@outside.example x"@company.example`은 검사한 값과 입력이 같은 문자열이라, 그대로 넘겨도 Nodemailer 7.0.6이 다시 파싱하면서 똑같이 잘못 읽는다.  
따라서 검사한 값으로 메일을 보내되, 그 값에 다른 파서가 다르게 읽을 만한 문자가 남지 않게 해야 한다.

```js
function companyAddress(input) {
  const match = /^([A-Za-z0-9._+-]+)@([A-Za-z0-9.-]+)$/.exec(input);
  if (!match || match[2].toLowerCase() !== 'company.example') {
    return null;
  }
  return `${match[1]}@company.example`;
}

const to = companyAddress(input);
if (!to) throw new Error('회사 메일로만 가입할 수 있습니다.');

await transporter.sendMail({
  from, to, subject: '가입 인증', text: link
});
```

이 글에서 사용한 주소를 모두 넣어 보면 `reader@company.example`만 남고, 나머지는 메일 라이브러리에 닿기 전에 걸러진다.  
국제화 도메인도 받아야 한다면 도메인 부분을 `url.domainToASCII`로 변환한 결과를 검사하고, 메일도 그 결과로 보내면 된다.

### 다른 서비스가 인증해 준 이메일

가입 폼을 고쳐도 이메일이 다른 길로 들어올 수 있다. [소셜 로그인](/review/review-oauthoidc-%ED%94%84%EB%A1%9C%ED%86%A0%EC%BD%9C-%EC%B7%A8%EC%95%BD%EC%A0%90-%EB%B6%84%EC%84%9D/)에서는 Provider가 알려 준 이메일로 사용자를 구분하는 경우가 많다.

GitHub의 사례가 위험했던 것도 이 때문이다. Cloudflare Zero Trust는 GitHub 로그인을 연결하고 이메일 도메인을 기준으로 내부망 접근을 허용하도록 설정할 수 있다. 이때 내부망을 지키는 쪽은 인증 메일을 보낸 적도 없이, GitHub가 이미 인증했다는 `…foo@company.example`의 도메인만 비교하게 된다.

연구에서는 GitHub 같은 SSO Provider에서 받은 이메일도 다시 검사하고, 이메일 도메인을 유일한 인가 수단으로 사용하지 말라고 권한다. 회사 구성원에게만 열어야 하는 기능이라면 초대나 조직에서 관리하는 계정처럼, 소속을 직접 확인할 수 있는 수단을 함께 두어야 한다.

---

## 결론

인증 메일을 열 수 있는 사람은 그 메일함의 주인뿐이라는 전제는 GitHub의 사례에서도 깨지지 않았다. 연구자는 자기 메일함에 온 메일을 열었을 뿐이다.  
어긋난 것은 그 메일함이 `@microsoft.com`의 것이라는 판단이었다. GitHub가 검사한 문자열은 `@microsoft.com`으로 끝났지만, 디코딩된 뒤 메일 서버에 도착한 주소는 `@psres.net`에서 끝났기 때문이다.

따옴표나 소프트 하이픈, 주석을 넣은 주소도 마찬가지였다. 검사하는 쪽은 매번 `company.example`이라고 읽었고, 메일 라이브러리가 기호를 떼어 내거나 도메인을 변환하는 동안 다른 주소가 되었다.  
그래서 검사 코드만 들여다봐서는 메일이 다른 곳으로 간다는 것을 알 수 없었다.

따라서 도메인으로 가입을 제한하는 기능을 볼 때는 어떤 주소가 검사를 통과하는지와 함께, 그 주소로 보낸 메일의 `RCPT TO`에 무엇이 적히는지까지 확인해야 제한이 실제로 지켜지고 있는지 알 수 있다고 생각한다.

---

> 참고자료  
> https://portswigger.net/research/splitting-the-email-atom  
> https://www.rfc-editor.org/rfc/rfc5321.html  
> https://www.rfc-editor.org/rfc/rfc5322.html  
> https://www.rfc-editor.org/rfc/rfc2047.html  
> https://www.rfc-editor.org/rfc/rfc3492.html  
> https://www.unicode.org/reports/tr46/  
> https://github.com/nodemailer/nodemailer/security/advisories/GHSA-mm7p-fcc7-pg87  
> https://github.com/nodemailer/nodemailer/security/advisories/GHSA-wmmp-3585-3rmp  
> https://github.com/nodemailer/nodemailer/security/advisories/GHSA-cc9r-2j5m-2m83  
> https://github.com/nodemailer/nodemailer/security/advisories/GHSA-g57g-f23g-4646  
