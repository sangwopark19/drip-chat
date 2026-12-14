# HTML 상태창에 움직임 넣기

캐릭터 설정에서 고정 상태창을 켜고 「HTML로 꾸미기」에 아래 예시를 붙여 넣으세요. 기존 디자인을 유지하려면 필요한 부분만 옮겨 적으세요. 「예시로 시작하기」에서도 별이 위아래로 움직이는 모습을 볼 수 있습니다.

```html
<style>
  @keyframes wave {
    0%, 100% { transform: translateY(0); opacity: 1 }
    50% { transform: translateY(-4px); opacity: .6 }
  }
</style>
<div style="padding:12px">
  <span style="display:inline-block;animation:wave 2s ease-in-out infinite">✦</span>
  호감도 {{호감도|0}}
</div>
```

별은 2초에 한 번 위로 올라갔다가 돌아옵니다. 「움직임 끄기」를 누르면 원래 모습으로 돌아가고, 상태창을 접었다 펴도 그 화면에서는 멈춰 있습니다. 기기에서 동작 줄이기를 켜면 미리보기와 대화방 모두 정지 상태로 표시합니다.

## 지원 범위

| 항목 | 허용하는 값 |
| --- | --- |
| 효과 정의 | 속성 없는 `<style>` 안에 `@keyframes`만 씁니다. 이름은 영문자로 시작하며 영문·숫자·밑줄·하이픈을 포함해 32자까지입니다. 같은 상태창 안에서만 쓸 수 있습니다. |
| 단계 | `from`과 `to` 또는 정수 백분율로 시작과 끝을 포함합니다. 단계 간격은 0.5초 이상입니다. |
| 투명도 | `opacity`는 0~1입니다. |
| 변형 | 단계마다 `transform`에 `translateX` 또는 `translateY`(±12px), `scale`(0.85~1.15), `rotate`(±15deg), `none` 중 하나를 씁니다. 글자에 적용할 때는 `display:inline-block`을 권장합니다. |
| 재생 | 요소의 `style`에 `animation`으로 이름과 시간(1~30초, s 또는 ms)을 적습니다. 반복 횟수는 1~10 또는 `infinite`, 기본은 1회입니다. |
| 속도와 방향 | `linear`, `ease`(기본), `ease-in`, `ease-out`, `ease-in-out`과 `normal`(기본), `reverse`, `alternate`, `alternate-reverse`를 지원합니다. |
| 한도 | 한 상태창에 효과 8개, 효과당 8단계, 움직이는 요소 12개, 요소당 효과 1개입니다. 스타일 블록은 4,096자, 재생 값은 120자까지입니다. |

일반 CSS 선택자, 외부 파일, 스크립트, JSX, 효과 안의 변수와 상태 값은 지원하지 않습니다. 지원하지 않는 규칙이 섞인 스타일 블록은 통째로 제외합니다. 제작 화면에 안내가 뜨면 블록과 효과 이름을 확인하세요. 효과를 끈 상태에서도 중요한 글과 버튼이 보이도록 기본 모양을 먼저 완성하세요.
