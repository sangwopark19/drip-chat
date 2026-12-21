<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## 운영 배포

운영 기본 주소는 https://areun.ai 이고, 기존 https://drip-chat.vercel.app 도 같은 운영 배포를 제공한다. 반영 절차·도메인 설정·운영 설정·긴급 CLI 배포·되돌리기·환경 변수의 기준 문서는 `docs/DEPLOYMENT.md`다. 배포나 운영 DB·운영 설정을 건드리기 전에 그 문서의 "배포 절차"를 읽는다. 운영 반영은 사용자가 요청했을 때 한다.

반영 순서:

1. PR을 `main`에 merge commit으로 병합한다. 최신 `main`을 받은 PR의 필수 검사 2개가 통과한 뒤 `gh pr merge <번호> --merge --match-head-commit <검사한 SHA>`.
2. Vercel Git 연동이 약 1분 안에 그 커밋의 운영 빌드를 STAGED로 만든다. 운영 도메인 자동 연결이 꺼져 있어 운영 주소는 아직 이전 배포다.
3. `gh workflow run deploy.yml --ref main`으로 `운영 반영` 워크플로를 실행하고(확인만 할 때 `-f dry_run=true`), `gh run watch <run id> --exit-status`로 끝까지 본다. 워크플로가 CI 확인 → STAGED 빌드 찾기 → 동일 커밋의 공통 CSS 대조·390/1440px 배치 확인 → 대기 마이그레이션 적용 → 승격 → 운영 주소 5곳 200 확인을 한다.
4. `vercel logs --no-branch --deployment <dpl id> --level error`로 새 배포의 오류를 확인한다. 운영 값 SQL(`scripts/ops/`)이 있으면 이어서 실행한다.

함정:

- 여러 세션이 운영에 반영한다. 승격 전에 `vercel api /v4/aliases/drip-chat.vercel.app`으로 지금 운영 배포를 확인한다.
- 마이그레이션은 이전 코드도 그대로 돌아가게 만든다. 되돌리기는 코드만 돌린다.
- `vercel deploy --prod`도 STAGED로 끝나므로, 긴급 CLI 배포와 재빌드도 같은 커밋에서 `pnpm build && pnpm verify:styles <새 배포 ID>`가 통과한 뒤 그 ID만 승격한다. 실패한 배포는 승격하지 않는다.
- 배포는 만들어질 때의 환경 변수를 계속 쓴다. 값을 바꾼 뒤에는 `vercel redeploy <지금 운영 배포> --target production` → 위 CSS 검증 → `vercel promote`로 반영하고, 되돌릴 때도 그 커밋을 지금 값으로 다시 빌드해 승격한다. 워크플로는 그 커밋의 Git 빌드만 고르므로, 값을 바꾸기 전에 만들어진 대기 빌드는 main에 새 커밋이 생긴 뒤 반영한다.
- 운영 DB 연결 문자열은 Supabase 공유 풀러 주소를 쓴다(앱 6543, 워크플로 5432). Direct connection(`db.<ref>.supabase.co`)은 IPv6 전용이라 Vercel·GitHub에서 연결되지 않는다.
- 토큰·비밀번호는 사용자가 직접 넣는다: `pbpaste | gh secret set <이름> --env production --repo sangwopark19/drip-chat`, `pbpaste | vercel env add <이름> production --force --sensitive --yes`.
