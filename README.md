# Drip Chat

나만의 AI 캐릭터를 만들고 몰입감 있는 롤플레이 대화를 나누는 웹 서비스입니다. 베이비챗(babechat.ai)의 기능 구조를 [REA](https://github.com/morluto/rea)로 분석해 같은 범주의 서비스를 새 브랜드·새 콘텐츠로 구현했습니다. 분석 기록은 [docs/babechat-analysis.md](docs/babechat-analysis.md), 구조와 규약은 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)에 있습니다.

## 주요 기능

- **탐색**: 배너, 추천 성향(전체/여성향/남성향)별 홈 섹션, 일간·주간·월간 랭킹, 신작, 공식, 카테고리, 태그, 검색
- **캐릭터 상세**: 감정 이미지 갤러리, 시작 상황 선택·미리보기, 좋아요, 크리에이터 팔로우, 댓글
- **채팅**: 스트리밍 응답, 모델 선택(모델별 드립 차감), 재생성 후 답변 후보 넘겨보기, 메시지 수정·되감기·분기, 추천답변, 대신 쓰기, 페르소나, 유저노트, 답변 길이·추론 수준·기억 범위 설정, 상태바(날짜·장소)와 감정 이미지
- **캐릭터 제작**: 프로필 → 캐릭터 설정 → 에셋(감정 이미지) → 시작 상황 → 로어북 → 등록 설정, AI 자동 생성, 채팅 테스트(10회), 임시 저장
- **계정**: 이메일 로그인(선택적 Google), 마이페이지, 페르소나 관리, 내 캐릭터, 채팅 목록
- **드립(포인트)**: 가입 보너스, 출석 체크, 모의 충전, 이용 내역
- **관리자**: 모델 카탈로그(노출·차감액·기본 모델), Venice 모델 동기화, 성인 인증 처리

## 시작하기

Node.js 22 이상과 pnpm이 필요합니다.

```bash
pnpm install
```

`.env.example`을 `.env.local`로 복사한 뒤 값을 채웁니다. 최소한 `BETTER_AUTH_SECRET`(`openssl rand -base64 32`)과 `SEED_ADMIN_PASSWORD`가 필요합니다.

```bash
pnpm db:setup
```

마이그레이션과 시드(카테고리, 모델 13종, 샘플 캐릭터 12종, 배너, 관리자 계정)를 적용합니다.

```bash
pnpm dev
```

<http://localhost:3000> 에서 확인합니다.

> 로컬 DB(PGlite)는 한 프로세스만 열 수 있습니다. `pnpm db:*` 스크립트는 개발 서버를 멈춘 상태에서 실행하세요.

### LLM 연결 (Venice.ai)

`.env.local`에 `VENICE_API_KEY`를 넣으면 선택한 모델이 실제로 응답합니다. 키가 없으면 모의(Mock) 모델이 고정 문장을 스트리밍해 화면 흐름만 확인할 수 있습니다.

- 노출 모델과 메시지당 차감액은 `/admin/models`에서 관리합니다.
- `pnpm models:sync`는 Venice의 컨텍스트 길이·추론 지원 여부를 갱신합니다. `--add-missing`을 붙이면 아직 없는 모델을 비활성 상태로 추가합니다.
- 추천답변·자동 생성 같은 보조 작업은 `VENICE_UTILITY_MODEL`(기본 `deepseek-v4-flash`)을 씁니다.

## 스크립트

| 명령 | 설명 |
| --- | --- |
| `pnpm dev` | 개발 서버 |
| `pnpm build` / `pnpm start` | 프로덕션 빌드 / 실행 |
| `pnpm typecheck` | 라우트 타입 생성 후 `tsc` |
| `pnpm lint` | ESLint |
| `pnpm db:generate` | 스키마 변경 후 마이그레이션 SQL 생성 |
| `pnpm db:migrate` | 마이그레이션 적용 (PGlite 또는 `DATABASE_URL`) |
| `pnpm db:seed` | 시드 데이터 (중복 실행해도 기존 데이터는 유지) |
| `pnpm models:sync` | Venice 모델 정보 동기화 |

## 운영 환경으로 옮기기

DB 스키마는 처음부터 Postgres 방언으로 작성했으므로 코드 변경 없이 옮길 수 있습니다.

1. **DB**: Supabase 등에서 Postgres를 만들고 `DATABASE_URL`에 연결 문자열을 넣은 뒤 `pnpm db:migrate`를 실행합니다. Supabase는 Transaction pooler(6543) 주소를 권장합니다(prepared statement를 쓰지 않도록 설정되어 있음).
2. **파일**: `STORAGE_DRIVER=s3`와 `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_PUBLIC_URL`을 설정합니다. Supabase Storage, Cloudflare R2, AWS S3 모두 S3 호환 API로 연결됩니다.
3. **인증**: `BETTER_AUTH_URL`을 실제 도메인으로 바꾸고, Google 로그인을 쓰려면 `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`을 설정합니다.
4. **결제**: 모의 충전은 운영 환경(`NODE_ENV=production`)에서 기본으로 막힙니다. 테스트 서버에서 열려면 `ENABLE_MOCK_PAYMENTS=true`를 설정합니다. 실결제를 붙일 때는 `src/app/(main)/points/actions.ts`의 `chargeMock`을 결제 승인 콜백으로 교체합니다.

## 운영 전 남은 작업

- 실제 결제 연동(토스페이먼츠 등)과 환불 정책
- 성인 인증(본인인증) 연동. 현재는 관리자가 `/admin/models`에서 이메일로 지정합니다.
- 이메일 인증·비밀번호 재설정 메일 발송
- 신고 처리용 관리자 화면과 콘텐츠 모더레이션
- 요청 빈도 제한(rate limit). 무료 모델은 사용자당 하루 100회로 제한되어 있습니다(`FREE_DAILY_LIMIT`).
