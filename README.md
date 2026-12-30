# Drip Chat

나만의 AI 캐릭터를 만들고 몰입감 있는 롤플레이 대화를 나누는 웹 서비스입니다. 구조와 규약은 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), 배포·운영은 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), 앞으로 바꿀 혜택·제작자 정책안과 지금 코드의 차이는 [docs/benefit-creator-policy.md](docs/benefit-creator-policy.md)에 있습니다.

운영 주소: https://drip-chat.vercel.app

## 모바일 앱 개발

웹은 루트에서 실행합니다. iOS·Android 앱과 웹의 합성 대화 시험, 빌드 방법, 남은 출시 조건은 [모바일 구현 및 검증 기록](docs/MOBILE_IMPLEMENTATION.md)에 있습니다.

## 주요 기능

- **화면 테마**는 로그인 전부터 상단에서 기기 설정·라이트·다크를 선택할 수 있고 기기에 선택을 저장합니다.
- **탐색**: 운영자가 구성하는 홈 섹션(급상승 신작·오늘의 남주 TOP 10 포함), 개인화 섹션(최근 대화·관심·팔로잉·추천), 히어로·띠 배너, 실시간·일간·주간·월간·누적 랭킹, 신작 랭킹, 오늘 신작, 운영자가 고정하는 이벤트 태그 탭, 드립 온리(단독 공개작), 공식, 성인 전용(잠금), 로맨스판타지 등 카테고리, 대표 태그·다중 태그 필터, 검색(정렬·최근·인기 검색어·제작자), 랜덤 캐릭터, 차단한 사용자·캐릭터·태그 제외
- **캐릭터 프로필**: 프로필/댓글 탭, 감정 이미지 갤러리(비공개 에셋 수 표시), 시작 설정별 이어하기와 추천 페르소나 복사·새 방 연결, 좋아요, 공유, 신고, 캐릭터·제작자 차단, 후원, 제작자의 다른 캐릭터·추천 캐릭터, 이용 불가 상태 안내(삭제·위반·비공개·심사 중·성인 게이트)
- **채팅**: Venice.ai 스트리밍, 모델 선택(배지·할인·권장·무제한 이용권 표시), 메시지 1회 고정가(정액제, 답변 뒤 추가 차감 없음)·답변별 차감 내역, 재생성(답변 후보·방향 지정·모델 바꿔서), 단축어 4종·작품별 제작자 단축어(최대 30개, 일반 대화·문서·게시판·메신저), 빈 입력으로 이야기 이어가기, 수정·단일 삭제·되감기·분기(하루 10회)·초기화, 답변 평가, 메시지 신고, 대화 텍스트 저장, 소설 모드, 출력 언어(한·영·일·중), 유저 사칭 모드, 채팅 화자별 말풍선과 AI가 작성한 이용자 대사 구분, 답변 마크다운(굵게·표·인용·코드·구분선), 본문 이미지(에셋 이미지 코드·멀티 이미지), 말풍선 색, 방별 상태창 위치, 출력량 0.5~4배(기본 토큰 초과분만 추가 차감)·생각 수준·기억 범위, 로어북 적용 개수
- **기억**: 메모리북(대화 자동 요약, 직접 수정), 세부기억(대화 구간 요약 + 임베딩 검색, 방금 적용된 기억, 메모리+ 이용권), 유저노트 라이브러리(캐릭터별·공용, 4,000자 확장, 대화 요약으로 작성), 페르소나(성별·나이)
- **이미지·음성**: 대화 장면 이미지(수동·자동 생성, 입력창 이미지 토글, 답변의 '사진 보기', 캐릭터 그림 참조 편집으로 외형 유지, 성인 대화 본문 장면 이미지는 방마다 켜기·새 방은 꺼짐, 충전 드립만 차감, 2차 창작 캐릭터 제외), 이미지 앨범과 비공개 에셋 해금, 음성 듣기(예상 차감 확인, 검수한 예문으로 목소리 선택, 답변·모델·목소리별 저장), AI 이미지 만들기(단계 카드형: 1 그림체 견본 6종·인물 성별 → 2 장면을 문장으로(장면 자동 작성·참고 그림, 장당 130드립) 또는 키워드로(가장 싼 이미지 모델 가격) → 3 구도·장수, 오른쪽 작업대에 결과·차감 계산, 지난 작업·마음에 들어요·별로예요, 캐릭터·대표 이미지로 넣기, 캐릭터 제작 화면 위에서도 열림)
- [**작품 만들기**](docs/CREATION.md)는 캐릭터챗·채팅 게임·타 플랫폼 이식에서 시작한다. 간편 모드, 단계별 가이드, AI 초안, 호감도, 게임 규칙·능력치·아이템·레벨, 내 작품 유형별 조회를 지원한다.
- **상세 제작**은 7개 탭 에디터, 썸네일과 한 줄 소개, 공개 미리보기, 공개 소개 서식·이미지와 AI 요약 분리, 다른 작품 옮기기, 인트로 전문 붙여넣기·화자와 이미지 지정, [HTML 상태창 움직임](docs/STATUS-MOTION.md), 모든 템플릿의 메인 프롬프트 1만 자, 다인캐 등장인물 카드, AI 자동 생성(소개·설정·시작 상황·상세 정보), 감정·상황 프리셋, 비공개 에셋, 이미지 코드, AI 이미지 에셋, 로어북 100개 저장·표/CSV/TSV/JSON 가져오기·검색·직접 언급 우선·테스트 채팅 적용 내역, 권장 대화 설정, 추천 페르소나, 드립 온리(100일 잠금), 비상업(2차 창작) 표시, 태그 제안, 등록 심사(자동 1차 + 관리자), 임시 저장 내역·수정 초안, 불러오기·복사, 채팅 테스트, 캐릭터 통계
- **재화·상점**: 드립(유료·보너스 묶음, 보너스 유효기간·만료, 유료 유효기간 1년·30일 전 안내·연장·만료분 90% 환불, AI 이미지·장면 이미지·후원은 유료 드립만), 충전(KPN 퍼스트페이·토스페이먼츠 결제창 / 모의 결제 / 비활성), 이용권(무제한·출석 플러스·메모리+), 자동 충전(KPN 정기결제 빌키로 등록 카드 자동 결제 / 모의 결제), 출석(출석판, 연속 보너스는 관리자 설정), 룰렛(관리자 설정에서 켜기·칸 금액), 쿠폰, 친구 초대, 이용 내역·결제 내역
- **제작자**: 제작자 프로필(대표 배지·등급·게시글 탭), 게시글(이미지·성인 표시·고정·좋아요·댓글), 후원(유료 드립, 70% 스타 적립), 제작자 클럽 6등급, 스타 수익(매일 정산)·스타샵 교환·정산 신청, 활동 배지·대표 배지, 댓글 답글·고정·좋아요·수정
- **계정·안내**: 이메일 로그인과 [간편 로그인](docs/SOCIAL_LOGIN.md)(설정에 따라 카카오·Google·Apple), 비밀번호 재설정·변경, 이메일 인증, 세분 약관 동의, 회원 탈퇴(30일 탈퇴 대기·철회, 7일 재가입 제한), 설정 허브(기본 프로필·콘텐츠·채팅·세이프티·알림·차단·계정), 휴대폰 본인확인 성인 인증(만 19세, 1년마다 재확인), 알림 센터·알림 설정, 비공개 피드백함(이미지·파일, 운영팀 답장과 추가 의견), 아른 디스코드, 공지사항, 정책 8종, 푸터 사업자 정보, 방문 분석 설정, 작품을 둘러본 뒤 홈에서 취향 선택(BL·HL·둘 다)
- **관리자**(`/admin`): 대시보드, 방문 분석(방문자·가입·매출·광고비 한눈에 보기, 주간 사람 수·독자 전환·재방문·페이지·기기·방문자별 기록·클릭 히트맵), AI 원가(Venice 호출별 원가·차감 드립·마진), 모델·이미지 모델, 사용자(지갑 조정·정지·등급·성인 인증), 캐릭터(심사·운영 조치·플래그), 신고 처리, 받은 피드백·답장, 공지·배너·홈 섹션·쿠폰·태그, 성인 인증 기록·해제, 정산, 주문, 운영 설정·수동 작업, 답변 평가 통계

## 시작하기

Node.js 22 이상과 pnpm이 필요합니다.

```bash
pnpm install
```

`.env.example`을 `.env.local`로 복사한 뒤 값을 채웁니다. 최소한 `BETTER_AUTH_SECRET`(`openssl rand -base64 32`)과 `SEED_ADMIN_PASSWORD`가 필요합니다. 그 밖의 환경 변수는 아래 표를 보세요.

```bash
pnpm db:setup
```

마이그레이션과 시드(카테고리, 텍스트 모델 13종, 이미지 모델 8종, 샘플 캐릭터 12종, 배너·홈 섹션·공지·쿠폰, 관리자 계정)를 적용합니다. 시드 캐릭터·배너·제작자 이미지는 저장소의 `public/seed/`에 들어 있습니다(아래 "시드 이미지").

```bash
pnpm dev
```

<http://localhost:3000> 에서 확인합니다.

> 로컬 DB(PGlite)는 한 프로세스만 열 수 있습니다. `pnpm db:*` 스크립트는 개발 서버를 멈춘 상태에서 실행하세요. 같은 폴더에서 개발 서버를 하나 더 띄워야 하면 `NEXT_DIST_DIR=.next-2 PGLITE_DIR=.data/pglite-2 pnpm dev --port 3100`처럼 빌드 폴더와 DB를 분리합니다.

### LLM 연결 (Venice.ai)

`.env.local`에 `VENICE_API_KEY`를 넣으면 선택한 모델이 실제로 응답합니다(키 발급: <https://venice.ai/settings/api>). 키가 없으면 모의(Mock) 모델이 고정 문장을 스트리밍하고, 이미지는 모의 SVG, 음성 듣기는 비활성 안내로 대체됩니다.

- 노출 모델과 메시지당 차감액은 `/admin/models`, 이미지 모델은 `/admin/image-models`에서 관리합니다.
- `pnpm models:sync`는 Venice의 컨텍스트 길이·추론 지원 여부를 갱신하고, AI 원가 계산용 단가(`venice_prices`)를 받아 둡니다. `--add-missing`을 붙이면 아직 없는 모델을 비활성 상태로 추가합니다.
- Venice 호출마다 원가가 `ai_usage`에 쌓이고, `/admin/costs`에서 기간·용도·모델별 원가와 차감 드립·마진을 봅니다. 환율과 1드립 실수령은 `/admin/settings`에서 바꿉니다.
- '생각 끄기'(채팅 기본값)는 Venice에 `disable_thinking`으로 보냅니다. 이 값이 듣지 않는 모델(Gemini 3.8·3.6 Flash는 무시해 숨은 추론으로 답변이 잘리고, GLM 5.3 Flash는 400으로 거부)은 대신 `reasoning_effort: low`를 보냅니다(`src/lib/ai/venice-options.ts`의 실측 목록). Venice 모델 정보로는 가릴 수 없어 목록으로 관리합니다. Qwen처럼 생각 끄기가 듣는 모델에 low를 보내면 오히려 생각을 켭니다.
- 추천답변·요약·자동 심사·이미지 프롬프트 같은 보조 작업은 `VENICE_UTILITY_MODEL`(기본 `deepseek-v4-flash`. 2026-11부터 사용자 모델 목록에서는 꺼 두고 내부용으로만 씀)을 쓰고, 생각(추론)을 끈 채 호출합니다(위 규칙을 따라 GLM 5.3 Flash 같은 목록 모델로 바꾸면 low가 나갑니다). 성인 장면 이미지 프롬프트는 무검열 모델 `VENICE_ADULT_UTILITY_MODEL`(기본 `venice-uncensored-1-2`)이, 태그 프롬프트 이미지 모델(애니메이션 WAI)용 태그는 `VENICE_ADULT_TAG_MODEL`(기본 `gemma-4-uncensored`)이 씁니다.

## 환경 변수

| 변수 | 필수 | 설명 |
| --- | --- | --- |
| `BETTER_AUTH_SECRET` | ✓ | 세션 서명 키 |
| `BETTER_AUTH_URL` | 운영 ✓ | 서비스 주소 (인증 콜백·메일 링크) |
| `DATABASE_URL` | 운영 ✓ | Postgres 연결 문자열. 없으면 로컬 PGlite(`PGLITE_DIR`, 기본 `.data/pglite`) |
| `DATABASE_POOL_MAX` |  | 인스턴스당 DB 연결 상한 (기본 5) |
| `DATABASE_IDLE_TIMEOUT` |  | 쉬는 DB 연결을 닫을 시간 (초, 기본 5) |
| `VENICE_API_KEY` |  | Venice.ai API 키. 없으면 모의 모드 |
| `VENICE_UTILITY_MODEL`, `VENICE_EMBEDDING_MODEL`, `VENICE_BASE_URL` |  | 보조 모델·임베딩 모델·API 주소 |
| `VENICE_ADULT_UTILITY_MODEL`, `VENICE_ADULT_TAG_MODEL` |  | 성인 장면 이미지 프롬프트·태그를 쓰는 무검열 모델 |
| `STORAGE_DRIVER` |  | `local`(기본) / `supabase` / `s3` |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET` | supabase | Supabase Storage (공개 버킷, 기본 `uploads`) |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_PUBLIC_URL`, `S3_REGION` | s3 | S3 호환 저장소 |
| `IDENTITY_PROVIDER` |  | 제작자 본인인증·성인 인증 업체: `nice`(NICE평가정보 본인확인 표준창, 휴대폰) / `mock`(로컬 개발 전용 모의 화면). 없으면 새 인증을 시작할 수 없음 |
| `NICE_CLIENT_ID`, `NICE_CLIENT_SECRET` | nice | NICE 통합인증 API 키(계약 후 개발 안내 메일로 받음). NICE는 포털에 등록한 서버 IP에서만 호출을 받는다(아니면 1007). `NICE_API_URL`(기본 `https://auth.niceid.co.kr`)로 고정 IP 중계 주소를 쓸 수 있다 |
| `IDENTITY_HASH_SECRET` | nice ✓ | 본인확인 중복가입확인정보(DI)를 해시하는 비밀값. 운영 중 바꾸면 기존 본인확인 계정과 대조할 수 없다 |
| `FIRSTPAY_MX_ID`, `FIRSTPAY_PASS_KEY` |  | 한국결제네트웍스(KPN) 퍼스트페이 결제창(신용카드, 계약하면 간편결제)과 자동 충전 정기결제(빌키). 토스 심사 계정 외 회원의 기본 결제사 |
| `FIRSTPAY_ENV` |  | `product`면 운영계(실결제), 그 외는 개발계(가상 승인, 공개 테스트 MID `testcorp`) |
| `FIRSTPAY_TEST_EMAILS` |  | 운영 빌드에서 개발계로 결제할 수 있는 계정(쉼표 구분). 관리자는 항상 가능, 나머지는 결제 준비 중 |
| `TOSS_TEST_CLIENT_KEY`, `TOSS_TEST_SECRET_KEY` |  | [토스 심사 계정 전용](docs/DEPLOYMENT.md#토스페이먼츠-일반결제-심사) 일반결제 테스트 키. 실제 결제·자동 충전은 열리지 않는다 |
| `TOSS_CLIENT_KEY`, `TOSS_SECRET_KEY` |  | 토스 실결제 키 한 벌(API 개별 연동 키, `live_ck_`·`live_sk_`). 넣어도 바로 열리지 않고 관리자 설정의 웹 결제수단에서 연다([간편결제 켜기](docs/DEPLOYMENT.md#간편결제-켜기)). `TOSS_SECRET_KEY`는 지난 토스 주문의 조회·취소에도 쓰므로 결제를 닫아도 남긴다 |
| `ENABLE_MOCK_PAYMENTS` |  | 운영에서 모의 결제를 켤 때만 `true` (개발 환경은 기본 허용) |
| `RESEND_API_KEY`, `MAIL_FROM` |  | 비밀번호 복구·주소 인증·제작자 지원금 수령 메일. 개발 환경에서는 로그로 확인 |
| `CRON_SECRET` | 운영 ✓ | `/api/cron/daily` 호출 인증 (Vercel Cron이 자동으로 붙인다) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |  | Google 로그인 |
| `KAKAO_CLIENT_ID`, `KAKAO_CLIENT_SECRET` |  | [카카오 로그인](docs/SOCIAL_LOGIN.md#카카오)용 REST API 키와 클라이언트 시크릿 |
| `NEXT_PUBLIC_KAKAO_JAVASCRIPT_KEY` |  | 모바일 카카오톡 간편로그인용 공개 JavaScript 키. 없으면 웹에서 로그인 |
| `NEXT_PUBLIC_COMPANY_NAME`, `_CEO`, `_REG_NO`, `_ADDRESS`, `_PHONE`, `_EMAIL`, `_ECOMMERCE_NO` |  | 푸터·정책의 사업자 정보 (없으면 "준비 중", `_ECOMMERCE_NO`만 칸을 숨김). 카드사 심사는 상호·대표자·사업자등록번호·주소·유선 대표전화를 사업자등록증과 같게 요구한다. 호스팅서비스 제공자(Vercel Inc.)는 `src/components/legal/company.ts` 상수다. 공정위 사업자정보 공개페이지 링크(시행규칙 제7조 제2항)는 대표자 개인 정보가 보여 2026-11-02 뺐다 |
| `NEXT_PUBLIC_SUPPORT_EMAIL` |  | 마이페이지 고객센터 메일 (없으면 `NEXT_PUBLIC_COMPANY_EMAIL`) |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | 시드 ✓ | 시드로 만드는 관리자 계정 |
| `NEXT_DIST_DIR` |  | 빌드 폴더 (기본 `.next`) |
| `MOCK_CHUNK_DELAY_MS` |  | 개발용: 모의 모델(키 없음)의 조각 간격 ms (기본 25). 생성 도중 새로고침·중단을 손으로 확인할 때 늘린다 |

## 스크립트

| 명령 | 설명 |
| --- | --- |
| `pnpm dev` | 개발 서버 |
| `pnpm build` / `pnpm start` | 프로덕션 빌드 / 실행 |
| `pnpm typecheck` | 라우트 타입 생성 후 `tsc` |
| `pnpm lint` | ESLint |
| `pnpm exec tsx --conditions=react-server --test scripts/server-stability.test.ts` | 임시 PostgreSQL에서 연결 포화·응답 유실·복구 검증 (`initdb`·`pg_ctl` 필요) |
| `pnpm test` | 단위·통합 테스트 (`node:test` + 메모리 PGlite, `src/**/*.test.ts`) |
| `pnpm tsx --conditions=react-server scripts/cache-probe.ts [모델]` | 대화 프롬프트의 Venice 캐시 재사용을 실제 요청으로 측정 (기본 `claude-haiku-5-5`, 실행 1회 약 1센트, `openai-gpt-6-sol`은 약 10센트) |
| `pnpm db:generate` | 스키마 변경 후 마이그레이션 SQL 생성 |
| `pnpm db:migrate` | 마이그레이션 적용 (PGlite 또는 `DATABASE_URL`, `--dry`는 대기 중인 마이그레이션만 출력) |
| `pnpm db:seed` | 시드 데이터 (중복 실행해도 기존 데이터는 유지) |
| `pnpm models:sync` | Venice 모델 정보·단가 동기화 |
| `pnpm art:generate` | 시드 이미지를 Venice로 생성해 `public/seed/`에 저장 (없는 것만, `--only`·`--force`·`--dry`). 파일에 'AI 생성' 메타데이터를 넣는다 |
| `pnpm art:styles` | AI 이미지 화면의 스타일 견본(성별 2 × 스타일 6)을 프로 생성 모델로 만들어 `public/images/ai-style/`에 저장 (없는 것만, `--only male/pure`·`--force`). 파일에 'AI 생성' 메타데이터를 넣는다 |
| `pnpm db:art` | 이미 시드된 DB의 캐릭터·배너·제작자 이미지를 `public/seed/` 이미지로 교체 (`--dry` 미리보기, `--sql` SQL 출력) |

PR과 `main` 푸시마다 GitHub Actions CI가 `lint`·`typecheck`·`test`·`build`와 Postgres 17 마이그레이션 리허설을 돌립니다([docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#ci-github-actions)). 운영 반영은 손으로 실행하는 `운영 반영` 워크플로가 운영 DB 마이그레이션과 승격을 맡습니다([배포 절차](docs/DEPLOYMENT.md#배포-절차)).

### 시드 이미지

`scripts/art/manifest.ts`에는 캐릭터 표지·감정 이미지, 배너, 제작자 아바타, 홈 취향 선택 그림의 프롬프트가 있습니다. `pnpm art:generate`는 Venice로 이미지를 만들어 `public/seed/`와 `public/images/`에 WebP로 저장합니다. 현재 취향 선택 그림 세 장은 OpenAI Image Gen으로 별도 제작했습니다. 생성 기록은 `scripts/art/generated.json`에 있습니다.

- 모델: 기본은 `gpt-image-2`(quality high), 감정 변형·표지 글자는 기본 그림을 `gpt-image-2-edit`로 편집해 같은 인물을 유지합니다. 검열(위반·블러)되면 무검열 모델(`grok-imagine-image-2-0`, 편집은 `grok-imagine-quality-edit`)로 다시 만듭니다. 성인 캐릭터의 선정적 연출(`spicy`)은 `gpt-image-2`가 막으므로 처음부터 무검열 모델을 씁니다.
- 캐릭터 이미지 순서는 표지(한글 타이틀 로고, 라벨 `표지`) → `기본` → 감정 변형입니다. 대화 중 감정 이미지에는 글자 없는 그림이 나옵니다.
- 공개 카드라 노출은 의상·포즈 수준까지만 두고, 학생 설정 캐릭터에는 선정적 연출을 넣지 않습니다.
- 프롬프트를 고친 뒤 `pnpm art:generate --only <slug>`로 그 캐릭터만 다시 만들고, 기존 DB에는 `pnpm db:art`로 반영합니다. 제작자·관리자가 직접 바꾼 이미지는 덮어쓰지 않습니다.
- 시드·견본 이미지 파일에는 'AI 생성' 메타데이터(XMP)가 들어 있고, 테스트가 `public/seed/`와 생성 기록·스타일 견본 파일을 모두 확인합니다. 다른 방법으로 만든 AI 이미지를 넣을 때는 `pnpm tsx --conditions=react-server scripts/ops/backfill-ai-image-metadata.ts --dir <폴더> --apply`로 넣습니다(그림은 그대로, `--apply`를 빼면 미리보기).

## 운영 전 남은 작업

- **실결제 계약**: 한국결제네트웍스(KPN) 퍼스트페이와 계약 중입니다(카드사 서브몰 심사 후 실 MID 발급). 발급받은 `FIRSTPAY_MX_ID`·`FIRSTPAY_PASS_KEY`와 `FIRSTPAY_ENV=product`를 넣으면 실결제가 열리고, 그 전에는 개발계로 관리자·`FIRSTPAY_TEST_EMAILS` 계정만 결제를 시험할 수 있습니다. 자동 충전은 KPN 정기결제(빌키)로 연동돼 있어 카드사 심사에서 정기결제도 함께 신청합니다(개발계에서는 같은 계정 제한으로 카드 등록·자동 결제를 시험). 고객센터로 접수한 환불은 관리자 → 주문 → 환불 관리에서 처리합니다. 취소 결과 확인과 기존 결제사 취소 반영 절차는 [결제 환불 운영](docs/DEPLOYMENT.md#결제-환불-운영)을 따릅니다.
- **제작자 본인인증**은 첫 작품을 만들기 전에 휴대폰으로 한 번 진행합니다. 도입 전에 작품을 저장한 제작자는 비공개·임시 저장도 포함해 인증 전에도 계속 제작할 수 있습니다. 현금 정산은 신청과 지급 모두 본인인증이 필요합니다. 이미 휴대폰으로 성인 인증을 했다면 그 본인확인을 인정합니다. 로컬에서는 `IDENTITY_PROVIDER=mock`으로 모의 인증을 할 수 있습니다. [운영 전환과 알림](docs/DEPLOYMENT.md#제작자-본인인증-적용)을 참고하세요.
- **성인 인증**은 휴대폰 본인확인(NICE평가정보)으로만 하고 1년마다 다시 확인합니다. NICE 키를 넣고 `IDENTITY_PROVIDER=nice`로 켭니다. 어댑터(`src/lib/identity/nice.ts`)는 NICE 통합인증 API v1.0(공식 가이드 <https://auth-guide.niceid.co.kr/>)을 따르고, 2026-11-11 실제 키와 휴대폰으로 인증 성공·취소·같은 명의 중복 거절을 확인했습니다. NICE는 등록한 서버 IP에서만 호출을 받으므로 로컬에서 실제로 확인하려면 그 맥의 공인 IP를 NICE 포털에 먼저 등록합니다([DEPLOYMENT](docs/DEPLOYMENT.md#성인-인증휴대폰-본인확인-켜기)). 키 없이 흐름만 볼 때는 `IDENTITY_PROVIDER=mock`을 씁니다.
- **메일 발송**: `RESEND_API_KEY`와 발신 도메인(SPF·DKIM)을 설정해야 비밀번호 재설정·이메일 인증 메일이 실제로 나갑니다.
- **법무 검토**: 정책 8종(`/policy/*`)과 푸터 사업자 정보는 초안입니다. 서비스 전에 검토하세요. 운영 사업자 정보는 통신판매업 신고번호(`_ECOMMERCE_NO`)만 비어 있습니다(신고 뒤 넣고 다시 배포).
- **콘텐츠 모더레이션 고도화**: 캐릭터 자동 심사는 텍스트만 봅니다. 이미지 분류·출력 필터링은 추가 과제입니다.
