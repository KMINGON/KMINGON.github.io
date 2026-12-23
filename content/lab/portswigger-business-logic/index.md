+++
date = '2026-09-17T21:10:00+09:00'
draft = false
title = '[Lab] PortSwigger Business Logic - 정상 기능에서 발생하는 로직 결함 분석'
summary = "PortSwigger Business Logic 12문제에서 서버가 확인한 조건과 지나간 방법을 비교하고, 정상적인 요청만으로 결함이 생기는 이유와 진단 순서를 정리"
toc = true
tags = ["Business Logic", "Logic Flaws", "Access Control", "PortSwigger"]
aliases = ['/note/portswigger-business-logic/']
+++

---

## 들어가며

[Business Logic 문제 12개](/write-up/portswigger/business-logic/) 중 여섯 문제의 목표는 똑같은 가죽 재킷을 사는 것이다. 재킷은 $1,337인데 계정의 잔액은 $100이다.

여섯 문제에서 모두 재킷을 샀지만 요청에는 `'`나 `<` 같은 문자를 하나도 넣지 않았다. 상품을 장바구니에 담고, 쿠폰을 입력하고, 결제했을 뿐이다.

> 쇼핑몰에 있는 기능만 썼는데 왜 $100로 살 수 있었을까?

---

## 같은 재킷을 산 여섯 가지 방법

재킷을 산 방법은 문제마다 다르다. 서버가 아무것도 확인하지 않은 것은 첫 문제뿐이고, 나머지는 저마다 거부하는 요청이 있었다.

| 서버가 거부한 것 | 재킷을 산 방법 |
| --- | --- |
| [없음](/write-up/portswigger/business-logic/excessive-trust-in-client-side-controls/) | 요청의 `price`를 `1`로 바꿔 $0.01에 구매 |
| [합계가 음수인 주문](/write-up/portswigger/business-logic/high-level-logic-vulnerability/) | 다른 상품을 `-13`개 담아 합계를 $59.88로 맞춤 |
| [음수 수량, 한 번에 100개 이상](/write-up/portswigger/business-logic/low-level-logic-flaw/) | 재킷을 99개씩 나누어 32,123개까지 담음 |
| [바로 앞에 쓴 쿠폰](/write-up/portswigger/business-logic/flawed-enforcement-of-business-rules/) | 쿠폰 두 개를 번갈아 입력 |
| [결제하지 않은 주문](/write-up/portswigger/business-logic/insufficient-workflow-validation/) | 싼 상품을 결제한 뒤 재킷을 추가 |
| [이미 쓴 상품권](/write-up/portswigger/business-logic/infinite-money-logic-flaw/) | 할인받아 산 상품권을 반복해서 충전 |

왼쪽만 보면 막을 것을 막은 것처럼 보인다. 그런데도 살 수 있었던 이유를 하나씩 보면 다음과 같다.

---

## 합계만 맞으면 결제된다

[두 번째 문제](/write-up/portswigger/business-logic/high-level-logic-vulnerability/)의 장바구니 요청에는 가격이 없고 수량만 있다. 수량에 음수를 넣으면 장바구니에는 담기지만, 결제하면 `NEGATIVE_TOTAL`이라는 오류가 난다.

처음에는 음수가 막힌 것으로 보인다. 하지만 오류의 이름을 다시 보면 막힌 것은 음수 수량이 아니라 음수 합계다. 그렇다면 합계만 양수로 만들면 된다.

```text
1337.00 + 98.24 × (-13) = 59.88
```

재킷 한 개와 $98.24짜리 상품 `-13`개를 담으면 합계가 $59.88이 되고, 주문이 처리된다.

[다섯 번째 문제](/write-up/portswigger/business-logic/low-level-logic-flaw/)는 음수 수량을 받지 않고, 한 번에 담을 수 있는 수량도 99개까지다. 하지만 99개를 담는 요청을 여러 번 보내는 것은 막지 않는다. 재킷을 계속 담으면 합계가 커지다가 갑자기 큰 음수가 된다.

이 서버는 금액을 센트 단위의 32비트 정수로 계산한다. 이 정수에 담을 수 있는 가장 큰 값은 2,147,483,647이고, 재킷이 16,062개가 되면 이 값을 넘어 음수로 돌아간다. 계속 담으면 음수에서 다시 0에 가까워지므로, 잔액 안에 들어오는 지점을 찾으면 된다.

```text
재킷 32,123개        →  -1221.96
92.38 × 14 를 더하면  →     71.36
```

두 문제 모두 결제 직전의 합계는 정상적인 금액이었다. 그 합계가 어떻게 만들어졌는지는 확인하지 않았다.

---

## 두 번째 문제에서 실패한 방법

두 번째 문제를 풀 때는 순서를 바꾸는 방법도 시도했다. 싼 상품을 결제한 다음, 주문을 확인하는 요청이 처리되기 전에 재킷을 장바구니에 넣어 보았다. 재킷은 주문에 포함되지 않았다.

그런데 [여덟 번째 문제](/write-up/portswigger/business-logic/insufficient-workflow-validation/)에서는 이 방법이 통한다. 싼 상품을 한 번 결제하고, 재킷을 담은 뒤, 결제할 때 받았던 다음 요청을 다시 보내면 재킷까지 구매된다.

```http
GET /cart/order-confirmation?order-confirmed=true HTTP/2
```

12문제 중 이 부분이 가장 흥미로웠다. 두 문제의 주문 확인 요청은 주소와 파라미터까지 같아서 요청만 보아서는 구분할 수 없다. 여덟 번째 문제의 서버는 결제한 적이 있는지만 확인하고, 결제한 상품과 지금 장바구니에 있는 상품이 같은지는 비교하지 않았다.

[쿠폰 문제](/write-up/portswigger/business-logic/flawed-enforcement-of-business-rules/)도 순서에서 갈린다. 같은 쿠폰을 두 번 입력하면 `Coupon already applied`라며 거부한다. 한 번만 쓸 수 있는 것처럼 보이지만, 다른 쿠폰을 한 번 입력하고 나면 처음 쿠폰이 다시 적용된다.

```text
NEWCUST5 → SIGNUP30 → NEWCUST5 → SIGNUP30 → …
```

서버는 이미 쓴 쿠폰인지를 확인하지 않고 바로 앞에 쓴 쿠폰인지만 확인한 것으로 보인다.

---

## 거부할 요청이 없는 문제

여기까지는 서버가 무엇을 더 확인했어야 하는지 말할 수 있다. [상품권 문제](/write-up/portswigger/business-logic/infinite-money-logic-flaw/)는 조금 다르다.

이 쇼핑몰에서는 $10짜리 상품권을 $10에 판다. 뉴스레터를 구독하면 받는 30% 할인 쿠폰은 상품권에도 쓸 수 있다. 상품권을 $7에 사서 코드를 입력하면 잔액에 $10이 들어온다.

```text
상품권 구매  -$7
상품권 충전  +$10
```

한 번 할 때마다 $3이 남는다. 상품권 코드는 한 번만 쓸 수 있고, 쿠폰도 결제도 정상이다. 요청을 하나씩 보면 거부할 이유가 없는데, 반복하면 돈이 생긴다. 잔액 $100에서 시작해 재킷 값을 모으려면 413번을 반복해야 해서, 풀이에서는 Burp의 매크로로 자동화했다.

---

## 관리자가 된 여섯 문제

나머지 여섯 문제의 목표는 관리자 기능을 쓰는 것이다. 돈 대신 권한이 걸려 있을 뿐, 서버가 하나를 확인하고 다른 하나를 놓친 것은 같다.

| 서버가 확인한 것 | 지나간 방법 |
| --- | --- |
| [가입할 때의 이메일](/write-up/portswigger/business-logic/inconsistent-security-controls/) | 가입한 뒤 회사 이메일로 변경 |
| [확인 메일을 받은 주소](/write-up/portswigger/business-logic/inconsistent-handling-of-exceptional-input/) | 저장할 때 255자에서 잘리는 주소로 가입 |
| [현재 비밀번호가 맞는지](/write-up/portswigger/business-logic/weak-isolation-on-dual-use-endpoint/) | 현재 비밀번호를 빼고 다른 사용자의 비밀번호를 변경 |
| [아이디와 비밀번호](/write-up/portswigger/business-logic/authentication-bypass-via-flawed-state-machine/) | 로그인한 뒤 역할을 고르는 요청을 버림 |
| [로그인 쿠키가 복호화되는지](/write-up/portswigger/business-logic/authentication-bypass-via-encryption-oracle/) | 알림 기능으로 암호화한 값을 로그인 쿠키에 사용 |
| [회사 도메인으로 끝나는지](/write-up/portswigger/business-logic/bypassing-access-controls-using-email-address-parsing-discrepancies/) | 메일을 보낼 때 다르게 해석되는 주소로 가입 |

두 번째 줄의 문제에서는 회사 이메일로 가입한 사람만 관리자 화면을 볼 수 있다. 회사 메일함은 열어 볼 수 없으니 확인 메일도 받을 수 없다.  
그런데 아주 긴 주소로 가입하면 메일은 원래 주소로 오고, 계정에는 255자까지만 저장된다. `@` 앞을 238자로 채우면 17자인 `@dontwannacry.com`이 정확히 255번째 글자에서 끝난다.

```text
<238자>@dontwannacry.com.<내 메일 서버>
```

확인 메일은 내 메일 서버로 오고, 계정에는 회사 이메일이 남는다. 메일을 받을 수 있는지도, 회사 이메일인지도 확인했지만 두 확인에 쓰인 주소가 서로 달랐다. 마지막 줄의 문제도 구조가 같고, 이메일 주소가 다르게 해석되는 이유는 [Email Parser 글](/analysis/email-parser-differential/)에서 다루었다.

세 번째 줄에서는 현재 비밀번호가 틀리면 거부하지만, 파라미터를 이름까지 지우면 확인하지 않는다. [CSRF 토큰](/lab/portswigger-csrf/)에서 보았던 것과 같다.

---

## 정상 요청을 먼저 적어 둔다

이런 문제는 오류 메시지나 이상한 응답으로 드러나지 않는다. 요청도 응답도 정상이고, 결과만 있어서는 안 되는 상태가 된다.

그래서 로직을 진단할 때는 정상적인 구매나 가입을 끝까지 한 번 해 보고, 요청의 순서와 각 요청이 바꾸는 값을 적어 두는 것부터 시작해야 한다고 생각한다. 그다음 한 번에 하나씩 어긋나게 해 본다.

| 바꿔 볼 것 | 확인할 것 |
| --- | --- |
| 수량을 음수나 아주 큰 값으로 | 상품마다 확인하는지, 합계만 확인하는지 |
| 같은 요청을 여러 번 | 쌓인 결과에도 제한이 있는지 |
| 요청의 순서 | 앞 단계의 결과와 비교하는지 |
| 값을 이름까지 지운 요청 | 값이 없을 때도 확인하는지 |
| 이미 확인받은 값을 변경 | 다시 확인하는지 |
| 할인·환불·충전을 이어서 사용 | 반복하면 이익이 남는지 |

한 문제에서 실패한 방법도 다른 기능에서는 다시 시도해 볼 필요가 있다. 두 번째 문제와 여덟 번째 문제처럼 같은 요청이라도 서버가 확인하는 것이 다를 수 있다.  
실제 서비스에서는 주문과 결제가 그대로 처리되므로, 진단용 계정과 상품으로 어디까지 해도 되는지 먼저 정해야 한다.

---

## 마치며

서버가 확인한 조건은 모두 맞았다. 합계는 양수였고, 바로 앞에 쓴 쿠폰이 아니었고, 결제한 기록도 있었다.  
$100로 재킷을 살 수 있었던 것은 재킷 값을 다 냈는지를 이런 조건들로 대신 확인했기 때문이다.

대부분은 결제를 확정할 때 다시 계산하면 막을 수 있다. 가격은 서버에 있는 값을 쓰고, 상품마다 수량을 확인하고, 결제한 상품과 주문할 상품을 비교하면 된다.  
상품권 문제는 그렇게 해도 남는다. 모든 요청이 정상이기 때문에, 이 할인을 어디까지 적용할지부터 다시 정해야 한다. 이 문제를 찾으려면 요청보다 쇼핑몰의 규칙을 먼저 이해해야 할 것 같다.

---

> 참고자료  
> https://portswigger.net/web-security/logic-flaws  
> https://portswigger.net/web-security/logic-flaws/examples
