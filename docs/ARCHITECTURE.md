# Drip Chat 아키텍처

베이비챗(babechat.ai)과 같은 AI 캐릭터 롤플레이 채팅 서비스. 분석 근거는 [babechat-analysis.md](./babechat-analysis.md).

## 스택

| 영역 | 선택 | 비고 |
| --- | --- | --- |
| 프레임워크 | Next.js 16 App Router (`cacheComponents`, Turbopack) | 문서: `node_modules/next/dist/docs/` |
| UI | Tailwind CSS v4 + shadcn/ui(Radix) + lucide-react | 다크 테마 고정, 브랜드 그라디언트 `bg-brand`/`text-brand` |
| DB | Drizzle ORM, Postgres 방언 | 로컬: PGlite(`.data/pglite`), 운영: `DATABASE_URL`(Supabase 등) |
| 인증 | Better Auth (이메일/비밀번호, 선택적 Google) | `src/lib/auth.ts`, 세션 조회는 `src/lib/session.ts` |
| LLM | Vercel AI SDK v7 + `@ai-sdk/openai-compatible` → Venice.ai | 키가 없으면 Mock 모델 |
| 파일 | `src/lib/storage` (local 디스크 / S3 호환) | 업로드: `POST /api/upload` |

## 디렉터리

```
src/
  app/
    (main)/            앱 셸(사이드바·헤더)이 붙는 모든 페이지
    api/               Route Handlers (auth, upload, chat 등)
    files/[...key]/    로컬 저장소 파일 서빙
  components/
    ui/                shadcn 프리미티브 (직접 수정 최소화)
    layout/            사이드바·헤더
    character/         캐릭터 카드 등
    common/            범용 컴포넌트
  db/                  schema.ts(단일 스키마), index.ts(드라이버 선택)
  lib/
    actions/           서버 액션 ("use server"), ActionResult 반환
    ai/                provider.ts(모델), prompt.ts(프롬프트), models.ts(카탈로그)
    queries/           읽기 전용 조회 (server-only)
    config.ts          운영 상수 (보너스, 제한값, 모델 옵션)
    chat-format.ts     응답 형식 파서 (서버·클라이언트 공용)
scripts/               migrate / seed / sync-models (tsx)
drizzle/               SQL 마이그레이션 (drizzle-kit generate)
```

## 규약

- **Cache Components**: 요청 데이터(`cookies()`, `headers()`, DB 조회)를 읽는 async 컴포넌트는 반드시 `<Suspense>` 안에서 렌더한다. 페이지는 동기 컴포넌트로 두고 `params`/`searchParams` Promise를 Suspense 안의 async 컴포넌트로 넘긴다. DB 조회에 `"use cache"`는 쓰지 않는다(빌드 시 DB 접근 방지).
- **요청 시점 실행**: PGlite·postgres 조회와 `Date.now()`는 프리렌더 중 실행되면 안 된다. `lib/queries/*`, `lib/ai/models.ts`의 조회 함수와 `getCurrentUser()`는 시작부에서 `await connection()`을 호출한다. 컴포넌트에서 `db`를 직접 읽을 때는 그 전에 `getCurrentUser()`/`requireUser()`를 먼저 await 하거나 `await connection()`을 호출한다.
- **URL 훅**: 레이아웃 등 Suspense 밖에서 `usePathname()`/`useSearchParams()`를 쓰지 않는다. 필요하면 `SidebarNav`처럼 Suspense로 감싸고 활성 표시 없는 fallback을 둔다.
- **세션**: `getCurrentUser()`(요청당 1회 캐시) / `requireUser(path)` / `requireAdmin()`. 포인트 등 최신값은 DB에서 읽는다.
- **서버 액션**: `src/lib/actions/*.ts` 또는 라우트 옆 `actions.ts`, 첫 줄 `"use server"`. 입력은 zod로 검증, 반환은 `ActionResult`(`ok()`/`fail()`). 권한은 액션 안에서 다시 확인한다. 화면 갱신은 `refresh()`(`next/cache`).
- **클라이언트 토스트**: `import { toast } from "sonner"`.
- **이미지**: 업로드는 `POST /api/upload` (FormData `file`) → `{ url }`. 캐릭터 이미지는 `characters.images` JSON 배열이며 0번이 대표 이미지.
- **ID**: 앱 테이블은 uuid, Better Auth 테이블(user 등)은 text.
- **성인 콘텐츠**: `characters.isAdult` 캐릭터는 `canSeeAdult(user)`(성인 인증 + 사용자가 켬)일 때만 노출. 성인 인증은 실제 본인인증 연동 전까지 관리자만 설정한다.
- **카피**: 한국어, 존댓말 UI 문구. 베이비챗의 문구·이미지·브랜드를 그대로 쓰지 않는다.

## 채팅 엔진

- 방(`chat_rooms`) 단위로 메시지(`messages`)를 저장한다. 메시지 ID는 `useChat`과 공유한다.
- `POST /api/chat`: 사용자 메시지 저장 → 포인트 차감(모델별 `cost`) → 시스템 프롬프트 구성 → Venice 스트리밍 → 완료 시 저장, 실패 시 환불.
- 시스템 프롬프트(`lib/ai/prompt.ts`): 플랫폼 규칙 → 캐릭터 정보/설정 → 로어북(최근 5개 메시지 키워드 매칭, 최대 3개) → 시작 상황 → 페르소나 → 유저노트 → 출력 형식.
- 응답 첫 줄 `<status date location emotion/>`를 파싱해 상태바와 감정 이미지(`images[].emotion`)를 표시한다.
- 재생성은 이전 답변을 `messages.variants`에 보존해 좌우로 넘겨 볼 수 있다.

## 운영 이전 (Supabase 예시)

1. Supabase 프로젝트 생성 → Database 연결 문자열(Transaction pooler, 6543)을 `DATABASE_URL`에 설정.
2. `pnpm db:migrate` 로 같은 마이그레이션을 적용, 필요하면 `pnpm db:seed`.
3. Storage 버킷 생성 후 S3 액세스 키 발급 → `STORAGE_DRIVER=s3`, `S3_*` 설정.
4. 로컬 데이터 이전이 필요하면 PGlite에서 `pg_dump` 호환 덤프를 떠서 복원한다.
