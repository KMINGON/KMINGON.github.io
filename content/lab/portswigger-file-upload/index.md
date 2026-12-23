+++
date = '2026-10-08T20:30:00+09:00'
draft = false
title = '[Lab] PortSwigger File Upload - 업로드 검증부터 실행까지의 우회 분석'
summary = "PortSwigger File Upload 7문제에서 업로드 검사를 통과한 파일과 실제로 실행된 파일을 비교하고, 같은 코드가 이름과 폴더에 따라 다르게 처리되는 이유를 정리"
toc = true
tags = ["File Upload", "Web Shell", "Path Traversal", "Race Condition", "PortSwigger"]
+++

---

## 들어가며

프로필 사진을 올리는 기능에 사진 대신 `<?php phpinfo(); ?>`를 적은 PHP 파일을 올린다. [이 문제](/write-up/portswigger/file-upload/web-shell-upload-via-path-traversal/)에서는 아무 제한 없이 올라가는데, 파일의 주소를 열면 코드가 글자로 나온다.

![avatars 폴더에서 PHP 코드가 글자로 표시된 화면](images/php-source-in-avatars.png)

*그림 1. `/files/avatars/`에 저장된 파일을 연 화면*

내용은 그대로 두고 파일 이름만 `..%2ffake-image.php`로 고쳐서 다시 올리면, 이번에는 PHP가 실행된다.

![files 폴더에서 phpinfo 결과가 표시된 화면](images/php-execution-in-files.png)

*그림 2. `/files/`에 저장된 같은 파일을 연 화면*

> 올린 파일이 실행될지는 무엇이 정할까?

---

## 올라간 것과 실행된 것

파일 업로드 문제라고 하면 검사를 통과하는 PHP 파일을 만드는 것부터 떠올리게 된다. [File Upload 문제 7개](/write-up/portswigger/file-upload/)에서 서버가 한 검사와 이를 통과한 파일은 다음과 같다.

| 서버가 확인한 것 | 통과한 파일 |
| --- | --- |
| [없음](/write-up/portswigger/file-upload/remote-code-execution-via-web-shell-upload/) | `shell.php` |
| [`Content-Type`](/write-up/portswigger/file-upload/web-shell-upload-via-content-type-restriction-bypass/) | `image/png`라고 적은 `.php` |
| [없음, 대신 폴더의 실행을 끔](/write-up/portswigger/file-upload/web-shell-upload-via-path-traversal/) | 상위 폴더에 저장한 `.php` |
| [`.php` 확장자인지](/write-up/portswigger/file-upload/web-shell-upload-via-extension-blacklist-bypass/) | `.htaccess`와 `.file` |
| [`.jpg`나 `.png`로 끝나는지](/write-up/portswigger/file-upload/web-shell-upload-via-obfuscated-file-extension/) | `fake-image.php%00.png` |
| [이미지 파일의 내용인지](/write-up/portswigger/file-upload/remote-code-execution-via-polyglot-web-shell-upload/) | PNG의 앞 8바이트를 붙인 `.php` |
| [저장한 뒤에 확장자를 확인](/write-up/portswigger/file-upload/web-shell-upload-via-race-condition/) | 지워지기 전에 요청한 `.php` |

두 번째 문제의 `Content-Type`은 브라우저가 파일과 함께 적어 보내는 값이다. PHP 파일을 올리면서 `image/png`라고 적으면 그대로 통과한다.

하지만 도입에서 본 것처럼, 올라갔다고 해서 실행되는 것은 아니었다. 표의 네 번째 문제에서도 `.php5`와 `.php7`로 이름을 바꾸면 업로드는 되지만 코드는 실행되지 않는다. 통과한 파일 중 어떤 것이 실행되는지는 따로 확인해야 한다.

---

## 같은 코드를 이름만 바꿔 열어 보면

`<?php echo 7*6; ?>`라는 같은 코드를 여러 이름으로 저장하고 브라우저로 열었다. 실행되면 `42`가, 실행되지 않으면 코드가 그대로 나온다.

| 저장한 파일 | 응답 |
| --- | --- |
| `a.php` | **`42`** |
| `a.png` | 코드 그대로 |
| `a.php5` | 코드 그대로 |
| `a.php.png` | 코드 그대로 |
| PNG 8바이트를 붙인 `sig.png` | 코드 그대로 |
| PNG 8바이트를 붙인 `sig.php` | **PNG 8바이트와 `42`** |
| PHP를 끈 폴더의 `a.php` | 코드 그대로 |
| `.file`을 PHP로 지정한 폴더의 `a.file` | **`42`** |

*PHP 8.3과 Apache 2.4.72에서 확인한 결과*

내용이 모두 같은데 결과는 이름과 폴더에 따라 갈렸다. 웹 서버는 요청받은 파일의 확장자와 그 폴더에 적용된 설정을 보고, PHP에 넘길지 그대로 보낼지를 정한다. 파일의 내용이 이미지인지는 이 결정에 쓰이지 않는다.

여기서는 마지막이 `.php`인 파일만 PHP로 넘기도록 설정되어 있어 `a.php.png`가 실행되지 않았다. 설정이 다른 서버에서는 결과도 달라질 수 있다.

---

## 폴더를 옮기거나 설정을 올리거나

그림 1의 폴더는 표에서 PHP를 끈 폴더에 해당한다. 그렇다면 실행이 꺼지지 않은 폴더에 저장하면 된다.

파일 이름을 `../../image/blog/posts/fake-image.php`로 바꿔 올리면 응답에도 그 경로가 나온다. 하지만 막상 열어 보면 파일이 없다. 원래의 `/files/avatars/fake-image.php`를 열어야 방금 올린 내용이 나온다. 응답에 적힌 경로와 달리, 실제로는 이름에서 `../`가 지워진 채 저장된 것이다.

그래서 `/`를 인코딩한 `..%2ffake-image.php`를 올린다. 이름을 검사할 때는 `/`가 보이지 않고, 저장할 때는 디코딩되어 상위 폴더로 올라간다. [Path Traversal](/lab/portswigger-path-traversal/)에서 검사한 뒤에 값이 바뀌던 것과 같은 구조다.

[네 번째 문제](/write-up/portswigger/file-upload/web-shell-upload-via-extension-blacklist-bypass/)는 `.php`로 끝나는 파일을 거부한다. 다른 확장자는 올라가지만 실행되지 않는다. 그러면 실행되는 확장자를 직접 정할 수는 없을까?

Apache는 폴더마다 `.htaccess`라는 파일로 설정을 바꿀 수 있다. 사진 대신 다음 내용의 `.htaccess`를 올리면 그 폴더에서는 `.file`도 PHP로 실행된다.

```text
AddType application/x-httpd-php .file
```

금지한 확장자 목록에는 `.htaccess`가 없었다. 이 방법은 서버가 `.htaccess`를 읽도록 설정되어 있을 때만 통하며, Apache의 [기본값](https://httpd.apache.org/docs/2.4/mod/core.html#allowoverride)은 읽지 않는 것이다.

---

## 검사한 이름과 저장된 이름

[다섯 번째 문제](/write-up/portswigger/file-upload/web-shell-upload-via-obfuscated-file-extension/)는 `.jpg`와 `.png`만 허용한다. `fake-image.php%00.png`를 올리면 검사는 통과하고, 열리는 주소는 `/files/avatars/fake-image.php`다. 검사할 때의 확장자는 `.png`였지만 저장된 파일의 확장자는 `.php`가 되었다.

[여섯 번째 문제](/write-up/portswigger/file-upload/remote-code-execution-via-polyglot-web-shell-upload/)는 이름 대신 내용을 검사한다. 확장자가 `.png`여도 내용이 글자뿐이면 거부한다. 그런데 PNG 파일의 맨 앞에 있는 8바이트를 코드 앞에 붙이고 이름을 `.php`로 바꾸면 통과한다.

```text
89 50 4E 47 0D 0A 1A 0A
<?php phpinfo(); ?>
```

[공식 풀이](https://portswigger.net/web-security/file-upload/lab-file-upload-remote-code-execution-via-polyglot-web-shell-upload)에서는 정상적인 이미지의 메타데이터에 PHP 코드를 넣는다. 이 서버에서는 앞의 8바이트만으로도 충분했다.  
PHP는 `<?php` 앞에 있는 내용을 그대로 출력하고 코드를 실행한다. 앞의 표에서 `sig.php`가 PNG 8바이트와 `42`를 함께 내보낸 것도 이 때문이다.

---

## 지우기 전에 실행된 파일

[마지막 문제](/write-up/portswigger/file-upload/web-shell-upload-via-race-condition/)는 확장자를 제대로 확인하고, 허용하지 않는 파일은 삭제한다. 올리면 오류가 나오고 파일도 남지 않는다. 그런데 코드를 보면 순서가 이상하다.

```php
move_uploaded_file($_FILES["avatar"]["tmp_name"], $target_file);

if (checkViruses($target_file) && checkFileType($target_file)) {
    ...
} else {
    unlink($target_file);
```

파일을 웹에서 열 수 있는 폴더로 먼저 옮긴 다음에 검사한다. 검사가 끝나 지워질 때까지는 파일이 그 자리에 있으므로, 업로드 요청 바로 뒤에 파일을 요청하면 삭제되기 전에 실행된다.

---

## 실행되는지만 확인한다

나는 실제 진단에서 업로드 취약점을 찾으면 `phpinfo()`처럼 코드가 실행되는지 알 수 있는 데까지만 확인한다. 코드가 실행된 결과가 응답에 나왔다면 명령을 실행하는 웹 셸을 올리지 않아도 취약점은 설명된다.  
`phpinfo()` 화면에는 [환경 변수의 비밀키](/write-up/portswigger/information-disclosure/information-disclosure-on-debug-page/)까지 나올 수 있으므로, `42`처럼 계산한 값만 출력하는 코드도 좋은 방법이다. 어느 쪽이든 확인한 파일은 바로 지워야 한다.

| 바꿔 볼 것 | 확인할 것 |
| --- | --- |
| 파일 이름의 확장자 | 거부하는지, 새 이름으로 저장하는지 |
| 파일 부분의 `Content-Type` | 적어 보낸 값을 그대로 쓰는지 |
| 파일의 앞부분 | 내용을 어디까지 검사하는지 |
| 파일 이름의 `..%2f` | 다른 폴더에 저장되는지 |
| 저장된 파일의 주소 | 코드가 나오는지, 실행 결과가 나오는지 |

업로드 응답에 적힌 경로나 이름은 실제와 다를 수 있다. 세 번째 문제처럼 저장된 파일을 직접 열어 보아야 어디에 어떤 이름으로 저장되었는지 알 수 있다.

---

## 마치며

올린 파일이 실행될지는 저장된 이름과 저장된 폴더의 설정이 정했다. 업로드할 때 확인한 `Content-Type`이나 앞의 8바이트는 그 결정에 쓰이지 않았다.  
그래서 검사를 통과하는 방법은 문제마다 달랐지만, 마지막에는 모두 PHP로 처리되는 이름을 PHP가 켜진 폴더에 두는 것으로 끝났다.

막는 쪽에서는 검사를 늘리기 전에 이 두 가지를 사용자가 정하지 못하게 해야 한다. 서버가 이름과 확장자를 새로 정했다면 일곱 문제의 파일은 모두 이미지로만 열렸을 것이다.  
여기에 저장 폴더의 실행을 끄고, 검사가 끝나기 전에는 웹에서 열 수 없는 곳에 두면 마지막 문제와 같은 틈도 생기지 않는다.

---

> 참고자료  
> https://portswigger.net/web-security/file-upload  
> https://httpd.apache.org/docs/2.4/mod/core.html#allowoverride  
> https://owasp.org/www-community/vulnerabilities/Unrestricted_File_Upload
