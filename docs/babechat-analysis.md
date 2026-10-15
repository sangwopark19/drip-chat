# 베이비챗(babechat.ai) 분석 노트

2026-10-14, [REA](https://github.com/morluto/rea) `rea-agents@6.4.0` CLI와 브라우저 관찰로 공개 화면과 로그인 후 화면을 분석했다. 결제·좋아요·메시지 전송처럼 계정 상태를 바꾸는 동작은 하지 않았고, 약관 동의 모달도 누르지 않았다. 이 문서는 기능 구조를 이해하기 위한 기록이며, 베이비챗의 문구·이미지·캐릭터·브랜드는 Drip Chat에 쓰지 않는다.

## 분석 방법

| 단계 | 도구 | 결과 |
| --- | --- | --- |
| 대상 탐색 | `rea list-browser-targets` (전용 프로필 Chrome, CDP 127.0.0.1:9222) | 홈·캐릭터 프로필·채팅 페이지 타깃 |
| 정적 번들 분석 | `rea analyze-web-bundle` | 스크립트 108개, 라우트·엔드포인트 후보 285개 |
| 화면 구조 | 내장 브라우저(읽기·스크린샷) | 홈, 프로필 모달/페이지, 채팅, 내 캐릭터, 제작 폼 |
| 로직 확인 | 수집한 Next.js 청크의 문자열·호출부 검토 | 채팅 요청 본문, 로어북 매칭, 감정 이미지 치환 |

## 프론트엔드 구성

- Next.js App Router, `[locale]` 다국어 세그먼트(next-intl), 라우트 그룹 `(auth)`.
- 확인된 페이지: `/dashboard`(홈), `/character/u/[character]/profile`, `/character/u/[character]/chat?scenario=N&roomId=M`, `/character/my`, `/character/create?draft=none&tab=profile`, `/notice/[noticeId]`, `/policy/*`.
- 상태·데이터: TanStack Query(`roomInfo`, `allMessages` 등 쿼리 키), react-hook-form, zustand(채팅 설정: `isAutoScroll`, `impersonation`, `outputLanguage`, `memoryLimit`).
- 스트리밍: Vercel AI SDK `useCompletion`/`useChat` 계열 훅으로 별도 API 서버(`babechatapi.com/{locale}/api/...`)에 Bearer 토큰과 함께 요청.
- 업로드: Vercel Blob 클라이언트 업로드(`handleUploadUrl: "/api/upload"`).
- 그 외: Toss Payments·FirstPay 결제, Firebase Remote Config, GA4, Langfuse.

## 핵심 기능과 근거

### 캐릭터 데이터 (제작 폼 필드)
`name`, `description`, `images[]`(각 이미지에 `emotion` 라벨), `systemPrompt`, `characterDetails`(height, weight, likes, dislikes, interests, jobs, location …), `startingScenarios[]`(`initialTitle`, `initialAction`, `initialMessage`, `date`, `playGuide`, `replySuggestions`), `keywordBooks[]`(로어북), `hashtags`, `category`, `visibility`(공개/비공개/링크 공개), `isAdult`, `targetGender`, `recommendedModel`, `modelConfig`.

제작 화면 탭: 프로필 → 캐릭터 설정 → 캐릭터 에셋 → 시작 상황 → 로어북 → 기타 설정 및 등록. 우측에 "채팅 테스트"(최대 10회)와 AI 자동 생성(`/api/characters/generate/prompt`, `/generate/opening`, `/details/auto`).

### 채팅 요청
`POST {API}/{locale}/api/[u/]message/{characterId}` 본문:
`proChatCount`(무료 모델이면 0), `model`, `outputLanguage`, `impersonation`, `memoryLimit`, `outputLevel`(답변 길이), `thinkingLevel`, `isMultipleImage`.
대화방은 `/api/message-room/{characterId}/{isStoryMode}/{roomId}` 단위이며 분기(`/branch`, `branchPointMessageId`)와 메시지 삭제를 지원한다.

### 로어북 매칭 (클라이언트 미리보기 코드)
최근 5개 메시지 내용을 합쳐 소문자로 바꾸고, 키워드가 하나라도 포함된 로어북 항목을 찾아 **최대 3개**의 `content`를 줄바꿈으로 이어 프롬프트에 넣는다.

### 감정 이미지
에셋 이미지마다 `emotion` 라벨이 있고(기본값은 파일명), 모델 응답의 `img:[라벨]` 토큰을 해당 이미지로 치환한다. 라벨이 정확히 일치하지 않으면 `-` 앞부분으로 다시 찾는다.

### 경제 시스템
유료 재화 "프로챗", 무료 포인트, 출석 체크(`/api/check-in`, `/check-in/plus`), 패스 구독, 자동 충전, 쿠폰, 마일리지, 룰렛(`/api/spin`).

### 기타
댓글, 좋아요, 크리에이터 팔로우, 알림, 공지, 신고, 업적·배지, 크리에이터 클럽, 이미지 생성, 음성, 성인 인증(NICE 본인인증), 세이프티 모드.

## Drip Chat 구현 대응

| 베이비챗 | Drip Chat |
| --- | --- |
| 별도 API 서버 + Bearer | Next.js Route Handler + Better Auth 쿠키 세션 |
| 프로챗 | 드립(`user.points`, `point_transactions`) |
| `img:[라벨]` 치환 | 응답 첫 줄 `<status emotion="라벨"/>`로 감정 이미지 선택 + 날짜·장소 상태바 |
| 로어북 최근 5개·최대 3개 | 동일 규칙 (`lib/ai/prompt.ts`) |
| 모델별 차감 | `ai_models.cost`, 무료 모델 일일 한도 |
| NICE 본인인증 | 미구현 — 관리자만 `adultVerified` 설정 |
| 결제(토스·퍼스트페이) | 모의 충전 |
