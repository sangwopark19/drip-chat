# Drip Chat 아키텍처

AI 캐릭터 롤플레이 채팅 서비스. 배포·운영 절차는 [DEPLOYMENT.md](./DEPLOYMENT.md).

## 스택

| 영역 | 선택 | 비고 |
| --- | --- | --- |
| 프레임워크 | Next.js 16 App Router (`cacheComponents`, Turbopack) | 문서: `node_modules/next/dist/docs/` |
| UI | Tailwind CSS v4 + shadcn/ui(Radix) + lucide-react | 다크 테마 고정, 브랜드 그라디언트 `bg-brand`/`text-brand` |
| DB | Drizzle ORM, Postgres 방언 | 로컬: PGlite(`.data/pglite`), 운영: `DATABASE_URL`(Supabase Transaction pooler) |
| 인증 | Better Auth (이메일/비밀번호, 선택적 Google) | 비밀번호 재설정·이메일 인증 메일, 회원 탈퇴(7일 재가입 제한) |
| LLM | Vercel AI SDK v7 + `@ai-sdk/openai-compatible` → Venice.ai | 키가 없으면 Mock 모델 |
| 이미지·음성 | Venice `/image/generate`, `/audio/speech` (`lib/ai/venice-media.ts`) | 키가 없으면 모의 이미지(SVG), 음성은 비활성 |
| 임베딩 | Venice `text-embedding-multilingual-e5-large-instruct` | 세부기억 검색. 없으면 키워드 겹침 |
| 파일 | `lib/storage` (local / supabase / s3) | 업로드: `POST /api/upload` |
| 결제 | 토스페이먼츠 결제창 v2 / 모의 결제 / 비활성 (`lib/payments.ts`) | 키·환경 변수로 결정. successUrl·failUrl은 `/store/payment/success|fail` |
| 메일 | Resend HTTP API (`lib/mail.ts`) | 키가 없으면 서버 로그에 링크 |
| 정기 작업 | Vercel Cron `GET /api/cron/daily` (매일 09:00 KST) | `CRON_SECRET` 필요 |

## 디렉터리

```
src/
  app/
    (auth)/            로그인·가입·비밀번호 재설정
    (main)/            앱 셸(사이드바·헤더·모바일 하단 탭)이 붙는 모든 페이지
      admin/           관리자 콘솔
      settings/        설정 허브와 하위 설정
      store/           충전·이용권·리워드·이용 내역
    api/               Route Handlers (auth, upload, chat, images, payments, cron 등)
    files/[...key]/    로컬 저장소 파일 서빙
  components/          화면별 컴포넌트, ui/는 shadcn 프리미티브, common/은 공용(신고 다이얼로그 등)
  db/                  schema.ts(단일 스키마), index.ts(드라이버 선택)
  lib/
    actions/           공용 서버 액션 ("use server"), ActionResult 반환
    ai/                provider.ts(텍스트·임베딩), prompt.ts(프롬프트), models.ts, venice-*.ts
    chat/              context.ts(문맥), memory.ts(메모리북·세부기억), pricing.ts(차감 계산)
    queries/           읽기 전용 조회 (server-only)
    points.ts          드립 지갑 (paid/bonus 묶음)
    passes.ts          이용권
    payments.ts        주문·결제·자동 충전
    notifications.ts   알림
    badges.ts          업적 배지
    creator.ts         크리에이터 등급·스타·일일 정산
    images.ts          AI 이미지 생성 공통 로직
    moderation.ts      신고 사유·정지·차단
    rate-limit.ts      DB 기반 요청 제한
    settings.ts        운영 설정(app_settings)
    config.ts          운영 상수 (1드립 ≈ 1원 기준)
scripts/               migrate / seed / sync-models (tsx)
drizzle/               SQL 마이그레이션 (drizzle-kit generate)
```

## 규약

- **Cache Components**: 요청 데이터(`cookies()`, `headers()`, DB 조회)를 읽는 async 컴포넌트는 반드시 `<Suspense>` 안에서 렌더한다. 페이지는 동기 컴포넌트로 두고 `params`/`searchParams` Promise를 Suspense 안의 async 컴포넌트로 넘긴다. DB 조회에 `"use cache"`는 쓰지 않는다(빌드 시 DB 접근 방지).
- **요청 시점 실행**: PGlite·postgres 조회와 `Date.now()`는 프리렌더 중 실행되면 안 된다. `lib/queries/*`, `lib/ai/models.ts`의 조회 함수와 `getCurrentUser()`는 시작부에서 `await connection()`을 호출한다. 컴포넌트에서 `db`를 직접 읽을 때는 그 전에 `getCurrentUser()`/`requireUser()`를 먼저 await 하거나 `await connection()`을 호출한다.
- **URL 훅**: 레이아웃 등 Suspense 밖에서 `usePathname()`/`useSearchParams()`를 쓰지 않는다. 필요하면 `SidebarNav`처럼 Suspense로 감싸고 활성 표시 없는 fallback을 둔다.
- **세션**: `getCurrentUser()`(요청당 1회 캐시) / `requireUser(path)` / `requireAdmin()`. 포인트 등 최신값은 DB에서 읽는다. 이용 정지는 `isSuspended(user)`로 확인한다.
- **서버 액션**: `src/lib/actions/*.ts` 또는 라우트 옆 `actions.ts`, 첫 줄 `"use server"`. 입력은 zod로 검증, 반환은 `ActionResult`(`ok()`/`fail()`). 권한은 액션 안에서 다시 확인한다. 화면 갱신은 `refresh()`(`next/cache`). 응답과 무관한 후속 처리(알림·배지·기억 갱신)는 `after()`(`next/server`).
- **클라이언트 토스트**: `import { toast } from "sonner"`.
- **이미지**: 업로드는 `POST /api/upload` (FormData `file`) → `{ url }`. 캐릭터 이미지는 `characters.images` JSON 배열이며 0번이 대표 이미지, `hidden`이면 비공개 에셋(대화 중 등장하면 그 방에서 해금).
- **ID**: 앱 테이블은 uuid, Better Auth 테이블(user 등)은 text.
- **노출 조건**: 목록은 `listableWhere(viewer)`(공개·승인·정상·성인 필터·차단 제외), 단건 접근은 `characterAccess(c, viewer)`로 상태(삭제·위반·비공개·심사 중·성인 게이트)를 구분해 안내 화면을 보여 준다. 캐릭터 삭제는 소프트 삭제(`status = "deleted"`).
- **성인 콘텐츠**: `characters.isAdult` 캐릭터는 `canSeeAdult(user)`(성인 인증 + 사용자가 켬)일 때만 노출. 성인 인증은 본인인증 연동 전까지 사용자가 신청하고 관리자가 승인한다.
- **카피**: 한국어, 존댓말 UI 문구. 다른 서비스의 문구·이미지·브랜드를 가져다 쓰지 않는다.

## 재화

- **드립**(1드립 ≈ 1원): `point_lots` 묶음으로 관리한다. `paid`(충전, 만료 없음)와 `bonus`(가입·출석·룰렛·쿠폰·추천·교환, 유효기간 있음). 사용할 때는 보너스 → 만료 임박 → 오래된 순으로 차감하고, `user.points`는 합계 캐시다. 비상업 캐릭터는 보너스만(`bonusOnly`), 후원은 유료만(`paidOnly`) 쓴다. 만료는 일일 cron이 정리한다.
- **무상 보상과 이메일 인증**: 메일 발송이 설정된 환경(`mailEnabled()`)에서는 이메일을 인증한 계정만 출석·룰렛·쿠폰·친구 초대 보상을 받는다(`rewardUser`, 추천한 사람도 인증 계정이어야 보상). 가입 축하 드립은 처음부터 인증된 계정(Google 가입)이면 가입 직후, 아니면 이메일 인증 때(`afterEmailVerification`) 계정당 한 번 준다. 메일 발송이 없으면 인증할 방법이 없으므로 이 조건은 꺼진다.
- **이용권**(`user_passes`): 무제한 이용권(스탠다드 모델 기본 차감 면제), 출석 플러스(출석 보너스 추가), 메모리+(세부기억). 같은 종류를 다시 사면 만료 시각부터 이어 붙인다.
- **주문**(`orders`): 금액은 서버 상품 정의로만 정한다. 토스페이먼츠는 successUrl의 금액을 주문과 대조한 뒤 승인 API를 호출한다. 지급(`fulfillOrder`)은 pending → paid 전환에 성공한 요청만 수행해 중복 지급을 막는다.
- **스타**(크리에이터 수익, 1스타 ≈ 1원): 다른 사용자가 내 캐릭터 대화에 쓴 **유료 드립**(`messages.paidCost`) × 등급별 적립률(+드립 온리 가산)을 매일 전날분으로 정산한다(`creator_earnings` 기본키로 중복 방지). 후원은 70%가 스타로 적립된다. 스타는 드립으로 교환하거나 정산 신청할 수 있다.
- **크리에이터 등급**: 공개 캐릭터 수·유료 대화 수·팔로워 수로 정한다. 유료 대화 수는 정산과 같은 거래 원장에서 다른 사용자가 전체 공개(`visibility = "public"`) 중인 내 캐릭터에 유료 드립을 쓴 `chat` 거래 수에서 유료 몫을 돌려받은 `refund` 거래 수를 뺀 값이다(`countPaidChats`). 링크 공개·비공개 캐릭터, 본인 대화, 보너스 드립만 쓴 대화, 무료 모델·무제한 이용권 대화는 세지 않는다. `characters.chatCount`는 화면 표시용 단순 대화 수라 등급에 쓰지 않는다.

## 채팅 엔진

- 방(`chat_rooms`) 단위로 메시지(`messages`)를 저장한다. 메시지 ID는 `useChat`과 공유한다.
- `POST /api/chat` 순서: 권한·정지·요청 제한 확인 → 사용자 메시지 저장 → 문맥 구성(`buildChatContext`) → 차감액 계산(`messageCost`: 모델 + 답변 길이 + 유저노트 확장 + 세부기억 확장 + 실제 적용된 로어북 초과분, 무제한 이용권은 스탠다드 모델 기본 차감 면제) → 차감(실패하면 사용자 메시지 되돌림) → 스트리밍 → 완료 시 저장, 실패 시 같은 종류로 환불 → `after()`에서 메모리북·세부기억 갱신, 배지, 자동 충전.
- 시스템 프롬프트(`lib/ai/prompt.ts`): 플랫폼 규칙(유저 사칭 모드 반영) → 캐릭터 정보/설정 → 로어북(최근 5개 메시지 키워드, 방별 적용 개수) → 시작 상황 → 페르소나 → 유저노트(라이브러리에서 고른 노트 또는 방 메모) → 메모리북 → 떠올린 기억(세부기억) → 출력 형식(소설 모드·출력 언어) → 단축어·이어쓰기·재생성 방향 지시.
- 응답 첫 줄 `<status date location emotion/>`를 파싱해 상태바와 감정 이미지(`images[].emotion`)를 표시한다. 모델이 기록의 형식을 따라 하므로, 모델 입력에서만 시작 장면 앞에 시작 날짜·장소·기본 감정으로 만든 태그를 붙이고(`scenarioOpening`) 마지막 사용자 턴 끝에 형식 리마인더를 덧붙인다(`withFormatReminder`). 저장되는 메시지에는 넣지 않는다.
- 재생성은 이전 답변을 `messages.variants`에 보존해 좌우로 넘겨 볼 수 있다. 재생성 비용은 같은 메시지의 `cost`·`paidCost`에 누적되고, 그 답변에 붙은 장면 이미지는 대화에서 빠진다(앨범에는 남는다). 방향 지정 재생성은 `direction`, 빈 입력 이어쓰기는 `continueStory`로 보낸다.
- 비공개 에셋은 답변의 감정 라벨로 처음 등장할 때 그 방의 `unlockedImages`에 추가돼 앨범에서 볼 수 있다.
- 음성 듣기 `POST /api/chat/tts`(대사만 읽고 내용 해시로 캐시), 장면 이미지 `POST /api/chat/image`(일러스트 스타일, 자동 생성은 최신 답변만 할인).
- 분기는 메시지의 원래 시각을 유지해 복사하고, 분기 시점 이전 구간의 세부기억 조각도 함께 복사한다.
- 문맥은 기억 범위(메시지 수)와 총 글자 수(약 6만 자) 상한을 함께 적용한다. 무료 모델 일일 한도는 지울 수 없는 카운터(`rate_limits`)로 센다.
- **메모리북**: 새 메시지가 20개 쌓일 때마다 기존 메모리북 + 새 대화를 다시 요약한다(사용자가 고치거나 자동 요약을 끌 수 있다).
- **세부기억**: 12개 메시지 구간마다 요약 조각(`room_memories`)과 임베딩을 만들고, 기억 범위 밖 조각 중 최근 대화와 관련도가 높은 것을 불러온다. 메모리+ 이용권이 있어야 켜진다.

## 캐릭터 제작·심사

- 삭제는 소프트 삭제(`status = "deleted"`)라 기존 대화방은 읽기 전용으로 남는다.
- 등록된(`status = "published"`) 성인 캐릭터는 제작자가 전체 이용가로 되돌릴 수 없다. 운영자가 성인으로 지정한 캐릭터도 같고, 운영자만 바꿀 수 있다(`isAdultLocked`). 저장할 때 초안 값이나 제작자의 성인 인증 상태와 관계없이 성인으로 유지하고, 편집 화면은 토글을 잠근다.
- 공개·링크 공개로 등록하면 `reviewStatus = "pending"`이 되고, `after()`에서 보조 모델이 1차 심사한다(제작자별 하루 한도, 입력은 구분자로 감싸 지시를 무시). 통과하면 승인·팔로워 알림, 의심되면 사유를 `reviewNote`(제작자에게 보이는 사유)에 남기고 관리자 큐로 간다. 관리자 내부 조치 기록은 `admin_actions`에 남는다.
- 임시 저장 내역(`character_drafts`)은 사용자당 50개·1년 보관한다. 공개 중인 캐릭터를 고치면 수정 초안(`data._revision`)으로 저장되고 "수정 및 등록"을 눌러야 반영된다.
- 로어북은 위에 있는 항목이 우선 적용된다. 캐릭터 이미지는 내 업로드·내 AI 이미지만 쓸 수 있고, 성인 AI 이미지는 성인 캐릭터·게시글에만 넣을 수 있다(`lib/media-ownership.ts`).

## 관리자

조회는 `lib/queries/admin.ts`, 액션은 `lib/actions/admin-*.ts`(공용 로직 `admin-core.ts`는 server-only라 클라이언트에서 직접 부를 수 없다). 모든 페이지는 `requireAdmin()`, 모든 액션은 `currentAdmin()`으로 다시 확인한다.

## 보안 기본값

- 비용이 드는 보조 기능(자동 생성·추천답변·요약·기억 수정·자동 심사·업로드)은 `allowFeature(userId, feature)`로 사용자별 요청 수를 제한한다.
- 지우면 되돌아가면 안 되는 하루 한도(무료 모델 응답, AI 이미지 장수, 업로드 총량 50MB)는 생성 기록이 아니라 `rate_limits` 카운터에 `rateLimit(key, limit, window, amount)`로 더해 센다. 확인과 증가가 한 문장이라 동시 요청도 한도를 넘지 못하고, 거절·실패한 몫은 `releaseRateLimit`으로 돌려준다.
- Better Auth 요청 제한은 DB(`auth_rate_limit`)에 저장하고, 검증을 우회하는 `/api/auth/update-user`는 막는다(프로필은 설정 화면의 서버 액션으로만 바꾼다).
- 로그인 후 이동 경로는 `safeNext`(같은 origin, 제어 문자 거부)로만 허용한다.
- `next.config.ts`에서 `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `nosniff` 등 보안 헤더를 붙인다.

## 정기 작업 (`/api/cron/daily`)

보너스 드립 만료 → 전날 크리에이터 수익 정산 → 크리에이터 등급 갱신(오르기만 함) → 요청 제한 카운터·재가입 제한이 끝난 탈퇴 이력·오래된 알림 정리. 관리자 설정 화면에서 수동 실행도 할 수 있다.
