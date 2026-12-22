+++
date = '2026-09-25T21:00:00+09:00'
draft = false
title = '[Note] Agent, Harness, Skills 이해하기'
summary = '글을 만들어 내는 모델이 어떻게 파일을 고치고 명령을 실행하는지 실제 실행 기록으로 확인하며 Agent, Harness, Skills, MCP, Hooks의 역할을 정리한다.'
toc = true
tags = ['AI', 'Agent', 'Harness', 'Skills', 'Codex', 'Claude Code']
+++

---

## 들어가며

ChatGPT에 오류 메시지를 붙여 넣고 고치는 방법을 물어본 적이 있을 것이다.  
답변으로 받은 코드를 에디터에 옮겨 실행해 보고, 또 실패하면 바뀐 오류를 다시 복사해 붙여 넣는다.

그런데 Claude Code나 Codex에서는 이 과정이 한 문장으로 끝난다.

```text
실패하는 로그인 테스트를 고쳐줘.
```

파일 이름도 오류 메시지도 알려 주지 않았는데, 알아서 파일을 찾아 읽고 코드를 고친 뒤 테스트 결과까지 알려 준다.

채팅창에서 답변하는 것도, Claude Code 안에서 일하는 것도 결국은 글을 만들어 내는 LLM이다.  
여기서 의문이 생겼다.

> “똑같이 글을 만들어 내는 모델인데, 왜 채팅창에서는 답변만 하고 Claude Code에서는 내 파일을 직접 고칠 수 있는 걸까?”

이번 글에서는 이 의문을 실제 실행 기록으로 확인하면서, Agent, Harness, Skills, MCP, Hooks가 각각 어느 자리에서 필요해지는지 살펴본다.

---

## 비교 실험: 같은 모델에서 도구만 빼 보기

채팅 서비스와 Claude Code는 모델부터 다를 수 있어서, 둘을 그대로 비교하면 무엇 때문에 차이가 나는지 알기 어렵다.  
다행히 Claude Code에는 모델이 사용할 수 있는 도구를 정하는 `--tools` 옵션이 있어, 모델과 요청은 그대로 두고 도구만 바꿔 볼 수 있다.

실험에 사용한 코드는 다음과 같다.

```python
def authenticate(token):
    session = SESSIONS.get(token)
    if session is None:
        return 401, None
    return 200, session["user"]
```

세션이 있는지만 확인하고 만료 시각은 보지 않아서, 만료된 세션을 거부해야 하는 테스트가 실패한다.  
(Claude Code 2.1.354와 Claude Sonnet 5.6으로 실행한 결과이며, 모델의 답변과 선택은 실행할 때마다 조금씩 달라질 수 있다.)

### 도구를 모두 뺀 경우

```bash
claude -p "실패하는 로그인 테스트를 고쳐줘." --tools ""
```

파일을 고치지는 못하더라도, 모델이 코드를 다룰 줄 안다면 적어도 어디를 고쳐야 하는지는 알려 줄 것 같다.  
그러나 돌아온 답변은 다음과 같았다.

> 이 세션에는 파일을 읽거나 명령을 실행할 도구가 없어서, 테스트를 직접 확인하거나 고칠 수 없습니다. 아래 내용을 붙여 주시면 원인을 찾아 수정 코드를 드리겠습니다.

오류 메시지를 복사해 붙여 넣던 채팅창으로 돌아가 버렸다.

### 도구 세 개를 준 경우

```bash
claude -p "실패하는 로그인 테스트를 고쳐줘." --tools Bash,Read,Edit --allowedTools Bash Read Edit
```

> 실패하던 로그인 테스트를 고쳤고, 이제 테스트 2개가 모두 통과합니다.

실제로 파일을 열어 보면 만료 시각을 확인하는 조건이 추가되어 있다.

```diff
-    if session is None:
+    if session is None or time.time() >= session["expires_at"]:
         return 401, None
```

모델과 요청이 같았으므로, 답변만 하느냐 파일까지 고치느냐를 가른 것은 `Bash`, `Read`, `Edit`라는 도구 세 개였다.

---

## 의문: 모델이 직접 명령을 실행한 걸까?

그렇다면 도구를 받은 모델은 명령을 직접 실행할 수 있게 된 것일까?

`--output-format stream-json --verbose` 옵션을 붙이면 실행하는 동안 오간 메시지를 그대로 볼 수 있다.  
모델이 테스트를 실행하려던 순간의 메시지에서 필요한 부분만 남기면 다음과 같다.

```json
{
  "role": "assistant",
  "content": [
    {
      "type": "tool_use",
      "id": "toolu_01741MgRdM1fC1UNCX43EkKr",
      "name": "Bash",
      "input": {
        "command": "cat session.py tests/test_login.py; python3 -m pytest -q 2>&1 | tail -40"
      }
    }
  ]
}
```

모델이 만든 것은 여기까지이다. `Bash`라는 이름과 실행할 명령이 적힌 JSON이고, 이것도 결국은 글이다.

이 글이 실제 명령이 되려면 JSON을 읽고 그대로 실행해 주는 쪽이 있어야 한다. 그 부분을 단순하게 코드로 옮기면 다음과 같다.

```python
import subprocess

def bash(command):
    result = subprocess.run(command, shell=True, capture_output=True, text=True)
    return result.stdout + result.stderr

tools = {"Bash": bash}

for block in response["content"]:
    if block["type"] == "tool_use":
        output = tools[block["name"]](**block["input"])
```

`name`으로 실행할 함수를 찾고 `input`을 넘기면, 그제서야 `subprocess.run`이 명령을 실행한다.

즉, 모델은 무엇을 실행하고 싶은지 적어서 요청할 뿐이고, 실제로 실행하는 것은 모델 바깥에 있는 Claude Code라는 프로그램이다.  
이렇게 모델이 요청할 수 있도록 제공한 기능을 Tool, 모델의 요청을 프로그램이 받아 실행하는 방식을 [Tool Calling](https://platform.claude.com/docs/en/agents-and-tools/tool-use/how-tool-use-works)이라고 한다.

### 보낸 적 없는 user 메시지

그런데 기록의 바로 다음 메시지에는 이상한 점이 있다.

```json
{
  "role": "user",
  "content": [
    {
      "type": "tool_result",
      "tool_use_id": "toolu_01741MgRdM1fC1UNCX43EkKr",
      "content": "... /usr/bin/python3: No module named pytest"
    }
  ]
}
```

`role`이 `user`로 되어 있지만, 사용자가 입력한 것은 처음의 한 문장이 전부이다.

이 메시지를 쓴 것도 Claude Code이다. 명령을 실행한 뒤 그 결과를 사용자의 메시지 자리에 넣어 모델에게 다시 보낸 것이다.  
[Claude의 도구 사용 문서](https://platform.claude.com/docs/en/agents-and-tools/tool-use/how-tool-use-works)에서도 처음의 메시지와 모델의 응답, 실행 결과를 담은 user 메시지를 합쳐 새 요청으로 보내도록 설명한다. 모델은 매번 지금까지의 대화 전체를 다시 받아 읽는 셈이다.

이 과정은 사실 낯설지 않다.  
코드를 실행하고, 오류를 복사해서, 채팅창에 다시 붙여 넣던 사람의 자리에 프로그램이 들어간 것이다.

![채팅창에서는 사람이 모델의 답변을 실행하고 결과를 붙여 넣고, Claude Code에서는 프로그램이 같은 일을 하는 모습을 비교한 그림](images/loop-compare.svg)

*그림 1. 모델과 터미널 사이에서 결과를 옮기는 쪽의 차이.*

---

## 새로운 의문: unittest로 바꾼 것은 누구일까?

앞의 결과에는 `pytest`가 설치되어 있지 않다는 오류가 담겨 있었다.  
그런데 이어지는 모델의 요청을 보면, 아무도 시키지 않았는데 테스트를 실행하는 명령이 바뀌어 있다.

```text
python3 -m pytest -q                         →  No module named pytest
python3 -m unittest discover -s tests -v     →  Ran 2 tests in 0.000s  OK
```

Claude Code 안에 `pytest`가 없으면 `unittest`를 쓰라는 코드라도 들어 있는 걸까?  
앞에서 만든 코드에 결과를 다시 보내는 부분까지 더해 전체 흐름을 단순하게 옮기면 다음과 같다.

```python
messages = [{"role": "user", "content": "실패하는 로그인 테스트를 고쳐줘."}]

while True:
    response = call_model(messages, tools)
    messages.append({"role": "assistant", "content": response["content"]})

    if response["stop_reason"] != "tool_use":
        break

    results = run_tools(response["content"])
    messages.append({"role": "user", "content": results})
```

이 코드 어디에도 `pytest`나 `unittest`는 나오지 않는다.  
프로그램은 모델이 도구를 요청하는 동안 실행하고 돌려주는 일을 반복할 뿐이고, 오류를 읽고 다음에 무엇을 할지 고른 것은 모델이다.

CI에서 흔히 쓰는 스크립트와 비교해 보면 차이가 드러난다.

```bash
python3 -m pytest -q && python3 deploy.py
```

이 스크립트는 `pytest`가 없으면 그 자리에서 멈춘다. 다음에 무엇을 할지 사람이 미리 정해 두었고, 정해 두지 않은 일은 일어나지 않는다.

Anthropic은 [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)에서 이렇게 미리 정해진 경로를 따라 LLM과 도구를 움직이는 방식을 Workflow, LLM이 과정과 도구 사용을 스스로 정해 나가는 방식을 Agent로 구분한다.  
즉, LLM을 쓰는지보다 다음 순서를 누가 정하는지가 둘을 가르는 기준이다.

---

## 반복문에는 없는 일, Harness

위의 코드가 전부라면 열 줄 남짓으로 Claude Code를 만들 수 있다는 말이 된다.  
이 반복문에 없는 것이 무엇인지는 앞의 실험에서 옵션 하나를 빼 보면 알 수 있다.

### 도구는 주고 허락은 하지 않은 경우

`--tools`는 모델이 요청할 수 있는 도구를 정하고, `--allowedTools`는 묻지 않고 실행해도 되는 도구를 정한다. 이번에는 `--allowedTools`를 빼고 실행한다.

```bash
claude -p "실패하는 로그인 테스트를 고쳐줘." --tools Bash,Read,Edit
```

모델은 파일을 읽고 고칠 곳까지 찾아 `Edit`을 요청했지만, 돌아온 결과는 다음과 같았다.

```json
{
  "type": "tool_result",
  "is_error": true,
  "content": "Claude requested permissions to write to .../session.py, but you haven't granted it yet."
}
```

모델이 올바른 요청을 했는데도 Claude Code가 실행하지 않은 것이다. `session.py`도 그대로였다.

### 반복할수록 길어지는 대화

모델이 매번 대화 전체를 다시 받는다는 점도 그냥 넘어갈 수 없다.  
도구 세 개를 주고 허락까지 한 첫 실험에서, 모델을 호출할 때마다 들어간 입력의 크기는 다음과 같다.

| 호출 | 입력 토큰 |
| --- | --- |
| 1번째 | 6,477 |
| 2번째 | 6,638 |
| 3번째 | 7,161 |
| 4번째 | 7,510 |

사용자가 보낸 것은 한 문장인데 첫 호출부터 6천 토큰이 넘는다. 도구의 사용법과 기본 지침을 Claude Code가 함께 넣어 보내기 때문이다.  
여기에 파일 내용과 실행 결과가 계속 쌓이므로, 파일이 두 개뿐인 프로젝트에서도 호출할 때마다 입력이 늘어난다. Claude Code는 이 입력이 한도에 가까워지면 지금까지의 대화를 요약해서 줄인다.

이처럼 모델에게 도구를 쥐여 주고, 요청을 허락하거나 막고, 무엇을 읽힐지 관리하는 바깥쪽 프로그램을 Harness라고 한다. [Claude Code 문서](https://code.claude.com/docs/en/how-claude-code-works)에서도 모델을 둘러싼 이 계층을 agentic harness라고 부른다.

앞의 반복문은 Harness의 뼈대였던 셈이고, 같은 모델이라도 어떤 Harness 안에 있느냐에 따라 할 수 있는 일이 달라진다.

---

## 매번 하던 설명을 적어 두는 Skill

첫 실험의 답변 끝에는 이런 말이 붙어 있었다.

> 수정 전에는 테스트를 돌려 보지 못해서, 실패 원인은 코드를 읽고 판단한 것입니다.

`pytest`를 먼저 실행했다가 실패하는 바람에, 고치기 전에 무엇이 실패하는지 확인하지 못한 것이다.  
사람이라면 한 번 겪은 뒤로는 `unittest`부터 실행하겠지만, 따로 남겨 두지 않으면 새로 시작한 대화의 모델은 이 일을 알지 못한다.

그렇다고 매번 같은 설명을 입력하기는 번거로우므로, 프로젝트에 다음과 같은 파일을 만들어 둔다.

```markdown
---
name: login-test
description: 로그인·세션 테스트가 실패했을 때 원인을 조사하고 고치는 절차
---

1. 테스트는 `python3 -m unittest discover -s tests -v`로 실행한다. pytest는 설치되어 있지 않다.
2. 코드를 고치기 전에 실패한 결과를 먼저 확인한다.
3. 고친 뒤 같은 명령으로 다시 실행한다.
```

`.claude/skills/login-test/SKILL.md`에 저장하고 같은 요청을 보내면, 이번에는 모델이 가장 먼저 이 파일을 찾는다.

```text
Skill  {"skill": "login-test"}
Bash   python3 -m unittest discover -s tests -v   →  FAILED (failures=1)
Read   session.py, tests/test_login.py
Edit   session.py
Bash   python3 -m unittest discover -s tests -v   →  OK
```

`pytest`를 거치지 않았고, 고치기 전에 실패부터 확인했다.

이렇게 특정 작업에 필요한 지침을 묶어 둔 것을 [Skill](https://code.claude.com/docs/en/skills)이라고 한다.  
모델이 처음에 받는 것은 Skill의 이름과 설명이고, 기록에서도 세 줄의 본문은 모델이 `Skill` 도구를 요청한 뒤에야 user 메시지로 들어왔다. 앞에서 본 것처럼 입력은 계속 길어지므로, 필요한 순간에만 본문을 읽게 한 것이다.

즉, Skill은 필요할 때 대화에 끼워 넣는 작업 설명서이고, 모델은 이것을 읽고 다음 행동을 고른다.

---

## 새로운 의문: 설명서에 적으면 무엇이든 할 수 있을까?

그렇다면 Skill에 “42번 이슈를 먼저 확인하라”고 적어 두면 어떨까?  
이슈가 별도의 서비스에 있다면 모델은 읽어야 한다는 것을 알아도 읽을 방법이 없다. 이때 필요한 것은 설명이 아니라 도구이다.

도구를 추가하려면 모델에게 어떤 도구가 있는지 알려 주고, 요청이 오면 실행해 결과를 돌려주면 된다. 이슈를 조회하는 작은 서버에서 그 부분만 남기면 다음과 같다.

```python
if method == "tools/list":
    return {"tools": [{"name": "get_issue", "description": "이슈 번호로 이슈의 내용을 조회한다.", ...}]}

if method == "tools/call":
    issue_id = params["arguments"]["issue_id"]
    return {"content": [{"type": "text", "text": ISSUES[issue_id]}]}
```

42번 이슈에는 코드만 봐서는 알 수 없는 조건을 적어 두었다.

> 만료된 세션으로 요청해도 200이 반환된다. 서버 간 시계 오차가 있으므로 만료 시각에서 30초가 지난 뒤부터 거부해야 한다.

이 서버를 연결한 뒤 “42번 이슈를 확인하고 로그인 코드를 고쳐줘.”라고 요청하면 기록에 새로운 이름이 나타난다.

```json
{
  "type": "tool_use",
  "name": "mcp__issues__get_issue",
  "input": { "issue_id": 42 }
}
```

그리고 수정된 코드에는 이슈에만 적혀 있던 30초가 반영되었다.

```python
CLOCK_SKEW_SECONDS = 30

if now >= session["expires_at"] + CLOCK_SKEW_SECONDS:
    return 401, None
```

Claude Code는 이 서버를 처음 보는데도 `tools/list`로 어떤 도구가 있는지 물어보고, `tools/call`로 실행을 맡겼다.  
도구를 묻고 호출하는 방법이 [MCP(Model Context Protocol)](https://modelcontextprotocol.io/docs/2026-07-28/learn/architecture)라는 규약으로 정해져 있기 때문이다. 덕분에 한 번 만든 서버는 MCP를 지원하는 다른 프로그램에도 연결할 수 있다.

모델이 하는 일은 `Bash`를 요청할 때와 똑같다. 이름과 인자를 적었을 뿐이고, 그 요청이 향하는 곳이 내 컴퓨터의 명령에서 바깥 서버로 넓어진 것이다.

---

## 모델에게 맡기지 않는 일, Hook

Skill에는 고친 뒤 테스트를 다시 실행하라고 적었고, 모델은 그대로 따랐다.  
하지만 이는 모델이 읽고 그렇게 하기로 고른 것이라서, 다음에도 반드시 따른다고 장담할 수는 없다.

빠뜨리면 안 되는 일이라면 모델에게 부탁하는 대신 Claude Code가 직접 실행하게 만들 수 있다. 다음은 `Edit`이나 `Write`가 실행될 때마다 그 내용을 `hook.log`에 남기는 설정이다.

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "Edit|Write",
        "hooks": [{ "type": "command", "command": "cat >> hook.log" }]
      }
    ]
  }
}
```

이 설정을 두고 다시 실행하면 모델이 요청하지 않았는데도 `hook.log`가 만들어진다.

```json
{"hook_event_name": "PostToolUse", "tool_name": "Edit", "tool_input": {"file_path": ".../session.py", ...}}
```

이렇게 정해진 순간에 Harness가 실행하는 명령을 [Hook](https://code.claude.com/docs/en/hooks-guide)이라고 한다.

그렇다면 이제 파일이 바뀔 때마다 빠짐없이 기록된다고 봐도 될까?  
같은 설정에서 모델에게 `Bash`만 주고 실행하자, `session.py`는 고쳐졌지만 `hook.log`는 만들어지지 않았다. 모델이 `Edit` 대신 `Bash`로 파일을 고치는 스크립트를 실행했기 때문이다.

즉, 이 Hook이 보장하는 것은 파일이 바뀌는 순간이 아니라 `Edit`이나 `Write`가 실행되는 순간이다. 꼭 지켜야 하는 일을 Hook으로 옮길 때는 모델이 다른 도구로 같은 일을 할 수 있는지도 함께 확인해야 한다.

---

## 결론

처음의 의문으로 돌아가 보면, 채팅창과 Claude Code의 차이는 모델이 쓴 글을 누가 받아서 움직이느냐에 있었다.  
채팅창에서는 사람이 답변을 읽고 실행한 뒤 결과를 붙여 넣었고, Claude Code에서는 Harness가 그 일을 대신한다.

나머지 용어도 이 반복의 어느 자리에 있는지로 정리할 수 있다.

| 용어 | 맡은 자리 | 실험에서 확인한 것 |
| --- | --- | --- |
| Tool | 모델이 요청할 수 있는 기능 | 도구를 빼자 답변만 했다 |
| Agent | 결과를 보고 모델이 다음 행동을 정하는 방식 | `pytest`가 없자 `unittest`로 바꿨다 |
| Harness | 요청을 실행하고 권한과 대화를 관리하는 프로그램 | 허락하지 않은 수정을 막았다 |
| Skill | 필요할 때 대화에 넣는 작업 설명서 | 고치기 전에 실패부터 확인했다 |
| MCP | 바깥의 도구를 연결하는 공통 규약 | 이슈에만 있던 30초를 반영했다 |
| Hook | 정해진 순간에 Harness가 실행하는 명령 | `Edit`에는 실행되고 `Bash`에는 실행되지 않았다 |

실험 내내 모델은 바꾸지 않았다. 달라진 것은 어떤 도구를 주고, 무엇을 읽히고, 무엇을 막았는지였다.  
따라서 AI에게 맡긴 작업이 기대와 다르게 끝났다면, 더 좋은 모델로 바꾸기 전에 그 모델이 무엇을 할 수 있었고 무엇을 읽었는지부터 기록에서 확인해 보는 것이 좋다고 생각한다.

---

> 참고자료  
> https://platform.claude.com/docs/en/agents-and-tools/tool-use/how-tool-use-works  
> https://www.anthropic.com/engineering/building-effective-agents  
> https://code.claude.com/docs/en/how-claude-code-works  
> https://code.claude.com/docs/en/skills  
> https://agentskills.io/specification  
> https://modelcontextprotocol.io/docs/2026-07-28/learn/architecture  
> https://code.claude.com/docs/en/hooks-guide  
