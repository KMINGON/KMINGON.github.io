+++
date = '2026-05-27T15:23:15+09:00'
draft = false
title = '[Lab] PortSwigger SQL Injection - 응답 신호에 따른 데이터 추출 분석'
summary = "PortSwigger SQL Injection 16문제에서 결과가 화면에 나오지 않을 때 비밀번호를 알아낸 신호를 비교하고, 실제 서비스에서 안전하게 확인하는 입력을 정리"
toc = true
tags = ["SQL Injection", "PortSwigger", "Database"]
aliases = ['/note/note-portswigger---sql_injection-토픽-정리-및-실습/']
+++

---

## 들어가며

SQL Injection을 처음 배우면 보통 입력한 쿼리의 결과가 화면에 그대로 나오는 예제부터 풀게 된다.  
PortSwigger의 [상품 카테고리 문제](/write-up/portswigger/sql-injection/write-up-portswigger---sql-injection-union-attack-retrieving-data-from-other-tables/)에서도 필터에 `' UNION SELECT username,password FROM users--`를 넣으면 상품이 나오던 자리에 모든 계정의 비밀번호가 나온다.

그런데 [SQL Injection 문제 16개](/write-up/portswigger/sql-injection/) 중 일곱 개는 입력이 들어가는 곳이 `TrackingId` 쿠키다. 방문자를 기록하는 데만 쓰이는 값이라, 쿼리가 무엇을 조회했는지는 화면 어디에도 나오지 않는다.  
이 중 다섯 문제에서 관리자의 비밀번호를 끝까지 알아낸다.

> 결과를 볼 수 없는데, 비밀번호는 무엇을 보고 알아낸 걸까?

---

## 결과가 화면에 나온다면

비교를 위해 결과가 보이는 경우부터 보면, 여기서 할 일은 원래 쿼리의 결과에 내 쿼리의 결과를 붙이는 것이다.

`UNION`은 두 쿼리의 컬럼 수와 자료형이 맞아야 하므로 [컬럼이 몇 개인지](/write-up/portswigger/sql-injection/write-up-portswigger---sql-injection-union-attack-determining-the-number-of-columns-returned-by-the-query/), [그중 문자열이 들어가는 컬럼은 어디인지](/write-up/portswigger/sql-injection/write-up-portswigger---sql-injection-union-attack-finding-a-column-containing-text/)를 먼저 찾는다. 테이블 이름을 모르면 [`information_schema`에서 찾고](/write-up/portswigger/sql-injection/write-up-portswigger---sql-injection-attack-listing-the-database-contents/), 문자열 컬럼이 하나뿐이면 [`username||':'||password`처럼 합쳐서](/write-up/portswigger/sql-injection/write-up-portswigger---sql-injection-union-attack-retrieving-multiple-values-in-a-single-column/) 꺼낸다.  
준비가 끝나면 비밀번호는 요청 한 번에 나온다.

`TrackingId` 쿠키에도 같은 `UNION` 구문을 넣을 수는 있다. 하지만 결과가 화면에 나오지 않으니 성공했는지조차 알 수 없다.

---

## `Welcome back`이 사라진다

[첫 번째 쿠키 문제](/write-up/portswigger/sql-injection/write-up-portswigger---blind-sql-injection-with-conditional-responses/)의 화면에는 `Welcome back`이라는 문구가 있다. 쿠키 값 뒤에 다음 두 조건을 하나씩 붙여 보면 이 문구가 달라진다.

```sql
SELECT … WHERE id = '<tracking-id>' AND '1'='1'   -- Welcome back 표시
SELECT … WHERE id = '<tracking-id>' AND '1'='2'   -- 문구가 사라짐
```

조건이 참이면 조회된 행이 있어서 문구가 나오고, 거짓이면 행이 없어서 사라진다. 조회한 값은 볼 수 없지만, 내가 적은 조건이 맞는지는 알 수 있게 된 것이다.

나는 실제 진단에서도 결과가 보이지 않으면 이 차이부터 확인한다. 두 요청은 조건 하나만 다르므로, 응답이 다르다면 입력한 조건이 쿼리 안에서 계산되었다고 볼 수 있다.

그런데 얻을 수 있는 답이 참과 거짓뿐이라면 비밀번호의 글자는 어떻게 알아낼까?

글자도 컴퓨터 안에서는 0과 1로 저장된다. 비밀번호의 첫 글자를 문자 코드로 바꾸고, 그 코드의 각 비트가 `1`인지 한 번씩 확인하면 된다.

```sql
SUBSTRING(ASCII(SUBSTR((SELECT password FROM users
  WHERE username='administrator'), 1, 1))::bit(8)::text, 1, 1) = '1'
```

이 문제에서 여덟 번의 응답을 순서대로 적으면 `00110100`이고, 문자 코드로 52, 즉 `4`다. 같은 일을 글자마다 반복하면 `4q70yklv71ucgm68801i`가 완성된다.

---

## 화면이 똑같다면 오류를 일으킨다

[다음 문제](/write-up/portswigger/sql-injection/write-up-portswigger---blind-sql-injection-with-conditional-errors/)에는 `Welcome back`이 없다. 조건이 참이든 거짓이든 화면이 같아서 앞의 방법을 쓸 수 없다. 대신 쿼리에서 오류가 나면 `Internal Server Error`가 나온다.

그렇다면 조건이 거짓일 때만 오류가 나게 만들면 된다.

```sql
' AND 1=(CASE WHEN <조건> THEN 1 ELSE 1/0 END) OR 'foo'='
```

`<조건>`이 참이면 정상 화면이, 거짓이면 0으로 나누면서 오류 화면이 나온다. 없던 신호를 직접 만들어 낸 셈이고, 비밀번호를 읽는 방법은 앞과 같다.

이때는 어떤 DB인지도 오류 유무로 알아낸다. `'||'`를 넣어도 오류가 없으면 `||`로 문자열을 잇는 DB이고, `FROM dual`까지 오류 없이 실행되어 Oracle로 판단했다.

---

## 오류 메시지에 값이 실릴 때

오류 메시지의 내용까지 화면에 나온다면 이야기가 달라진다. [Visible error 문제](/write-up/portswigger/sql-injection/write-up-portswigger---visible-error-based-sql-injection/)에서 비밀번호를 정수로 바꾸게 하면, DB는 바꾸지 못한 값을 메시지에 적어서 돌려준다.

```text
ERROR: invalid input syntax for type integer: "nohuxbh28xyke7cjuyrc"
```

처음부터 이렇게 나온 것은 아니다. 아이디와 비밀번호를 함께 꺼내는 구문을 넣자 메시지가 길이 제한에 걸려 중간에서 잘렸고, 구문을 줄여도 마찬가지였다. 결국 `TrackingId`의 원래 값까지 지우고 나서야 비밀번호가 끝까지 나왔다.

```sql
' OR 1=(SELECT password FROM users LIMIT 1)::int--
```

앞의 두 문제에서는 글자마다 여덟 번씩 요청했는데, 여기서는 한 번에 전부 나왔다. 그 차이가 얼마나 되는지 보기 위해 취약한 쿼리와 비밀번호는 그대로 두고, 응답에서 볼 수 있는 것만 바꿔 요청 수를 세었다.

| 응답에서 볼 수 있는 것 | 비밀번호 20자를 얻는 데 든 요청 |
| --- | --- |
| 조회한 결과 | 1 |
| 오류 메시지 | 1 |
| 문구가 있는지 없는지 | 168 |
| 오류가 났는지 안 났는지 | 168 |
| 응답에 걸린 시간 | 168 |

*PostgreSQL 16에서 같은 쿼리로 비교한 결과. 168은 20자 × 8비트에, 더 읽을 글자가 없음을 확인하는 8번을 더한 값이다.*

모두 같은 비밀번호를 얻었다. 값이 응답에 실리면 한 번으로 끝나고, 참과 거짓만 드러나면 비트 수만큼 요청해야 한다.

---

## 오류도 나지 않으면 시간을 잰다

표의 마지막 줄은 [응답 시간을 이용하는 문제](/write-up/portswigger/sql-injection/write-up-portswigger---blind-sql-injection-with-time-delays-and-information-retrieval/)에서 가져온 것이다. 이 문제에서는 조건이 거짓이어도, 쿼리에 오류가 나도 화면이 같다.  
하지만 서버가 쿼리가 끝나기를 기다렸다가 응답하므로, `pg_sleep()`으로 [쿼리를 늦추면 응답도 늦게 온다](/write-up/portswigger/sql-injection/write-up-portswigger---blind-sql-injection-with-time-delays/).

```sql
'||(CASE WHEN (<조건>) THEN pg_sleep(0.3) ELSE pg_sleep(0) END)--
```

여기서는 지연을 얼마로 할지가 문제였다. 이 문제의 비밀번호에는 참인 비트가 74개 있어서, 10초씩 늦추면 기다리는 시간만 12분이 넘는다.  
그렇다고 무작정 줄이면 원래의 응답 시간과 구분되지 않는다. 대상 서버가 해외에 있어서 아무것도 하지 않아도 평균 1.1초가 걸렸다. 그래서 0.3초만 늦추고, 1.3초를 넘으면 참으로 판단했다.

문구나 오류는 요청을 다시 보내도 같은 결과가 나오지만, 시간은 네트워크 상태에 따라 매번 달라진다. 실제 진단에서 이 방법을 쓴다면 같은 조건을 여러 번 보내 차이가 반복되는지 확인해야 한다.

---

## 응답이 쿼리를 기다리지 않는다면

[다음 문제](/write-up/portswigger/sql-injection/write-up-portswigger---blind-sql-injection-with-out-of-band-interaction/)에서는 시간도 쓸 수 없다. 쿼리가 응답과 따로 실행되어서, 쿼리가 오래 걸려도 응답은 바로 온다.

응답에 아무것도 나타나지 않는다면 응답이 아닌 곳에서 확인해야 한다. DB 서버가 내가 볼 수 있는 외부 서버로 요청을 보내게 하는 방법이다.

먼저 webhook.site 주소로 PostgreSQL과 Oracle의 구문을 하나씩 시도했지만 둘 다 요청이 오지 않았다. 문제의 안내를 다시 읽어 보니, 다른 곳을 공격하는 데 쓰이지 않도록 방화벽이 외부 통신을 막고 있었고 Burp Collaborator 서버만 허용되어 있었다. 주소를 Collaborator로 바꾸고 Oracle의 XML 기능으로 외부 주소를 읽게 하자 DNS 요청이 도착했다.

요청이 오지 않은 이유가 쿼리에 있지 않았던 것이다. 실제 서비스에서도 DB 서버의 외부 통신을 막아 두는 경우가 있으므로, 요청이 오지 않았다는 결과만으로 취약하지 않다고 판단하기는 어렵다.

외부 요청이 가능하면 값도 함께 내보낼 수 있다. [마지막 쿠키 문제](/write-up/portswigger/sql-injection/write-up-portswigger---blind-sql-injection-with-out-of-band-data-exfiltration/)에서는 조회할 도메인 앞에 비밀번호를 붙인다.

```text
<administrator의 비밀번호>.<collaborator-id>.oastify.com
```

DB 서버가 이 도메인을 찾으려고 보낸 DNS 요청에 비밀번호가 그대로 들어 있다. 앞의 표로 보면 다시 한 번에 끝나는 쪽이다.

---

## `Attack detected`가 나온다면

지금까지는 입력은 들어갔는데 결과가 보이지 않는 경우였다. 반대로 결과는 보이는데 입력이 막히는 경우도 있다.

[재고 확인 문제](/write-up/portswigger/sql-injection/write-up-portswigger---sql-injection-with-filter-bypass-via-xml-encoding/)는 상품 번호를 XML로 보내고 재고 수량을 돌려받는다. 번호에 `1-0`을 넣어도 `1`과 같은 수량이 나오므로 값이 쿼리에서 계산되고 있다고 추측할 수 있다. 그런데 `1 AND 1=1`을 넣으면 `Attack detected`가 나온다.

필터는 XML 원문에서 SQL 구문을 찾는다. 하지만 `&#65;`처럼 적은 문자는 필터를 지난 뒤 XML 파서가 `A`로 바꾼다.

```text
1 AND 1=1
&#49;&#32;&#65;&#78;&#68;&#32;&#49;&#61;&#49;
```

필터가 검사할 때는 서로 다른 문자열이지만 쿼리에는 똑같이 들어간다. [XSS Lab](/lab/portswigger-xss/)의 `onclick` 문제에서 `&#39;`가 필터를 지나간 것과 같은 순서다.

---

## 실제 서비스에서는 `OR 1=1`을 넣지 않는다

[첫 문제](/write-up/portswigger/sql-injection/write-up-portswigger---sql-injection-vulnerability-in-where-clause-allowing-retrieval-of-hidden-data/)의 답은 `' OR 1=1 --`이고, [로그인 문제](/write-up/portswigger/sql-injection/write-up-portswigger---sql-injection-vulnerability-allowing-login-bypass/)의 답은 `administrator' --`다. 문제를 풀 때는 가장 먼저 떠오르는 입력이지만, 실제 진단에서는 쓰지 않는다. 보안 교육을 받을 때 배웠고 실무에서도 지키는 원칙이다.

입력이 들어가는 쿼리가 조회 쿼리라는 보장이 없기 때문이다. 회원 1,000명이 있는 테이블에서 이름으로 이메일을 바꾸는 쿼리에 값을 넣어 보면 차이가 분명하다.

| `WHERE name='…'`에 넣은 값 | 바뀐 회원 |
| --- | --- |
| `u1` | 1명 |
| `u1' AND '1'='1` | 1명 |
| `u1' OR 1=1--` | 1,000명 |

*PostgreSQL 16에서 `UPDATE member SET email=…`을 실행한 결과*

조회 쿼리라고 해도 안심할 수는 없다. 주석은 뒤에 있던 조건과 함께 `LIMIT`까지 지운다. 10건만 가져오던 목록이 테이블 전체를 읽게 되면, 데이터가 많은 서비스에서는 그대로 부하가 된다.

그래서 조건을 넓히는 `OR` 대신 좁히는 `AND`를 쓰고, 뒤를 주석으로 지우는 대신 남는 따옴표의 짝을 맞춘다. 앞의 `Welcome back` 문제도 `' AND <조건> AND '1'='1` 형태로 비밀번호를 끝까지 읽을 수 있다.

16문제에는 나오지 않지만 `WHERE`가 아닌 곳에도 입력이 들어간다. 위치마다 원래 쿼리를 유지하면서 비교할 수 있는 입력은 다음과 같다.

| 입력이 들어간 곳 | 비교할 두 입력 |
| --- | --- |
| 문자열 조건 | `값' AND '1'='1` / `값' AND '1'='2` |
| 숫자 조건 | `1-0` / `1-1` |
| `ORDER BY` 뒤 | `(CASE WHEN 1=1 THEN name ELSE note END)` / `1=2` |
| `INSERT` 값 | `a'\|\|'b` / `ab` |

*PostgreSQL 기준. `CASE`에 넣는 두 컬럼은 자료형이 같아야 한다.*

조건에서는 조회 결과가 달라지는지, `ORDER BY`에서는 정렬 순서가 바뀌는지, `INSERT`에서는 둘 다 `ab`로 저장되는지 확인한다.

`ORDER BY`에 들어가는 컬럼 이름은 Prepared Statement의 `?`로 넘길 수 없다. 개발자가 문자열을 직접 이어 붙이기 쉬운 곳이라, 정렬 기능이 있으면 한 번 더 확인해 볼 만하다. 막는 쪽에서는 값은 Prepared Statement로 넘기고, 컬럼 이름과 정렬 방향은 미리 정한 목록에 있는 것만 받아야 한다.

---

## DB마다 다른 문법

같은 방법이라도 DB에 따라 구문이 다르다. [버전을 조회하는 문제](/write-up/portswigger/sql-injection/write-up-portswigger---sql-injection-attack-querying-the-database-type-and-version/)처럼 DB를 먼저 알아야 풀리는 문제도 있어서, 자주 쓴 구문을 모아 두었다.

| 구분 | Oracle | Microsoft | PostgreSQL | MySQL |
| --- | --- | --- | --- | --- |
| 문자열 연결 | `'foo'\|\|'bar'` | `'foo'+'bar'` | `'foo'\|\|'bar'` | `CONCAT('foo','bar')` |
| 부분 문자열 | `SUBSTR('foobar',4,2)` | `SUBSTRING('foobar',4,2)` | `SUBSTRING('foobar',4,2)` | `SUBSTRING('foobar',4,2)` |
| 주석 | `--comment` | `--comment` / `/*comment*/` | `--comment` | `#comment` / `-- comment` |
| 버전 조회 | `SELECT banner FROM v$version` | `SELECT @@version` | `SELECT version()` | `SELECT @@version` |
| 시간 지연 | `dbms_pipe.receive_message(('a'),1)` | `WAITFOR DELAY '0:0:1'` | `pg_sleep(1)` | `SLEEP(1)` |

더 많은 구문은 PortSwigger의 [SQL Injection Cheat Sheet](https://portswigger.net/web-security/sql-injection/cheat-sheet)에 있다.

---

## 마치며

화면에는 조회한 값이 나오지 않았지만, 쿼리가 참인지 거짓인지에 따라 달라지는 것은 문제마다 하나씩 남아 있었다.  
문구가 없으면 오류를, 오류가 없으면 시간을, 시간도 쓸 수 없으면 외부로 나가는 요청을 보았다. 참과 거짓만 구분할 수 있으면 나머지는 요청 수의 문제였다.

그래서 오류 메시지를 감추는 것만으로는 취약점이 없어지지 않는다. 한 번이면 되던 요청이 168번으로 늘어날 뿐이고, 스크립트로 보내면 몇 분이면 끝난다.  
진단할 때 화면에 변화가 없다는 것도 여러 신호 중 하나만 확인한 결과다. 오류와 시간, 외부 요청 중 어디까지 확인했는지에 따라 같은 결과라도 뜻이 달라진다.

---

> 참고자료  
> https://portswigger.net/web-security/sql-injection  
> https://portswigger.net/web-security/sql-injection/blind  
> https://portswigger.net/web-security/sql-injection/cheat-sheet  
> https://www.postgresql.org/docs/16/functions-datetime.html#FUNCTIONS-DATETIME-DELAY
