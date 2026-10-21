# 배포·운영 가이드

운영 구성은 **Vercel(Next.js) + Supabase(Postgres·Storage) + Venice.ai(LLM·이미지·음성)** 입니다.

| 구성 요소 | 값 |
| --- | --- |
| 운영 주소 | https://drip-chat.vercel.app |
| Vercel 프로젝트 | `drip-chat` (팀 `sangwopark19icons-1055s-projects`) |
| Supabase 프로젝트 | `drip-chat` (ref `utgemtckjvoozibmttai`, 서울 `ap-northeast-2`, Micro) |
| DB 연결 | Transaction pooler `aws-0-ap-northeast-2.pooler.supabase.com:6543` (prepared statement 사용 안 함) |
| 파일 저장 | Supabase Storage 공개 버킷 `uploads` (`STORAGE_DRIVER=supabase`) |
| 함수 리전 | `icn1`(서울, DB와 같은 지역) — `vercel.json`의 `regions` |
| 정기 작업 | Vercel Cron `0 0 * * *`(매일 09:00 KST) → `GET /api/cron/daily` |
| 결제 | 비활성 (토스 키 없음, `ENABLE_MOCK_PAYMENTS=false`) |

## Vercel 환경 변수 (Production)

비밀값은 Vercel에만 저장하고 저장소에 넣지 않습니다. `vercel env ls production`으로 목록을 확인할 수 있습니다.

- 비밀: `DATABASE_URL`, `BETTER_AUTH_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`, `VENICE_API_KEY`
- 일반: `BETTER_AUTH_URL=https://drip-chat.vercel.app`, `DATABASE_POOL_MAX=5`, `STORAGE_DRIVER=supabase`, `SUPABASE_URL`, `SUPABASE_STORAGE_BUCKET=uploads`, `ENABLE_MOCK_PAYMENTS=false`, `VENICE_UTILITY_MODEL=z-ai-glm-5-3-flash`
- 선택(나중에): `RESEND_API_KEY`·`MAIL_FROM`(메일), `NEXT_PUBLIC_TOSS_CLIENT_KEY`·`TOSS_SECRET_KEY`(결제), `GOOGLE_CLIENT_ID`·`GOOGLE_CLIENT_SECRET`, `NEXT_PUBLIC_COMPANY_*`, `NEXT_PUBLIC_SUPPORT_EMAIL`

값을 바꾼 뒤에는 다시 배포해야 반영됩니다(`vercel deploy --prod`).

`BETTER_AUTH_URL`은 운영 주소(인증 콜백·메일 링크 기준)입니다. 도메인을 바꾸면 이 값도 바꾸고 다시 배포합니다.

## 배포 설정 파일

- `vercel.json`: `framework: "nextjs"`를 명시합니다. CLI로 만든 프로젝트는 프리셋이 `Other`로 잡혀 정적 `public` 폴더만 배포될 수 있습니다.
- `.vercelignore`: CLI 배포 때 `.env*`(로컬 비밀값·localhost 주소), `.data`(로컬 DB), 빌드 산출물을 올리지 않습니다. `.env.local`이 올라가면 Vercel에 없는 값(예: `BETTER_AUTH_URL=http://localhost:3000`)이 빌드에 섞입니다.

## 배포 절차

1. 스키마가 바뀌었다면 운영 DB에 마이그레이션(`drizzle/0000`~`0003`)을 먼저 적용합니다. 로컬에서 `DATABASE_URL`만 운영 값으로 지정해 실행합니다. `0002_ops_hardening`은 모든 시각 컬럼을 밀리초 정밀도(`timestamp(3)`)로 바꿔 JS `Date`와 비교가 어긋나지 않게 합니다.

   ```bash
   DATABASE_URL="<운영 연결 문자열>" pnpm db:migrate
   ```

   `0003_model_reasoning_effort_options`는 모델별 Venice 생각 수준 목록 열을 더합니다. 적용한 뒤 모델 정보를 동기화해야 생각을 끌 수 없는 모델(GLM 5.3 Flash·Gemini 3.x Flash 등)에 '생각 끄기' 대신 가장 낮은 생각 수준이 나갑니다. 동기화 전에는 예전처럼 생각 끄기를 보냅니다. 관리자 `/admin/models`의 'Venice 모델 동기화' 버튼으로 해도 됩니다.

   ```bash
   DATABASE_URL="<운영 연결 문자열>" pnpm models:sync
   ```

   처음 한 번은 시드도 넣습니다(관리자 계정 비밀번호는 `.env.local`의 `SEED_ADMIN_PASSWORD`). 시드 이미지는 `public/seed/` 정적 파일이라 배포에 함께 올라가고, Storage 업로드가 필요 없습니다.

2. 배포합니다.

   ```bash
   vercel deploy --prod
   ```

3. 확인: 홈·로그인·가입·채팅 응답, `/admin` 접근, Vercel 대시보드의 Cron 등록.

### 시드 이미지 교체

`public/seed/` 이미지를 바꿨다면 먼저 배포해 새 파일을 올린 뒤, 운영 DB의 시드 캐릭터·배너·크리에이터 이미지 주소를 바꿉니다. 미리보기로 바뀔 항목을 확인하고 실행합니다(직접 바꾼 이미지는 건드리지 않습니다).

```bash
DATABASE_URL="<운영 연결 문자열>" pnpm db:art --dry
DATABASE_URL="<운영 연결 문자열>" pnpm db:art
```

연결 문자열이 없으면 `pnpm db:art --sql`이 같은 조건(예전 SVG 자리표시만 남은 행만 바꾸는)의 SQL을 출력하니 Supabase SQL 편집기에서 실행합니다.

## 운영 메모

- **비용**: 텍스트·이미지·음성은 Venice 크레딧에서 차감됩니다. 무료 모델은 사용자당 하루 100회, 보조 기능은 기능별 시간당 한도가 있습니다. 결제가 꺼진 동안 드립은 가입·출석·룰렛·쿠폰·초대로만 생깁니다.
- **관리자**: 시드 관리자 계정으로 로그인해 `/admin`을 씁니다. 첫 로그인 후 비밀번호를 바꾸세요(설정 → 계정).
- **정산**: 크리에이터 수익은 매일 09:00(KST) cron이 전날분을 정산합니다. 실패하면 `/admin/settings`에서 날짜를 지정해 수동 실행합니다.
- **백업**: Supabase 대시보드의 Database → Backups(Pro 플랜 일일 백업)를 사용합니다.
- **키 교체**: Venice 키를 바꾸면 `vercel env rm VENICE_API_KEY production` 후 새 값을 추가하고 다시 배포합니다.
