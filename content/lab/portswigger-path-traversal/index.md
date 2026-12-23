+++
date = '2026-06-30T14:00:00+09:00'
draft = false
title = '[Lab] PortSwigger Path Traversal - 경로 검증과 실제 파일 경로의 차이 분석'
summary = "PortSwigger Path Traversal 6문제의 입력을 여섯 가지 검사에 모두 넣어 비교하고, 검사한 값과 실제로 열린 경로가 달라지는 과정을 정리"
toc = true
tags = ["Path Traversal", "Directory Traversal", "Filter Bypass", "Canonicalization", "PortSwigger"]
aliases = ['/note/note-portswigger---path-traversal-토픽-정리-및-실습/']
+++

---

## 들어가며

쇼핑몰의 상품 이미지는 이런 주소로 불러오는 경우가 많다.

```html
<img src="/image?filename=7.jpg">
```

`filename`에 `../../../etc/passwd`를 넣으면, [Path Traversal의 첫 문제](/write-up/portswigger/path-traversal/write-up-portswigger---file-path-traversal-simple-case/)에서는 이미지 대신 서버에 있는 `/etc/passwd`의 내용이 나온다. 워낙 알려진 공격이라 `../`만 막으면 될 것 같다.

실제로 나머지 다섯 문제의 서버는 저마다 입력을 검사한다. `../`를 거부하거나 지우고, 정해진 경로로 시작하는지, `.jpg`로 끝나는지 확인한다.  
그런데 다섯 문제에서 모두 똑같은 `/etc/passwd`가 열렸다.

> 분명히 검사했는데 왜 같은 파일이 열렸을까?

---

## 검사마다 통과한 입력이 다르다

첫 문제의 서버는 이미지 폴더의 경로 뒤에 `filename`을 이어 붙인다.

```text
/var/www/images/ + ../../../etc/passwd  →  /etc/passwd
```

`..`는 상위 폴더를 뜻하므로 세 번 올라가면 최상위 폴더가 되고, 거기서 `etc/passwd`를 찾는다. 이 문제를 포함해 여섯 문제에서 `etc/passwd` 앞에 붙인 값은 다음과 같다.

| 서버가 한 검사 | `etc/passwd` 앞에 붙인 값 |
| --- | --- |
| ① [없음](/write-up/portswigger/path-traversal/write-up-portswigger---file-path-traversal-simple-case/) | `../../../` |
| ② [`../`가 있으면 거부](/write-up/portswigger/path-traversal/write-up-portswigger---file-path-traversal-traversal-sequences-blocked-with-absolute-path-bypass/) | `/` |
| ③ [`../`를 지움](/write-up/portswigger/path-traversal/write-up-portswigger---file-path-traversal-traversal-sequences-stripped-non-recursively/) | `....//`를 세 번 |
| ④ [거부한 뒤 한 번 더 디코딩](/write-up/portswigger/path-traversal/write-up-portswigger---file-path-traversal-traversal-sequences-stripped-with-superfluous-url-decode/) | `%252e%252e%252f`를 세 번 |
| ⑤ [이미지 폴더로 시작하는지](/write-up/portswigger/path-traversal/write-up-portswigger---file-path-traversal-validation-of-start-of-path/) | `/var/www/images/` 뒤에 `../../../` |
| ⑥ [`.jpg`로 끝나는지](/write-up/portswigger/path-traversal/write-up-portswigger---file-path-traversal-validation-of-file-extension-with-null-byte-bypass/) | `../../../`, 맨 뒤에는 `%00.jpg` |

어느 하나가 만능이라면 그것만 쓰면 될 텐데, 한 문제에서 통한 입력은 다른 문제에서 통하지 않았다. 문제의 설명대로 검사 여섯 가지를 만들고 여섯 입력을 모두 넣어 보면 이렇게 갈린다. 줄은 서버가 한 검사이고, 칸은 위의 표에서 같은 번호의 입력이다.

| | ① | ② | ③ | ④ | ⑤ | ⑥ |
| --- | :---: | :---: | :---: | :---: | :---: | :---: |
| ① | **O** | X | X | X | X | **O** |
| ② | X | **O** | X | X | X | X |
| ③ | X | X | **O** | X | X | X |
| ④ | X | X | X | **O** | X | X |
| ⑤ | X | X | X | X | **O** | X |
| ⑥ | X | X | X | X | X | **O** |

*`/etc/passwd`가 열리면 O. 경로를 계산해서 확인했으며, `%00`은 그 자리에서 문자열이 끝나는 것으로 계산한 결과*

검사가 있는 다섯 줄에서는 통과한 입력이 하나씩이고 모두 다르다. 그러면 각각의 검사는 무엇을 놓친 걸까?

---

## 거부하거나 지우거나

두 번째 문제는 `../`가 있으면 요청을 거부한다. 그런데 `../`를 쓰지 않고 `/etc/passwd`라고 전체 경로를 적으면 열린다.

전체 경로가 언제나 통하는 것은 아니다. 첫 문제에서도 같은 값을 넣어 보았지만 파일을 찾지 못했다. 경로를 글자 그대로 이어 붙이면 `/var/www/images//etc/passwd`가 되기 때문이다. 반면 경로를 합쳐 주는 함수 중에는 뒤에 전체 경로가 오면 앞의 경로를 버리는 것이 있다.

```python
>>> os.path.join('/var/www/images', '/etc/passwd')
'/etc/passwd'
```

거부하는 대신 `../`를 지우면 어떨까? 세 번째 문제가 그렇게 한다. 하지만 `....//`에서 가운데의 `../`를 지우면 양옆에 남은 글자가 붙어 다시 `../`가 된다.

```text
....//  =  .. + ../ + /   →   ../
```

거부하는지 지우는지는 실제로 있는 이미지 앞에 `../`를 붙여 보면 알 수 있다. `../12.jpg`를 보냈는데 이미지가 그대로 나온다면 `../`만 지워진 것이다. 오류가 나온다면 요청을 거부했거나, 검사하지 않고 상위 폴더에서 `12.jpg`를 찾은 것이다.

---

## 검사가 끝난 뒤의 디코딩

`....//`까지 막힌다면 `../`를 아예 다른 모양으로 보내야 한다. 네 번째 문제에 `../`를 URL 인코딩한 `%2e%2e%2f`를 넣으면 막힌다. 파라미터는 애플리케이션에 전달되기 전에 이미 한 번 디코딩되므로, 검사할 때는 다시 `../`가 되어 있다.

그런데 이 문제의 애플리케이션은 검사를 마친 값을 한 번 더 디코딩한다. 그래서 두 번 인코딩한 값을 보내면 검사하는 순간에는 `../`가 보이지 않는다.

| 단계 | 값 |
| --- | --- |
| 보낼 때 | `%252e%252e%252f` |
| 검사할 때 | `%2e%2e%2f` |
| 파일을 열 때 | `../` |

검사는 받은 값을 정확히 확인했다. 확인한 다음에 값이 바뀌었을 뿐이다.

---

## 앞과 뒤가 맞아도 다른 파일

다섯 번째 문제는 이미지의 전체 경로를 받는다. 금지할 문자를 찾는 대신 `/var/www/images/`로 시작하는지를 확인하므로, 앞의 방법보다 나아 보인다.

`/etc/passwd`를 넣으면 `Missing parameter 'filename'`이, `/var/www/images/nothing.jpg`를 넣으면 `No such file`이 나온다. 뒤의 응답은 검사를 통과해서 파일을 찾아보았다는 뜻이다. 그렇다면 앞부분은 그대로 두고 그 뒤에서 올라가면 된다.

```text
/var/www/images/../../../etc/passwd  →  /etc/passwd
```

글자로 보면 `/var/www/images/`로 시작하지만, `..`를 계산하고 나면 이미지 폴더 밖이다.

여섯 번째 문제는 반대로 끝이 `.jpg`인지 확인한다. 이번에는 `%00`을 넣어 끝을 두 개로 만든다. 애플리케이션에는 `../../../etc/passwd\0.jpg`가 `.jpg`로 끝나는 문자열이지만, 파일을 여는 시스템 콜은 `\0`에서 문자열이 끝났다고 보고 앞부분만 읽는다.

요즘은 이 방법이 거의 통하지 않는다. Python은 `\0`이 있는 경로를 열려고 하면 `ValueError: embedded null byte`를, Node.js는 `ERR_INVALID_ARG_VALUE`를 내고 파일을 열지 않는다. 그렇다고 확장자 검사가 충분해지는 것은 아니다. 끝이 `.jpg`이기만 하면 다른 폴더의 이미지도 여전히 열린다.

---

## 같은 검사를 마지막으로 옮기면

다섯 문제에서는 모두 검사와 파일을 여는 동작 사이에 무언가가 있었다. 경로를 합치고, 글자를 지우고, 디코딩하고, `..`를 계산하고, `\0`에서 끊었다. 그러면 이 과정이 모두 끝난 경로를 검사하면 되지 않을까?

```python
BASE = '/var/www/images'

path = os.path.realpath(os.path.join(BASE, filename))
if not path.startswith(BASE + '/'):
    abort(400)
```

다섯 번째 문제와 똑같이 시작 부분을 비교하지만, `realpath()`로 실제 경로를 구한 다음에 비교한다. 앞의 여섯 가지 서버에 이 검사를 넣고 같은 입력을 다시 보내면 `/etc/passwd`는 한 번도 열리지 않는다.

비교할 때 `BASE` 뒤에 `/`를 붙이는 것도 필요하다. 빠뜨리면 이름이 비슷한 `/var/www/images-backup/`도 통과한다. 그리고 이 검사 뒤에서 값을 다시 디코딩하면 네 번째 문제로 되돌아가므로, 파일을 열기 바로 앞에 두어야 한다.

---

## 페이로드를 고르기 전에

여섯 입력을 차례로 넣다 보면 하나는 통할 수 있다. 하지만 모두 실패했을 때 무엇이 막았는지 알 수 없다. 그래서 실제로 있는 이미지로 서버가 입력을 어떻게 바꾸는지부터 확인하고, `/etc/passwd`는 마지막에 넣는 것이 낫다고 생각한다.

| 보내 볼 입력 | 알 수 있는 것 |
| --- | --- |
| `12.jpg` | 정상 응답 |
| `nothing.jpg` | 파일이 없을 때의 응답 |
| `../12.jpg` | 이미지가 나오면 `../`를 지운다 |
| `%25312.jpg` | 이미지가 나오면 한 번 더 디코딩한다 |
| `nothing.txt` | `nothing.jpg`와 응답이 다르면 확장자를 검사한다 |
| `/etc/passwd` | 파일이 열리면 앞의 경로를 버린다 |

`%25312.jpg`는 `12.jpg`의 `1`을 두 번 인코딩한 값이다. 디코딩을 한 번만 하면 `%312.jpg`라는 없는 파일이 되고, 두 번 하면 `12.jpg`가 된다.  
두 번째 줄의 응답을 알아 두면 검사에 걸린 것과 파일이 없는 것을 구분할 수 있다. 다섯 번째 문제도 이 차이로 풀렸다.

확인할 파일로 `/etc/passwd`를 쓰는 것은 대부분의 리눅스에 있고, 누구나 읽을 수 있고, 비밀번호가 들어 있지 않기 때문이다. 이 파일이 열리면 다른 파일도 읽을 수 있다는 것이 확인되므로, 설정 파일이나 키까지 열어 볼 필요는 없다고 본다.

---

## 마치며

서버가 검사한 것은 사용자가 보낸 글자였고, 파일을 열 때 쓴 것은 그 글자를 합치고 지우고 디코딩해서 나온 경로였다.  
둘 사이에서 값이 바뀌는 방법이 문제마다 달랐기 때문에 통한 입력도 하나씩 달랐다.

그중 다섯 번째 문제는 확인하려던 것이 맞았다. 이미지 폴더 안에 있는지를 보려고 했고, 경로를 계산하기 전에 본 것만 문제였다. 같은 비교를 계산한 뒤로 옮기는 것만으로 여섯 입력이 모두 막혔다.  
파일이 정해져 있다면 이름 대신 번호를 받고, 어떤 파일을 열지는 서버가 고르게 하는 방법이 가장 간단하다.

---

> 참고자료  
> https://portswigger.net/web-security/file-path-traversal  
> https://docs.python.org/3/library/os.path.html#os.path.join  
> https://owasp.org/www-community/attacks/Path_Traversal
