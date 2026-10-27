# Drip Chat 아키텍처

AI 캐릭터 롤플레이 채팅 서비스. 배포·운영 절차는 [DEPLOYMENT.md](./DEPLOYMENT.md).

## 스택

| 영역 | 선택 | 비고 |
| --- | --- | --- |
| 프레임워크 | Next.js 16 App Router (`cacheComponents`, Turbopack) | 문서: `node_modules/next/dist/docs/` |
| UI | Tailwind CSS v4 + shadcn/ui(Radix) + lucide-react | 다크 테마 고정, 브랜드 그라디언트 `bg-brand`/`text-brand` |
| DB | Drizzle ORM, Postgres 방언 | 로컬: PGlite(`.data/pglite`), 운영: `DATABASE_URL`(Supabase Transaction pooler, postgres.js). 풀러가 겹쳐 보낸 쿼리 응답을 잃으므로 트랜잭션 밖 쿼리는 연결을 하나씩 예약해 보낸다(`src/db/index.ts` `withoutPipelining`) |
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
scripts/               migrate / seed / sync-models / generate-art / apply-art (tsx)
  art/manifest.ts      시드 이미지 프롬프트·경로 (이미지는 public/seed/)
drizzle/               SQL 마이그레이션 (drizzle-kit generate)
```

## 규약

- **Cache Components**: 요청 데이터(`cookies()`, `headers()`, DB 조회)를 읽는 async 컴포넌트는 반드시 `<Suspense>` 안에서 렌더한다. 페이지는 동기 컴포넌트로 두고 `params`/`searchParams` Promise를 Suspense 안의 async 컴포넌트로 넘긴다. DB 조회에 `"use cache"`는 쓰지 않는다(빌드 시 DB 접근 방지).
- **요청 시점 실행**: PGlite·postgres 조회와 `Date.now()`는 프리렌더 중 실행되면 안 된다. `lib/queries/*`, `lib/ai/models.ts`의 조회 함수와 `getCurrentUser()`는 시작부에서 `await connection()`을 호출한다. 컴포넌트에서 `db`를 직접 읽을 때는 그 전에 `getCurrentUser()`/`requireUser()`를 먼저 await 하거나 `await connection()`을 호출한다.
- **URL 훅**: 레이아웃 등 Suspense 밖에서 `usePathname()`/`useSearchParams()`를 쓰지 않는다. 필요하면 `SidebarNav`처럼 Suspense로 감싸고 활성 표시 없는 fallback을 둔다.
- **세션**: `getCurrentUser()`(요청당 1회 캐시) / `requireUser(path)` / `requireAdmin()`. 포인트 등 최신값은 DB에서 읽는다. 이용 정지는 `isSuspended(user)`로 확인한다.
- **서버 액션**: `src/lib/actions/*.ts` 또는 라우트 옆 `actions.ts`, 첫 줄 `"use server"`. 입력은 zod로 검증, 반환은 `ActionResult`(`ok()`/`fail()`). 권한은 액션 안에서 다시 확인한다. 화면 갱신은 `refresh()`(`next/cache`). 응답과 무관한 후속 처리(알림·배지·기억 갱신)는 `after()`(`next/server`).
- **클라이언트 토스트**: `import { toast } from "sonner"`.
- **이미지**: 업로드는 `POST /api/upload` (FormData `file`) → `{ url }`. 캐릭터 이미지는 `characters.images` JSON 배열이며 0번이 대표 이미지, `hidden`이면 비공개 에셋(대화 중 등장하면 그 방에서 해금). 시드 캐릭터는 0번에 글자가 들어간 표지(라벨 `표지`)를 두고, 감정 이미지는 글자 없는 그림으로 둔다. `표지` 라벨은 AI 감정 후보(`emotionLabels`)와 감정 이미지(`findEmotionImage`)에서 빠진다. 시드 이미지는 Storage가 아니라 `public/seed/` 정적 파일이다. 캐릭터 편집기 초안은 업로드 주소(`/files/`·`https://`)와 시드 경로(`/seed/…`)만 받는다. 시드 경로는 영문·숫자·`_`·`-` 경로 조각과 이미지 확장자만 허용해 `..`·쿼리·인코딩을 막고(`isSeedImagePath`, `lib/seed-images.ts`), 참조 그림 읽기도 같은 규칙을 쓴다.
- **ID**: 앱 테이블은 uuid, Better Auth 테이블(user 등)은 text.
- **노출 조건**: 목록은 `listableWhere(viewer)`(공개·승인·정상·성인 필터·차단 제외), 단건 접근은 `characterAccess(c, viewer)`로 상태(삭제·위반·비공개·심사 중·성인 게이트)를 구분해 안내 화면을 보여 준다. 캐릭터 삭제는 소프트 삭제(`status = "deleted"`).
- **관계 장르(BL·HL)**: 2026-10 BL·HL 여성향 전문으로 바꾸며 타깃 성별(`target_gender`·`user.preferred_gender`, 배포 전 코드 호환을 위해 컬럼만 남김) 대신 `characters.pairing`(hl·bl·both·none, 초안은 '')으로 분류한다(`lib/pairing.ts`, 마이그레이션 0007이 기존 행을 해시태그 BL·HL → 여성향은 HL → 나머지 커플링 없음 순으로 채운다). 홈·랭킹·랜덤·추천의 필터는 전체·BL·HL이고 BL·HL 모두(`both`)는 양쪽에 보인다(`pairingWhere`). 고른 값은 쿠키 `drip_pairing`이 계정 설정 `user.preferred_pairing`보다 앞서고, 설정에서 바꾸면 쿠키도 함께 바꾼다. 탐색 탭 BL·HL(`/bl`·`/hl`)은 그 관계 장르로 고정한 랭킹이다. 등록하려면 관계 장르를 골라야 한다. 대화를 시작할 때 BL은 남성, HL은 여성 페르소나를 고른다(`pickPersonaForPairing`: 기본 페르소나·프로필이 맞으면 그대로, 아니면 맞는 성별 페르소나 중 기본·최근 수정 순). 맞는 페르소나가 없으면 상세 화면이 페르소나 만들기를 안내한다.
- **탐색(홈 섹션·탐색 탭)**: 홈 섹션은 운영자가 `home_sections`(kind·param·순서)로 구성하고 조회 규칙은 `lib/queries/home.ts`의 kind별 switch에 있다(빈 섹션은 숨김). 모든 목록이 `listableWhere`(숨김·심사·성인 게이트·차단)와 관계 장르 필터를 그대로 쓴다. 2026-10 투킷 벤치마크로 더한 것(`lib/discover.ts`):
  - 급상승 신작(`rising`): 공개 96시간 안의 작품을 최근 24시간 사용자 메시지 수로 줄 세워 상위 30개 중 대화가 있는 것만 섞어 10개. 대화가 있는 신작이 없으면 섹션을 숨긴다(대화 없는 새 작품은 '방금 올라온 캐릭터'가 맡는다).
  - 오늘의 남주 TOP 10(`male_today`): 한국 시간 오늘 0시부터의 사용자 메시지 수, 같으면 누적 대화 수 순으로 남성 캐릭터 10개에 순위를 붙인다. 남성 판정(`maleLeadWhere`, `lib/queries/male-lead.ts`)은 성별 칸(`details.gender`)에 '여'·female이면 제외, '남'·male이면 포함, 칸이 비면 관계 장르 BL·HL·BL·HL 모두를 남성으로 본다. 자정 직후처럼 오늘 대화가 없어도 누적 순으로 채워져 남성 캐릭터가 있으면 비지 않는다.
  - 탐색 탭: 홈·BL·HL·랭킹(모든 작품, 기간별)·신작 랭킹(공개 30일 안, 기간별)·오늘 신작(`/today`, 공개 24시간 안의 작품을 같은 24시간 대화량순, 없으면 신작 랭킹으로 안내)·드립 온리·공식·카테고리·태그·짜릿한 뒤 맨 끝에 고정 태그 탭. 고정 태그는 사이트 설정 `pinnedTag`(관리자 '태그' 화면, 이미 있는 태그만)이고 `/tags/<태그>`로 열리며 그 경로에서는 '태그' 탭 대신 고정 탭이 활성이다. 탭 줄(`DiscoverTabs`)은 설정을 요청 때 읽어 Suspense 안에서 붙이므로, 앞쪽 탭이 밀리지 않게 맨 끝에 둔다.
- **성인 콘텐츠**: `characters.isAdult` 캐릭터는 `canSeeAdult(user)`(성인 인증 + 사용자가 켬)일 때만 노출. 성인 인증은 본인인증 연동 전까지 사용자가 신청하고 관리자가 승인한다.
- **성인 콘텐츠 수위**: 관리자 설정 `adultContentLevel`(`lib/adult-content.ts`)이 성인 대화(성인 인증 + 성인 캐릭터)와 성인 이미지의 묘사 수위를 정한다. `explicit`(노골적, 기본값)은 성행위까지 그대로 묘사하고 성인 장면 이미지·본문 장면 이미지·성인 전용 이미지 모델·세이프 모드 해제를 쓴다. `standard`(일반, 결제대행사 계약 기준)는 성행위를 암시와 장면 전환으로 넘기고, 모든 이미지를 세이프 모드로 만들며 위 이미지 기능을 끈다. 서버가 요청마다 읽어(`adultContentLevelFor`·`getAdultContentLevel`) 대화·추천답변·미리보기 프롬프트, `resolveSceneImage`, `listImageModels`, `generateImages`에 적용한다. 이미 만든 대화·이미지와 작가가 쓴 글은 바꾸지 않는다.
- **카피**: 한국어, 존댓말 UI 문구. 다른 서비스의 문구·이미지·브랜드를 가져다 쓰지 않는다.

## 재화

- **드립**(1드립 ≈ 1원): `point_lots` 묶음으로 관리한다. `paid`(충전, 만료 없음)와 `bonus`(가입·출석·룰렛·쿠폰·추천·교환, 유효기간 있음). 사용할 때는 보너스 → 만료 임박 → 오래된 순으로 차감하고, `user.points`는 합계 캐시다. 비상업 캐릭터의 대화·음성은 보너스만(`bonusOnly`), 후원과 AI 이미지(AI 이미지 화면·캐릭터 제작·대화 장면 이미지)는 유료만(`paidOnly`) 쓴다. 그래서 비상업 캐릭터는 장면 이미지를 만들 수 없다(`resolveSceneImage`가 모델 없음으로 돌려주고 `POST /api/chat/image`는 `NON_COMMERCIAL`로 거절). 이미지 생성 실패분은 유료 드립으로 돌려준다(모두 실패하면 차감한 묶음 그대로). 만료는 일일 cron이 정리한다.
- **리워드 운영 값**: 가입(`SIGNUP_BONUS` 1,000)·출석 기본(`CHECKIN_REWARD` 하루 100, 7일 뒤 소멸)은 코드 상수다. 룰렛과 연속 출석 보너스는 운영 설정(`rouletteEnabled`·`rouletteSlots` "금액:확률", `checkinStreakEnabled`·`checkinStreakBonuses` "연속 일수:보너스")으로 켜고 금액을 정하며 기본은 꺼짐이다(`rewardSettings`, 형식·계산은 `lib/rewards-config.ts`). 꺼져 있으면 서버가 지급하지 않고 상점 리워드 탭에서 룰렛을 숨긴다.
- **무상 보상과 이메일 인증**: 메일 발송이 설정된 환경(`mailEnabled()`)에서는 이메일을 인증한 계정만 출석·룰렛·쿠폰·친구 초대 보상을 받는다(`rewardUser`, 추천한 사람도 인증 계정이어야 보상). 가입 축하 드립은 처음부터 인증된 계정(Google 가입)이면 가입 직후, 아니면 이메일 인증 때(`afterEmailVerification`) 계정당 한 번 준다. 메일 발송이 없으면 인증할 방법이 없으므로 이 조건은 꺼진다.
- **이미지 가격**: 이미지 모델 가격(`image_models.cost`)과 참조 편집 장면 이미지 정가(`chatImageEditCost`)는 장당 매출총이익률 약 50%(유료 드립 1개 총매출 0.909원, 1달러 1,400원) 기준이다(2026-10 인상: 제작 35~310드립, 참조 편집 230드립, 성인 장면 `qwen-image-3` 130드립). 자동 생성 할인은 17%(`AUTO_IMAGE_DISCOUNT` 0.174, `autoImageCost`로 230 → 190드립)이고, 화면 표시와 차감이 같은 함수를 쓴다. 시드는 이미 있는 모델을 덮어쓰지 않으므로 운영 가격은 DB에서 따로 바꾼다.
- **이용권**(`user_passes`): 무제한 이용권(스탠다드 모델 기본 차감 면제), 출석 플러스(출석 보너스 추가), 메모리+(세부기억). 같은 종류를 다시 사면 만료 시각부터 이어 붙인다.
- **주문**(`orders`): 금액은 서버 상품 정의로만 정한다. 토스페이먼츠는 successUrl의 금액을 주문과 대조한 뒤 승인 API를 호출한다. 지급(`fulfillOrder`)은 pending → paid 전환에 성공한 요청만 수행해 중복 지급을 막는다.
- **스타**(크리에이터 수익, 1스타 ≈ 1원): 다른 사용자가 내 캐릭터 대화에 쓴 **유료 드립**(`messages.paidCost`) × 등급별 적립률(+드립 온리 가산)을 매일 전날분으로 정산한다(`creator_earnings` 기본키로 중복 방지). 후원은 70%가 스타로 적립된다. 스타는 드립으로 교환하거나 정산 신청할 수 있다.
- **크리에이터 등급**: 공개 캐릭터 수·유료 대화 수·팔로워 수로 정한다. 유료 대화 수는 정산과 같은 거래 원장에서 다른 사용자가 전체 공개(`visibility = "public"`) 중인 내 캐릭터에 유료 드립을 쓴 `chat` 거래 수에서 유료 몫을 돌려받은 `refund` 거래 수를 뺀 값이다(`countPaidChats`). 링크 공개·비공개 캐릭터, 본인 대화, 보너스 드립만 쓴 대화, 무료 모델·무제한 이용권 대화는 세지 않는다. `characters.chatCount`는 화면 표시용 단순 대화 수라 등급에 쓰지 않는다.

## 채팅 엔진

- 방(`chat_rooms`) 단위로 메시지(`messages`)를 저장한다. 메시지 ID는 `useChat`과 공유한다.
- `POST /api/chat` 순서: 권한·정지·요청 제한 확인 → 생성 작업 맡기(`claimGeneration`, 같은 방에 생성 중인 답변이 있으면 `409 GENERATING`) → 사용자 메시지 저장 → 답변 길이 확인(추가 차감이 있는 단계면 잔액이 '최대'만큼 있는지 보고 모자라면 낮춘다, `affordableOutputLevel`) → 문맥 구성(`buildChatContext`) → 차감액 계산(`messageCost`: 모델 + 유저노트 확장 + 세부기억 확장 + 실제 적용된 로어북 초과분, 무제한 이용권은 스탠다드 모델 기본 차감 면제. 답변 길이는 답변 뒤에 받는다) → 차감(실패하면 사용자 메시지·생성 기록 되돌림) → 스트리밍(`runGeneration`) → 완료 시 저장과 같은 트랜잭션에서 답변 뒤 정산(`settleReplyCharge`), 실패 시 같은 종류로 환불 → `after()`에서 원가 기록, 메모리북·세부기억 갱신, 배지, 자동 충전.
- 생성 작업(`chat_generations`, `lib/chat/generation.ts`·`run-generation.ts`): 답변 생성은 클라이언트 연결과 따로 끝까지 돌고, 생성 중인 본문을 0.7초마다 DB에 저장한다. 화면은 생성마다 ID(`g-…`)를 만들어 요청에 싣는다.
  - 이어보기: 채팅방 페이지가 생성 중인 작업을 함께 내려주면 화면이 `useChat`의 `resumeStream()`으로 `GET /api/chat/[roomId]/stream?gen=…`에 붙는다(전송 `prepareReconnectToStreamRequest`). 서버는 저장된 본문을 한 번에 보내고 끝날 때까지 0.5초마다 다시 읽어 늘어난 만큼 이어 보낸다(재생 방식이라 화면은 첫 `start`에서 답변을 비우고 다시 채운다). 이미 끝난 생성도 `gen`을 주면 최종본을 보낸다. 새로고침·다른 기기 접속, 앱 안 이동 뒤 돌아오기(`useChat`이 화면이 떨어질 때 수신을 멈춘다), 네트워크 끊김(화면이 보일 때 다시 시도) 모두 같은 길로 이어 받는다. 이어 보는 화면은 저장 주기만큼 끊겨 보인다.
  - 저장소: Redis(`resumable-stream`) 없이 Postgres만 쓴다. 생성 하나에 초당 1~2번 갱신·조회가 생기고, 이어 보는 화면마다 초당 2번 조회한다. 토큰 단위 이어보기가 필요해지면 GET 엔드포인트만 `resumable-stream`으로 바꾸면 되고 화면 쪽 계약은 같다.
  - 중복 방지: 방마다 생성 중인 작업은 하나(부분 유니크 인덱스)라 다른 탭·기기에서 동시에 보낸 요청은 차감 전에 거절되고, 화면은 그 답변을 이어 보여 준다. 이어보기는 읽기만 하므로 차감하지 않는다. 답변 뒤 장면 이미지(자동·이미지 토글·본문 이미지 자리)는 생성 ID로 한 화면만 맡아(`claimReplyImage`) 여러 화면이 같은 답변을 보고 있어도 한 번만 만든다.
  - 중단: 중단 버튼은 `POST /api/chat/[roomId]/stop`으로 `stop_requested`를 남기고, 생성 중인 서버가 다음 저장 때 확인해 모델 호출을 멈춘다(새로고침·탭 닫기는 중단이 아니다). 본문이 나온 뒤 멈추면 받은 부분까지 답변으로 저장하고 차감은 유지(답변 길이는 받은 글자까지 센다), 본문이 나오기 전이면 저장하지 않고 전액 환불, 요청이 서버에 닿기 전이면 시작하지 않는다(`cancelled`, 차감 없음). 응답은 서버에 남은 결과(본문·환불·잔액)라 화면이 그대로 맞춘다. 멈춘 답변은 이미지 토글·본문 이미지를 그리지 않는다.
  - 끝내기는 '생성 중' 상태에서 한 번만 성공하고 답변 저장과 한 트랜잭션이라 같은 생성을 두 번 저장·환불하지 않는다. 생성 하나는 280초에 스스로 멈춰(라우트 300초, 느린 모델의 긴 답변도 받도록 플랫폼 상한까지 둔다) 받은 부분을 저장하고, 서버가 죽어 330초가 지나도 생성 중인 기록은 다음 요청·조회·cron이 실패로 정리한다(이 경우 환불은 되지 않는다). 끝난 기록은 하루 뒤 cron이 지운다.
- 다른 탭·기기 동기화(`chat_room_events`, `lib/chat/room-events.ts`): 이미 열려 있는 다른 화면이 새로고침 없이 같은 대화를 보게 한다. Redis·Supabase Realtime 없이 Postgres만 쓴다.
  - 쓰기: 생성 시작(차감 뒤, 사용자 메시지 포함)·생성 끝(답변 저장과 같은 트랜잭션, 사용자 메시지도 함께 가리켜 시작 이벤트를 남기지 못했어도 다른 화면이 질문을 받는다)·메시지 수정·삭제(하나 지우기·되감기)·후보 전환·장면 이미지 붙이기/떼기·채팅 초기화가 그 변경과 같은 트랜잭션에서 `chat_rooms.event_seq`를 올리고 그 번호로 이벤트를 남긴다(`recordRoomEvent`). 방 행을 잠가 번호를 매기므로 같은 방의 이벤트는 번호 순서대로 커밋되고, 받는 쪽이 앞 번호를 건너뛰는 일이 없다. 이벤트는 메시지 ID만 가리키고 내용은 담지 않는다.
  - 읽기: 화면은 보이는 동안만 `GET /api/chat/[roomId]/events`(SSE, `EventSource`)를 연다(숨겨지고 30초 지나면 닫고, 다시 보이면 마지막 번호부터 다시 연다). 서버는 1초마다 방 행 하나(`event_seq`)만 읽다가 늘면 새 이벤트와 가리키는 메시지의 지금 상태를 보낸다. 연결은 연결 시 한 번만 인증하고 4분 30초 뒤 닫으며, 브라우저가 `Last-Event-ID`로 다시 붙는다. 번호가 이어지지 않으면(하루 지난 이벤트는 cron이 지운다)·초기화·많이 되감기(200개 초과)면 최근 메시지 전체와 생성 중인 답변을 보낸다. 성인 게이트로 내용을 가린 방은 연결하지 않는다.
  - 화면(`components/chat/room-sync.ts`): 메시지를 이벤트 내용이 아니라 함께 받은 지금 상태로 맞추므로 이 화면이 한 변경은 아무것도 바꾸지 않는다. 이 화면이 보냈거나 이미 이어 받는 생성은 다시 이어 받지 않고, 다른 화면이 시작해 아직 끝나지 않은 생성만 `resumeStream()`으로 이어 받는다(시작과 끝을 함께 받으면 저장된 답변만 붙인다). 받거나 보내는 중에 온 이벤트는 모아 두었다가 끝난 뒤 반영한다.
- 시스템 프롬프트(`lib/ai/prompt.ts`의 `buildSystemPrompt`): 플랫폼 규칙(유저 사칭 모드, 동성 관계 기본 지시 반영) → 캐릭터 정보/설정 → 시작 상황 → 페르소나 → 유저노트(라이브러리에서 고른 노트 또는 방 메모) → 출력 형식(소설 모드·출력 언어) → 메모리북. 턴마다 바뀌는 로어북(최근 5개 메시지 키워드, 방별 적용 개수)·떠올린 기억(세부기억)·단축어·이어쓰기·재생성 방향·이미지 지시는 `buildTurnContext`로 따로 만들어 마지막 사용자 턴 끝에 `<context>…</context>`로 붙인다(`withFormatReminder`, 저장하지 않는다).
  - 동성 관계: 플랫폼 규칙에 동성 사이의 연애·관계도 이성 사이와 똑같이 그리고, 설정이 따로 정하지 않았으면 동성이라는 이유로 놀라거나 거부하는 반응을 넣지 않는다는 지시를 둔다.
  - 페르소나 성별: `resolvePersona`가 페르소나(없으면 기본 프로필) 성별을 함께 돌려주고, 성별(male·female)을 정했으면 플랫폼 규칙에 그 성별로만 부르고 묘사하라는 지시를 넣는다(남성이면 이름이나 남성 호칭으로 부르고 '그녀'·아가씨·언니·누나와 여성의 몸 묘사 금지, 외모가 여성스러워도 성별은 그대로). 대화가 길어져도 지켜지도록 턴 문맥 맨 앞에도 `# 고정 설정`으로 같은 내용을 짧게 붙인다. 성별을 정하지 않으면 둘 다 넣지 않는다. 실측(2026-10-26, `scripts/reply-probe.ts`, Claude Haiku·경호원 캐릭터·남성 페르소나 대화 20개): 금지어만 상대 정보 절에 두면 9개 대화가 '아가씨'로 불렀고, 부를 말을 함께 적으면 2개, 플랫폼 규칙으로 옮기면 0개였다. OpenAI GPT 모델(`openai-gpt-*`, gpt-oss 제외)은 같은 내용을 마지막 사용자 턴 바로 뒤 developer 메시지로 따로 보낸다(`contextPlacement`, `developerTurnContext`).
  - 설정·시작 상황·로어북·페르소나·유저노트의 `{{user}}`·`{{char}}`는 이름으로 바꾸고, 바로 뒤에 붙은 조사(이/가·은/는·을/를·와/과·으로/로·아/야·이다 꼴 등, `(이)가`·`을(를)` 같은 겸용 표기 포함)는 이름 받침에 맞춘다(`fillPlaceholders`). 영문·숫자 이름은 읽는 소리로 어림하고, 읽는 소리를 모르면 겸용 표기를 쓴다. 플랫폼 문구·보조 작업 지시·화면 문구에 이름을 넣을 때도 같은 규칙의 `withJosa`(`lib/josa.ts`)를 쓴다. 모델은 프롬프트의 틀린 조사("민준가")를 답변에서 따라 쓴다(2026-10-21 실측).
- **프롬프트 캐시**: Venice는 Claude 요청의 시스템 프롬프트와 끝에서 두 번째 사용자 메시지까지를 자동 캐시한다(앞부분이 글자 그대로 같을 때만 읽기, 읽기 5%·쓰기 125%). 그래서 시스템 프롬프트에는 대화 중 바뀌지 않는 설정만 두고, 대화 기록은 블록 단위로 자른다(`lib/chat/context-window.ts`). 실측(2026-10, claude-haiku-5-5, `scripts/cache-probe.ts`): 같은 블록의 일반 턴은 입력의 91~92%가 캐시 읽기였고, 예전처럼 메시지 하나씩 밀면 시스템 프롬프트(23%)만 읽혔다.
  - OpenAI GPT-5.6 이후 모델은 가장 최근 사용자 메시지 끝까지를 자동 저장하고(쓰기 125%·읽기 10%), 다음 요청에서 앞선 사용자 메시지 끝의 저장본을 찾는다. 그래서 턴 문맥을 사용자 메시지에 붙이면 다음 턴에 그 메시지가 문맥 없이 들어가 시스템 프롬프트만 읽힌다(GPT-6 Sol 실측 32~34%).
  - 문맥을 별도 system 메시지로 보내면 Venice가 맨 앞 지시문으로 합쳐 시스템 프롬프트까지 못 읽는다(실측 0%). developer 역할은 제자리에 두므로, 공급자 설정(`transformRequestBody`)이 보내기 직전에 developer로 바꾼다.
  - 실측(2026-10-21, openai-gpt-6-sol): 같은 블록 일반 턴 92%가 캐시 읽기, 쓰기 5~6%. 턴 1회 청구액은 약 $0.019에서 $0.004로 줄었다.
- **답변 길이·출력 상한**: 답변 길이 4단계(`OUTPUT_LEVELS`)는 본문 목표 글자 수(공백 포함, 상태 태그 제외)로 정한다: 짧게 800·보통 1,500·길게 3,000·아주 길게 5,000자, 기본은 '보통'(`DEFAULT_OUTPUT_LEVEL`). 출력 형식 절에 목표 ±10% 범위(50자 단위)와 '대사만 짧게 주고받지 말고 묘사·속마음을 풀어 써서 채운다'를 지시하고(`lengthRule`), 매 턴 형식 리마인더에도 범위를 붙인다(`withFormatReminder`의 `outputLevel`). 추천 답장 같은 보조 작업은 단계를 넘기지 않아 분량 지시가 없다. 문단 수로 지시하던 때는 '아주 길게'(8문단 이상)도 Gemini 3.8 Flash 844자였다.
  - 출력 상한(`lib/ai/reply-budget.ts`의 `replyMaxTokens`, 채팅과 제작 화면 채팅 테스트가 같이 쓴다) = 목표 글자 수 × 2.5(여유) × 모델 계열의 글자당 토큰(Claude 1.1·Gemini 0.6·GPT 0.64·GLM 0.83·DeepSeek 0.73·Kimi 0.86·Qwen 0.6, 그 밖 1.1) + 상태 태그 100 + 숨은 추론 여유분(Opus 1,000, Gemini 3.1 Pro 8,000). Venice는 숨은 추론도 출력 상한에 넣어 센다. 생각 수준을 켜면 2,000토큰을 더하고, 모델 최대 출력(`ai_models.max_output_tokens`)을 넘지 않는다. 상한은 잘림을 막는 값이라 청구는 쓴 만큼이다.
  - 생각 설정: Claude Opus 5.5는 생각을 끌 수 없는 적응형 생각 모델이라 '생각 끄기'(disable_thinking)를 보내면 숨은 출력이 답변마다 평균 1,394토큰(최대 2,777, reasoning_tokens는 0)이었다. 생각 수준 low는 71토큰이고 본문 길이는 같아서 low를 보낸다(`THINKING_ALWAYS_ON`). Gemini 3.1 Pro는 low가 가장 낮고 minimal·reasoning 끄기로도 추론이 줄지 않아(보고된 추론 단계별 평균 1,783~3,323·최대 6,517토큰) 상한 여유분으로 잘림을 막는다. 답변 1회 원가가 80드립 매출보다 커서 운영에서는 끈다(`scripts/ops/2026-10-27-reply-length-prices.sql`).
  - 답변 길이 추가 차감(2026-10-27 결정, `lib/chat/pricing.ts`의 `lengthCharge`, `lib/chat/reply-charge.ts`의 `settleReplyCharge`): 보내기 전에는 기본 몫만 받고, 답변을 저장하는 트랜잭션에서 실제 본문 글자 수(`bodyChars`: 화면과 같은 규칙(`plainText`)으로 읽어 화면에 그려지는 글자만, 공백 포함. 상태 태그·생각·장면 이미지 자리와 줄 어디에 있든 이미지(img:코드·![](주소))·마크다운 기호·링크 주소는 세지 않는다)로 정산한다. 기본 차감에 1,500자가 들어 있어 '짧게'·'보통'은 길게 나와도 기본만 받는다. '길게'·'아주 길게'는 1,500자를 넘은 본문을 다 채운 100자마다 모델 가격의 5%(반올림, 최소 1드립)를 받고, 목표의 1.2배(3,600·6,000자, `billedChars`)까지만 세서 보내기 전에 보여 주는 '최대'(`maxLengthCharge`)를 넘지 않는다. 무료 모델에는 붙지 않고, 무제한 이용권으로 기본이 면제돼도 정가 기준으로 붙는다. 숨은 추론 토큰은 세지 않는다(기본 가격에 들어 있다).
    - 거래 원장에는 `length` 거래로 따로 남긴다(설명에 본문 글자 수). 작가 정산(`settleCreatorEarnings`)에는 넣고, 대화 수와 등급의 유료 대화 수에는 세지 않는다. 메시지 `cost`·`paidCost`와 원가 기록(`ai_usage.charged_drips`)에는 더한다.
    - 잔액: 보내기 전에 잔액이 기본 + '최대'만큼 없으면 받을 수 있는 가장 긴 단계로 낮춰 만들고 화면에 알린다. 로어북 초과분은 문맥을 만든 뒤에야 알아 이 확인에서 빠지므로, 그만큼 모자라거나 그사이 잔액이 줄었으면 답변 뒤에 남은 만큼만 받는다(`spendPoints`의 `upTo`).
    - 잘림: 출력 상한(`finishReason` length)이나 제한 시간(280초)에 끊긴 답변은 추가 차감을 받지 않고, 본문이 1,000자 미만이면 기본 몫도 같은 묶음으로 돌려준다(답변은 남기고 메시지 `cost`는 0). 사용자가 멈춘 답변은 잘림으로 보지 않고 받은 글자까지 센다. 재생성·이어쓰기도 같은 규칙이다.
    - 화면: 입력창 예상 차감은 추가 차감이 있는 단계면 '최대'로 보여 준다(`CostChip`). 답변이 끝나면 그 답변 아래에 본문 글자 수와 실제 차감(기본·답변 길이·환불)을 보여 준다(스트림 `data-end`의 `receipt`). 이 화면이 받은 마지막 답변에만 붙고, 이어보기·중단으로 받은 답변이나 새로고침 뒤에는 거래 내역에서 본다. 차감 안내(`cost-guide.tsx`)는 모델별 넘친 100자당 추가 차감을 함께 보여 준다.
    - 근거: 투킷(1,500토큰)·크랙(1,000토큰)처럼 기본 차감에 일정 출력을 넣고 넘친 만큼만 실사용 기준으로 받는다. 단위는 업계(토큰)와 달리 글자 수다. 이용자가 직접 셀 수 있고 숨은 추론이 섞이지 않는다(케이브덕은 추론 토큰을 섞은 배수 과금을 '차감 내역을 확인하기 어렵다'며 2026-09에 3일 만에 철회했다). 아래 실측 평균 길이로 계산한 긴 대화 이익률은 모든 유료 모델이 '길게'·'아주 길게'에서 40% 이상이다(가장 낮은 GLM 5.2 40~41%, Gemini 3.8 Flash 63·68%). 임시로 두었던 모델 가격 25%·50% 고정 추가는 GPT-6 Sol 21%·Opus 28%까지 떨어졌다.
    - 남은 빈틈: '보통'에서 유저노트로 길게 쓰라고 하면 출력 상한(목표의 2.5배)까지 기본만 받는다. 매 턴 리마인더가 목표 범위를 다시 붙여 크게 늘지는 않을 것으로 본다.
  - 실측(2026-10-26~27, `scripts/reply-probe.ts`, 경호원·북부 대공 캐릭터 3턴, 앱과 같은 상한·생각 설정): 13개 모델 × 4단계 × 6회 312회와 '보통' 1,500자 재확인 36회 모두 잘림이 없었다. 평균 본문 글자 수(짧게/보통/길게/아주 길게)는 Gemini 3.8 Flash 823/1,915/3,360/5,554, Claude Opus 5.5 977/1,505/2,349/3,917, Kimi K2.6 865/1,467/3,018/3,517, DeepSeek V4 Flash(무료) 712/557/859/1,777이다. 무료 DeepSeek은 지시보다 짧게 쓰고, Sonnet·Kimi·GLM 5.2는 '길게' 이상에서 덜 늘어난다. 모델은 앞 답변 길이를 따라가 대화가 이어질수록 길어진다(Flash 12턴, 2,000자 지시: 2,212 → 2,808자). 답변이 길면 다음 턴부터 대화 기록으로 다시 입력돼 긴 대화 원가가 길이에 비례해 오른다. Kimi K2.6은 이날 초당 10~22토큰이라 '보통'에 평균 164초가 걸렸다.
- 응답 첫 줄 `<status date location emotion/>`를 파싱해 상태바와 감정 이미지(`images[].emotion`)를 표시한다. emotion은 출력 언어와 관계없이 등록 라벨 표기 그대로 쓰게 하고, `findEmotionImage`는 정확히 같은 라벨 → 첫 단어 → 받침만 다른 첫 단어(화난·화남) → 감정 안에 든 가장 긴 라벨 → 감정을 품은 라벨 순으로 찾는다(부분 일치는 두 글자 이상). 채팅 이미지가 켜진 방(비상업 캐릭터 제외)에서는 사진을 보여 주는 장면에만 `photo="사진 내용"` 속성을 쓰게 하고, 이 속성이 있는 답변에 '사진 보기' 카드를 띄운다. 누르면 일반 장면 이미지와 같은 확인·정가 차감으로 `POST /api/chat/image`를 호출하고, 이미지 프롬프트는 `photo`를 장면 본문보다 우선한다. 모델이 기록의 형식을 따라 하므로, 모델 입력에서만 시작 장면 앞에 시작 날짜·장소·기본 감정으로 만든 태그를 붙이고(`scenarioOpening`) 마지막 사용자 턴 뒤에 형식 리마인더를 덧붙인다(`withFormatReminder`, GPT는 턴 문맥과 함께 developer 메시지로). 저장되는 메시지에는 넣지 않는다.
- 재생성은 이전 답변을 `messages.variants`에 보존해 좌우로 넘겨 볼 수 있다. 재생성 비용은 같은 메시지의 `cost`·`paidCost`에 누적되고, 그 답변에 붙은 장면 이미지는 대화에서 빠진다(앨범에는 남는다). 방향 지정 재생성은 `direction`, 빈 입력 이어쓰기는 `continueStory`로 보낸다.
- 비공개 에셋은 답변의 감정 라벨이나 본문 이미지 코드로 처음 등장할 때 그 방의 `unlockedImages`에 추가돼 앨범에서 볼 수 있다. 시작 상황 첫 대사에 쓴 이미지 코드는 방을 만들 때 해금한다. 본문 이미지는 방의 멀티 이미지 설정대로 화면에 보여 줄 것만 센다(`shownAssetIds`). 잠긴 에셋은 주소를 클라이언트로 보내지 않으므로 답변이 끝나고 화면을 새로 받아야 보인다.
- 답변 본문은 `lib/chat-markdown.ts`가 블록·인라인 구조로 읽고 `MessageBody`가 React 요소로만 그린다(HTML 문자열을 쓰지 않아 본문의 HTML은 글자 그대로). `**굵게**`, `*지문*`(기울임·흐림), `"대사"`, `` `코드` ``, 코드 블록, `> 인용`, 표, `---` 구분선, `#` 제목을 지원하고 목록·취소선은 글자 그대로, 링크는 글자만 남긴다. 사용자 메시지에는 이미지·링크 문법을 적용하지 않는다.
- 본문 이미지: 에셋에 이미지 코드(`images[].code`, 글자·숫자·_·- 30자, 캐릭터 안에서 대소문자 무시 중복 불가)를 정하면 모델이 본문에 `img:코드`·`img:[코드]`·`![](img:코드)`를 쓴 자리에 그 에셋을 보여 준다. 프롬프트에는 공개 에셋의 코드·감정 라벨만 알려 주고(`publicImageCodes`), 비공개 에셋 코드는 제작자가 캐릭터 설정에 직접 적는다. 코드를 정하지 않은 캐릭터의 프롬프트·화면은 그대로다. `![](주소)`는 이 사이트 경로(`/files/`, `/seed/`)·저장소 공개 주소(`publicImagePrefixes`)·그 캐릭터 에셋 주소만 보여 주고 나머지는 숨긴다(외부 호스트 추적·불법 호스팅 방지). 방 설정 '멀티 이미지'(`chat_rooms.style.multiImage`, 기본 켬)를 끄면 답변마다 첫 이미지만, 켜도 최대 10장까지 보여 주며, 채팅 이미지를 끄면 본문 이미지도 숨긴다. 같은 에셋을 본문에 보여 주는 답변은 말풍선 위 감정 이미지를 생략한다.
- 음성 듣기 `POST /api/chat/tts`(대사만 읽고 내용 해시로 캐시), 장면 이미지 `POST /api/chat/image`(일러스트 스타일, 자동 생성은 최신 답변만 할인).
- 장면 이미지는 캐릭터 등록 그림(표지·비공개 에셋 제외, `기본` → 답변 감정 → 첫 그림)을 참조로 Venice `/image/edit`에 넣어 같은 인물로 그린다(`pickReferenceImage`·`loadReferenceImage`·`renderWithReference`). 운영 설정 `chatImageEditModel`(기본 `grok-imagine-quality-edit`)로 그리고, `chatImageEditFallback`(기본 비움)이 있으면 검열(위반·블러·정책 거부)될 때 그 모델로 다시 그린다. 모든 편집 모델이 검열이면 실패(환불), 검열이 아닌 실패가 섞이면 참조 없이 장면 이미지 모델로 그린다. grok 단독이 기본인 이유: 실측(2026-10)에서 grok은 장당 6~9초·약 $0.07, `gpt-image-2-edit`는 장면 충실도는 낫지만 100초 이상·$0.34였고 일반 방에서 grok이 막은 장면은 gpt도 대개 막는다. 참조 그림은 로컬 업로드·이 사이트의 시드 정적 파일(`/seed/`)·저장소 공개 주소만 읽는다. 차감액은 참조 그림을 실제로 읽어 참조 편집으로 그릴 때 운영 설정 `chatImageEditCost`(기본 230드립, grok 편집 원가 약 $0.0715 ≈ 101원 기준), 아니면 장면 이미지 모델 가격이다(`referenceEditCost`). 장면 이미지 모델 가격은 AI 이미지 화면과 같이 쓰므로 따로 둔다. 대화방 화면(`sceneImageCost`)이 같은 규칙으로 가격을 보여 줘 입력창 예상 금액·확인 창·자동 생성 할인(17%) 표시가 모두 이 값을 따른다. 참조 편집이 검열이 아닌 오류로 텍스트 생성으로 넘어가도 차감은 이미 참조 편집 가격으로 끝난 상태다. 편집·폴백 전체를 240초 안에 끝내도록 요청마다 제한 시간을 줄여 간다(라우트 300초).
- 입력창 '이미지' 토글(자동 생성이 꺼진 방만): 켜고 보내면 `withImage`로 이번 턴 지시(그릴 수 있게 묘사하고 photo 속성 작성)를 더하고, 답변이 끝나면 확인 없이 정가로 장면 이미지를 만든다. 보내면 토글은 꺼지고, 멈춘 답변은 그리지 않는다.
- 성인 대화(성인 인증 + 성인 캐릭터, 미성년으로 보이는 캐릭터 제외)는 운영 설정 `chatAdultImageModel`(기본 `qwen-image-3`)로 참조 편집 없이 노골적 장면까지 그린다(`resolveSceneImage`). 방 설정 '본문 장면 이미지'(`chat_rooms.inline_images`)를 켜야 대화 모델이 답변 중 이미지 자리(`<image scene/>`)를 고르고 화면이 확인 없이 그 자리에 그린다. 이미지 프롬프트 작성에는 캐릭터 성별만 넘어가므로, 대화 모델이 장면 묘사에 인물마다 성별(man·woman)을 적게 한다. 출시 때 기본 꺼짐이라 새 방은 꺼진 채로 시작하고, 마이그레이션 0006 이전(테스트 기간)에 만든 방은 켜진 채로 둔다. 끄면 일반 장면처럼 '사진 보기'·입력창 이미지 토글·버튼으로 만들고(같은 성인 장면 모델·가격), 켜 두면 입력창 이미지 토글은 숨긴다. 태그 프롬프트 모델(`tagPromptModel`, 현재 `wai-Illustrious`)을 고르면 프롬프트를 문장 대신 Danbooru 태그로 쓰고(`VENICE_ADULT_TAG_MODEL`), `imageRequest`가 품질 태그·품질 부정 태그·cfg 6·28스텝을 더한다. 실측(2026-10): wai는 장당 $0.01·5초로 성인 애니 그림체가 가장 강하지만 장면 소품 반영은 qwen보다 약하다. grok 텍스트 생성은 상반신 노출까지는 그리지만 성행위 장면 6장 중 5장을 위반·블러로 막았고(막힌 장은 과금 없음), 참조 편집은 노출 프롬프트를 422로 거부했다.
- 분기는 메시지의 원래 시각을 유지해 복사하고, 분기 시점 이전 구간의 세부기억 조각도 함께 복사한다.
- 문맥은 기억 범위(메시지 수)와 총 글자 수(약 6만 자) 상한을 함께 적용한다. 창 시작점은 방 전체 메시지 수로 정하는 블록(20개, 기억 범위의 절반이 상한) 경계라서, 기억 범위를 넘으면 블록만큼 한 번에 밀어내고 다음 블록이 찰 때까지 앞부분을 그대로 둔다(창 길이는 기억 범위 − 블록 + 1 ~ 기억 범위). 글자 수가 넘쳐도 블록 단위로 더 밀어낸다. 블록 크기는 메모리북 갱신 주기와 같아 대개 창이 넘어가는 턴에 메모리북도 함께 바뀐다. 무료(cost 0) 모델은 기억 범위를 최근 20개까지만 쓰고(`memoryLimitFor`), 일일 한도(하루 30회)는 지울 수 없는 카운터(`rate_limits`)로 센다.
- **메모리북**: 새 메시지가 20개 쌓일 때마다 기존 메모리북 + 새 대화를 다시 요약한다(사용자가 고치거나 자동 요약을 끌 수 있다).
- **세부기억**: 12개 메시지 구간마다 요약 조각(`room_memories`)과 임베딩을 만들고, 기억 범위 밖 조각 중 최근 대화와 관련도가 높은 것을 불러온다. 메모리+ 이용권이 있어야 켜진다.

## 캐릭터 제작·심사

- 삭제는 소프트 삭제(`status = "deleted"`)라 기존 대화방은 읽기 전용으로 남는다.
- 등록된(`status = "published"`) 성인 캐릭터는 제작자가 전체 이용가로 되돌릴 수 없다. 운영자가 성인으로 지정한 캐릭터도 같고, 운영자만 바꿀 수 있다(`isAdultLocked`). 저장할 때 초안 값이나 제작자의 성인 인증 상태와 관계없이 성인으로 유지하고, 편집 화면은 토글을 잠근다.
- 공개·링크 공개로 등록하면 `reviewStatus = "pending"`이 되고, `after()`에서 보조 모델이 1차 심사한다(제작자별 하루 한도, 입력은 구분자로 감싸 지시를 무시). 통과하면 승인·팔로워 알림, 의심되면 사유를 `reviewNote`(제작자에게 보이는 사유)에 남기고 관리자 큐로 간다. 관리자 내부 조치 기록은 `admin_actions`에 남는다.
- 임시 저장 내역(`character_drafts`)은 사용자당 50개·1년 보관한다. 공개 중인 캐릭터를 고치면 수정 초안(`data._revision`)으로 저장되고 "수정 및 등록"을 눌러야 반영된다.
- 로어북은 위에 있는 항목이 우선 적용된다. 캐릭터 이미지는 내 업로드·내 AI 이미지만 쓸 수 있고, 성인 AI 이미지는 성인 캐릭터·게시글에만 넣을 수 있다(`lib/media-ownership.ts`). 시드 정적 이미지(`/seed/`)는 그 캐릭터에 원래 있던 것만 남길 수 있고, 다른 캐릭터의 시드 이미지를 새로 넣으면 거절한다(관리자는 이 검사를 건너뛴다).

## 관리자

조회는 `lib/queries/admin.ts`, 액션은 `lib/actions/admin-*.ts`(공용 로직 `admin-core.ts`는 server-only라 클라이언트에서 직접 부를 수 없다). 모든 페이지는 `requireAdmin()`, 모든 액션은 `currentAdmin()`으로 다시 확인한다.

'홈 섹션' 화면은 목록 기준을 고르면 그 기준의 규칙을 보여 준다(`HOME_SECTION_KIND_HINT`). '태그' 화면 맨 위에서 탐색 탭 고정 태그를 고정·해제한다(`savePinnedTag`, 없는 태그는 거절, 사용 캐릭터가 0이면 경고).

성인 콘텐츠 수위는 '설정' 화면 맨 위 카드에서 확인 창(사유 선택)을 거쳐 바로 바꾼다(`saveAdultContentLevel`, 아래 '운영 값' 저장과 따로 저장된다). 바꾼 기록은 `admin_actions`(setting / adultContentLevel)에 남고 같은 화면에 최근 5건이 보인다. 대시보드처럼 메시지를 기간으로 세는 집계는 분기 복사본을 `messages.createdAt >= chat_rooms.createdAt`으로 뺀다(분기는 원래 시각 그대로 복사하고 과금 정보만 비우므로 복사본은 새 방보다 먼저 만들어진 것으로 남는다. 랭킹 집계도 같은 기준).

## AI 원가 (`ai_usage`)

- Venice 호출마다 `ai_usage`에 1행을 남긴다(`lib/ai/usage.ts`): 용도(`kind`: chat·regenerate·suggest·memory·embedding·image·image_edit·image_prompt·tts·generate·preview·review), 모델, 입력·캐시 읽기·캐시 쓰기·출력(추론 포함) 토큰, 이미지 장수·TTS 글자 수(`units`), 원가(USD), 이 호출로 차감한 드립(환불했으면 0)과 그중 유료 몫, 성공 여부·사유(`note`). 대상이 지워져도 남도록 외래 키를 두지 않는다. 모의 모드는 기록하지 않는다.
- 원가: 텍스트는 Venice가 응답(스트림이면 마지막 청크)에 적는 청구액 `cost.usd`를 `providerMetadata.venice.costUsd`로 받아 쓴다(`cost_source = venice`). 이미지·음성·임베딩은 `venice_prices` 단가로 계산한다(`price`, `lib/ai/venice-pricing.ts` `priceUsd`). AI SDK 기본 변환은 캐시 쓰기 토큰을 버리므로 `lib/ai/provider.ts`가 Venice의 `cache_creation_input_tokens`·`cache_read_input_tokens`·`prompt_tokens_details.cached_tokens`를 직접 읽는다. 실측(2026-10)에서 계산식이 Venice 청구액과 일치했다.
- 실패: HTTP 오류는 청구되지 않은 실패(`unbilled`, 0)로, 200 응답에 검열·블러 표시가 온 이미지는 청구된 실패(`censored`)로 남긴다. 장면 이미지는 참조 편집 → 대체 편집 모델 → 텍스트 생성의 시도마다 1행이고, 차감 드립은 실제로 저장된 시도에만 붙는다. 스트림 중간 오류·사용자 중단은 사용량을 받지 못해 0으로 남는다.
- 단가는 요청 경로에서 Venice를 부르지 않는다. `pnpm models:sync`·관리자 `/admin/costs`의 '단가 동기화'·일일 cron이 Venice `/models?type=all`의 `pricing`을 `venice_prices`에 저장하고, 단가가 없어 비어 있던 원가를 채운다. 서버는 단가표를 10분간 메모리에 둔다.
- `/admin/costs`는 기간별(오늘·7일·30일·전체) 원가, 차감 드립, 실수령 추정(차감 드립 × 운영 설정 `dripRevenueRatio`, 기본 0.8원), 마진을 용도별·모델별·일별로 보여 준다. 원 환산은 운영 설정 `usdKrw`(기본 1,400원/USD).

## 보안 기본값

- 비용이 드는 보조 기능(자동 생성·추천답변·요약·기억 수정·자동 심사·업로드)은 `allowFeature(userId, feature)`로 사용자별 요청 수를 제한한다.
- 지우면 되돌아가면 안 되는 하루 한도(무료 모델 응답, AI 이미지 장수, 업로드 총량 50MB)는 생성 기록이 아니라 `rate_limits` 카운터에 `rateLimit(key, limit, window, amount)`로 더해 센다. 확인과 증가가 한 문장이라 동시 요청도 한도를 넘지 못하고, 거절·실패한 몫은 `releaseRateLimit`으로 돌려준다.
- Better Auth 요청 제한은 DB(`auth_rate_limit`)에 저장하고, 검증을 우회하는 `/api/auth/update-user`는 막는다(프로필은 설정 화면의 서버 액션으로만 바꾼다).
- 로그인 후 이동 경로는 `safeNext`(같은 origin, 제어 문자 거부)로만 허용한다.
- `next.config.ts`에서 `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `nosniff` 등 보안 헤더를 붙인다.

## 정기 작업 (`/api/cron/daily`)

보너스 드립 만료 → 전날 크리에이터 수익 정산 → 크리에이터 등급 갱신(오르기만 함) → 요청 제한 카운터·재가입 제한이 끝난 탈퇴 이력·오래된 알림 정리 → AI 원가용 Venice 단가 갱신(실패해도 다른 작업 결과는 돌려준다). 관리자 설정 화면에서 수동 실행도 할 수 있다.
