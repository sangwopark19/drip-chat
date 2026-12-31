# 배포·운영 가이드

운영 구성은 **Vercel(Next.js) + Supabase(Postgres·Storage) + Venice.ai(LLM·이미지·음성)** 입니다.

| 구성 요소 | 값 |
| --- | --- |
| 운영 주소 | https://areun.ai (서비스 이름 아른, `www`는 308로 이동). 같은 운영 배포가 https://drip-chat.vercel.app 에도 붙어 있다 |
| Vercel 프로젝트 | `drip-chat` (팀 `sangwopark19icons-1055s-projects`) |
| Supabase 프로젝트 | `drip-chat` (ref `utgemtckjvoozibmttai`, 서울 `ap-northeast-2`, Micro) |
| DB 연결 | 앱은 공유 Transaction pooler `aws-0-ap-northeast-2.pooler.supabase.com:6543`와 `pg.Pool`을 사용한다. 인스턴스당 기본 5개, 유휴 5초. [DB 연결과 시간 초과](#db-연결과-시간-초과) 참조 |
| 파일 저장 | 캐릭터 등 공개 미디어는 Supabase Storage 버킷 `uploads`에 저장합니다(`STORAGE_DRIVER=supabase`). 비공개 피드백 첨부 원본은 Postgres `feedback_attachments`에 저장하고, 앱이 작성자·관리자 권한을 확인한 뒤 제공합니다. |
| Data API 차단 | 앱은 Supabase Data API(REST·GraphQL)를 쓰지 않고 `postgres` 역할(RLS 우회)로만 접속한다. 그래서 public 테이블 전부에 RLS를 켜고 정책은 두지 않으며, `anon`·`authenticated`·`service_role`의 테이블 권한과 새 객체 자동 권한도 지웠다(`0009_supabase_rls`, 2026-10-29 Supabase 보안 경고 `rls_disabled_in_public`·`sensitive_columns_exposed` 대응). 새 테이블에도 `pgTable(...).enableRLS()`를 붙인다(`src/db/schema.test.ts`와 CI 리허설이 확인). 확인: `supabase db advisors --linked --type security` |
| 함수 리전 | `icn1`(서울, DB와 같은 지역) — `vercel.json`의 `regions` |
| 정기 작업 | Vercel Cron `0 0 * * *`(매일 09:00 KST) → `GET /api/cron/daily`, `0 11 * * *`(매일 20:00 KST) → `GET /api/cron/return`(재방문 메일. 관리자 설정 `returnMailEnabled`가 꺼져 있으면 보내지 않는다) |
| 결제 | 일반 회원은 KPN 퍼스트페이로 단건 결제와 카드 등록·자동 충전을 사용합니다. 토스에 전달한 심사 계정 한 개만 [토스 일반결제 테스트](#토스페이먼츠-일반결제-심사)를 사용합니다. 간편결제는 기본으로 꺼져 있고 [켜는 순서](#간편결제-켜기)를 따릅니다. |

## DB 연결과 시간 초과

- 앱은 인스턴스 안에서 풀 하나를 공유한다. `DATABASE_POOL_MAX`와 `DATABASE_IDLE_TIMEOUT`은 양의 정수이며 비었거나 잘못된 값이면 각각 5개, 5초다. 인스턴스 수에 따라 전체 연결이 늘어난다. 승격 때는 신·구 배포와 다른 클라이언트가 풀러의 한도를 함께 사용하므로 인스턴스당 값을 올리기 전에 전체 연결을 본다. [Supabase 연결 방식](https://supabase.com/docs/guides/database/connecting-to-postgres)에 맞춰 파이프라이닝을 끄고 이름 있는 prepared statement를 쓰지 않는다.
- `pg`는 연결 획득 대기와 새 연결 수립에 각각 5초, SQL 한 건의 응답 대기에 15초를 둔다. 전체 요청이나 PostgreSQL 서버의 실행 시간 제한과는 다르다. 풀 대기 만료 시 해당 작업은 큐에서 빠진다. 읽기 제한에 걸린 연결은 버린다. 트랜잭션은 BEGIN 전에 연결을 빌리고 종료 상태를 확인한 뒤 돌려준다. [pg 풀 반납 규칙](https://node-postgres.com/apis/pool)과 [클라이언트 설정](https://node-postgres.com/apis/client) 참고. 마이그레이션은 5432 전용 세션 하나에서 실행하며 앱의 15초 제한을 쓰지 않는다.
- 유휴 연결 타이머는 [Vercel attachDatabasePool](https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package#attachdatabasepool)이 요청에 연결한다. 함수 실행 시간과 응답 완료 시간을 따로 확인한다. 응답을 시작한 화면은 200이어도 동적 내용이 실패할 수 있다. `/tags`에서는 실제 태그·작품 표시도 확인한다.
- `[db]`의 `phase`와 `kind`, 인스턴스 내 전체·유휴·대기 수를 확인한다. `[analytics] 수집 실패`에는 단계와 오류 종류만 기록한다. 응답 유실 시 자동 재실행하지 않는다. 특히 `commit` 단계와 단독 쓰기는 반영 여부가 불확실할 수 있다. 결제·지갑·정산은 원주문, 거래 기록, 공급자 승인 결과를 대조한 뒤 기존 복구 절차를 따른다.
- 재현 방법, 관측 기준과 중단 조건은 [2026-12-16 서버 안정성 점검](./SERVER_STABILITY_2026-12-16.md)에 있다.

## Vercel 환경 변수 (Production)

비밀값은 Vercel에만 저장하고 저장소에 넣지 않습니다. `vercel env ls production`으로 목록을 확인할 수 있습니다.

- 비밀: `DATABASE_URL`, `BETTER_AUTH_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`, `VENICE_API_KEY`, `FIRSTPAY_PASS_KEY`, `TOSS_TEST_SECRET_KEY`(심사 전용), `TOSS_SECRET_KEY`(토스 실결제를 열 때와 그 주문의 조회·환불)
- 일반: `BETTER_AUTH_URL=https://areun.ai`, `BETTER_AUTH_TRUSTED_ORIGINS`(인증을 받을 다른 운영 주소), `DATABASE_POOL_MAX=5`(인스턴스당 연결 수), `DATABASE_IDLE_TIMEOUT`(선택, 쉬는 연결을 닫을 초, 기본 5), `STORAGE_DRIVER=supabase`, `SUPABASE_URL`, `SUPABASE_STORAGE_BUCKET=uploads`, `ENABLE_MOCK_PAYMENTS=false`, `VENICE_UTILITY_MODEL=deepseek-v4-flash`(2026-10 출시 때 GLM 5.3 Flash에서 바꿈. 값이 없으면 코드 기본값도 같다), `FIRSTPAY_MX_ID`(KPN 실 MID), `FIRSTPAY_ENV=product`, `FIRSTPAY_TEST_EMAILS`(KPN 개발계에만 적용), `TOSS_TEST_CLIENT_KEY`(심사 전용), `TOSS_CLIENT_KEY`(토스 실결제를 열 때), `NEXT_PUBLIC_COMPANY_NAME`·`_CEO`·`_REG_NO`·`_ADDRESS`(사업자등록증 기준)·`_PHONE`(대표전화)·`_EMAIL`(`support@areun.ai`, 마이페이지 고객센터·정책 문의처로도 쓴다)·`_ECOMMERCE_NO`(통신판매업 신고번호 `2026-서울마포-2775`. 없으면 하단·정책에서 그 칸을 숨긴다)
- 제작자 본인인증·성인 인증: `IDENTITY_PROVIDER=nice`, 비밀 `NICE_CLIENT_ID`·`NICE_CLIENT_SECRET`·`IDENTITY_HASH_SECRET`(`openssl rand -base64 32`, 한 번 정하면 바꾸지 않음), 운영은 고정 IP 중계 주소 `NICE_API_URL`(비밀)도. 설정이 없으면 첫 제작과 미인증자의 정산 신청, 새 성인 인증이 막힙니다. 운영 서버의 나가는 IP를 NICE에 등록하기 전에는 켜지 않습니다. 아래 '성인 인증(휴대폰 본인확인) 켜기' 참고
- 방문 분석 제외 설정은 서버 전용 민감 값으로 등록한다. `ANALYTICS_INTERNAL_IPS`에는 회사 공인 IP를, `ANALYTICS_INTERNAL_USER_IDS`에는 내부·테스트 회원 ID를 쉼표로 구분해 넣는다. 두 값 모두 비어 있으면 해당 추가 제외만 생략한다. 관리자는 설정과 무관하게 제외한다. 2026-12-18에는 관리자 두 계정이 함께 사용한 주소 한 개를 회사망으로 추정했다. 회사 IP가 바뀌면 주소를 갱신하고 새 배포로 승격한 뒤 확인한다. 과거 로그인 세션이 사라져도 제외할 계정은 회원 ID 목록에 유지한다.
- 마케팅 일 집계: 비밀 `MARKETING_FEED_SECRET`(`openssl rand -base64 32`). 사내 마케팅 판(AX)이 `GET /api/marketing/daily?from=&to=`를 `Authorization: Bearer <값>`으로 하루 한 번 부릅니다. 날짜(한국 시간) × 유입 코드(`?ref=<코드>`로 들어와 가입한 계정의 `user.signup_ref`)의 숫자(가입·3일 활성·7일 잔존·첫 결제·결제액·파운딩 선정·첫 작품을 공개한 제작자·둘째 작품을 공개한 제작자·첫 공개 지원금 작품·추천인 등록)만 내고 사람 단위 정보는 내지 않습니다(`src/lib/marketing-feed.ts`). 값이 없으면 닫혀 있습니다(401). 같은 값을 AX 서버의 `AREUN_MKT_SECRET`에, 주소 `https://areun.ai/api/marketing/daily`를 `AREUN_MKT_URL`에 넣습니다
- 사내 업무 플랫폼(AX) 데이터 읽기: 비밀 `AX_SYNC_SECRET`(`openssl rand -hex 32`, 영문·숫자·`_`·`-` 16~128자). AX 서버가 `POST /api/internal/ax/data`를 `Authorization: Bearer <값>`으로 10분마다 불러 업무 표의 사본을 만듭니다(읽기 전용). 값이 없으면 닫혀 있습니다(401). 0038 적용 후 사용할 수 있습니다. 내보내는 표와 칸은 `src/lib/ax-export/tables.ts`의 허용 목록이 정하고, 대화 본문·프롬프트·메모·결제 키·토큰은 나가지 않습니다. 쿠폰 코드와 계정 식별자는 기본 목록에 포함됩니다. 새 표와 칸은 명시적으로 허용해야 합니다. 개인정보 칸(이름·메일·생일 등)은 `AX_SYNC_PERSONAL=on`일 때만 나갑니다(처리 근거를 확인하기 전에는 넣지 않습니다). 같은 값을 AX 서버의 `AREUN_DATA_SECRET`에, 주소 `https://areun.ai`를 `AREUN_DATA_URL`에 넣습니다. 이어 읽기의 안전 경계가 `pg_stat_activity`를 보므로 DB 접속 역할에 `pg_read_all_stats`가 있어야 합니다(없으면 502 `read_failed`, 로그에 `ax_read_horizon_unavailable`). 접근 기록은 `ax_read_log`에 이름과 줄 수만 남고 2년 뒤 지웁니다
- 개발자 노트 디스코드 게시: 비밀 `DISCORD_DEV_NOTES_WEBHOOK_URL`. 아른 디스코드 '개발자-노트' 포럼 채널의 웹후크 주소(채널 편집 → 연동 → 웹후크 → 새 웹후크 → 웹후크 URL 복사)를 `pbpaste | vercel env add DISCORD_DEV_NOTES_WEBHOOK_URL production --force --sensitive --yes`로 넣습니다. 주소에 토큰이 들어 있으니 저장소·채팅·로그에 남기지 않습니다. 값이 있으면 `/admin/dev-notes`에서 노트를 처음 공개로 저장할 때 그 포럼에 글을 한 번 올립니다(`src/lib/dev-notes/discord.ts`). 값이 없으면 올리지 않고 저장 뒤 경고만 띄우며, 값을 넣고 다시 배포한 뒤 그 노트를 다시 저장하면 올라갑니다. 마이그레이션 0026 전에 공개된 노트는 올리지 않습니다
- 광고 전환 추적(Meta 픽셀·Google 태그): `NEXT_PUBLIC_META_PIXEL_ID`(Meta 픽셀 ID, 숫자), `NEXT_PUBLIC_GOOGLE_ADS_ID`(Google Ads 전환 ID, `AW-숫자`), 전환 액션별 라벨 `NEXT_PUBLIC_GOOGLE_ADS_SIGNUP_LABEL`·`NEXT_PUBLIC_GOOGLE_ADS_FIRST_CHAT_LABEL`·`NEXT_PUBLIC_GOOGLE_ADS_PURCHASE_LABEL`. 비밀값이 아니고 빌드 때 번들에 들어가므로, 넣거나 바꾼 뒤 다시 빌드해 승격합니다. 값이 없거나 형식이 틀린 매체는 스크립트를 넣지 않습니다. 아래 '광고 전환 추적 켜기' 참고
- 선택(나중에): `RESEND_API_KEY`·`MAIL_FROM`(메일), `GOOGLE_CLIENT_ID`·`GOOGLE_CLIENT_SECRET`, `NEXT_PUBLIC_SUPPORT_EMAIL`(고객센터만 다른 주소로 둘 때)
- KPN 심사 기간(실 MID 발급 전)에는 개발계 테스트 값(`FIRSTPAY_MX_ID=testcorp`, 개발자센터 공개 passKey, `FIRSTPAY_ENV` 비움)과 `FIRSTPAY_TEST_EMAILS`(심사용 TEST 계정)를 넣으면 그 계정과 관리자만 KPN 결제창을 볼 수 있고 실제로 청구되지 않습니다. 실 MID를 받으면 값을 바꾸고 `FIRSTPAY_ENV=product`로 둡니다. 카드사 심사는 사이트 하단 사업자 정보(상호·대표자·사업자등록번호·주소·유선 대표전화)도 확인하므로 `NEXT_PUBLIC_COMPANY_*`를 함께 채웁니다(빌드 때 들어가므로 다시 배포). 하단에는 전자상거래법이 요구하는 호스팅서비스 제공자 상호(시행령 제11조의4, `company.ts` 상수 `Vercel Inc.`)도 함께 나옵니다. 공정위 사업자정보 공개페이지 링크(시행규칙 제7조 제2항)는 대표자 개인 정보가 보여 2026-11-02에 뺐습니다.

### 토스페이먼츠 일반결제 심사

1. 기존 KPN 운영 설정은 유지합니다. 토스 개발자센터의 **테스트** 탭에서 기본 결제 MID `areunzwr5n`의 **API 개별 연동 키**를 선택합니다. 서버에 `TOSS_TEST_CLIENT_KEY`와 `TOSS_TEST_SECRET_KEY`를 한 쌍으로 설정합니다. 주문서형 키, 외화 상점 키, 라이브 키를 섞지 않습니다. 시크릿은 민감한 환경 변수로 등록하고 코드나 로그에 남기지 않습니다.
2. 서버가 심사 계정의 회원 ID와 소문자 이메일을 함께 대조합니다. 운영 계정의 해시만 `src/lib/toss-review.ts`에 두었습니다. 관리자나 같은 이메일로 재가입한 다른 회원에게는 심사 경로가 열리지 않습니다. 키가 없거나 형식이 잘못되면 심사 회원의 결제는 닫힙니다. KPN으로 넘어가지 않습니다.
3. 반영 후 일반 회원의 상점에서 KPN과 카드 등록이 유지되는지, 심사 회원에게만 테스트 안내와 토스 일반결제 창이 열리는지 확인합니다. 심사 회원은 크라운 충전(하루 5만 원 미만, 한국 시간)과 메모리+ 이용권만 테스트합니다. 빌링과 외화 결제는 대상에서 제외합니다. 관리자 → 설정은 키 형식만 확인합니다. 실제 서비스 개통 여부는 상점관리자 → 이용정보에서 확인합니다.
   - **성인 인증**: 토스로 받는 결제는 심사 회원과 일반 회원 모두 성인 인증(휴대폰 본인확인, 만 19세 이상, 1년 유효)을 마쳐야 합니다. 결제경로는 로그인 → 상점 → 상품 선택 → **성인 인증** → 동의 → 토스 결제창입니다. 인증 전에는 구매 확인 창에 결제 버튼 대신 '휴대폰으로 성인 인증하기'가 나오고, 화면을 거치지 않은 요청도 `createOrder`가 주문을 만들기 전에 거절합니다. 심사 회원에게만 보이는 단계가 아니므로 심사용으로 따로 켜거나 끄지 않습니다.
   - 심사 회원이 한 번 인증하면 1년 동안 인증 단계가 다시 나오지 않고 '성인 인증 완료'로 보입니다. 결제경로 캡처는 인증 전에 먼저 찍습니다. 한 사람의 명의는 한 계정에만 묶이므로 이미 다른 계정으로 인증한 사람의 휴대폰으로는 심사 회원을 인증할 수 없습니다. 본인확인 창을 열었다가 닫기만 하면 과금되지 않습니다.
4. 승인 응답이 불분명하면 같은 주문의 결제 내역 → 승인 결과 확인으로 조회합니다. 지급 전 중단된 주문은 매일 09시 작업에서도 5분 이상 지난 건을 최대 10건 확인합니다. 조회 결과가 맞지 않으면 대기로 남습니다. 이 경우 관리자 주문에서 `토스페이먼츠(심사 테스트)`와 결제 대기를 선택해 토스 개발자센터의 **테스트 결제내역**과 대조합니다. 재결제나 수동 지급을 먼저 하지 않습니다.
5. 심사 경로를 닫을 때는 클라이언트 키만 제거하고 미확인 승인·환불을 정리할 때까지 테스트 시크릿을 유지합니다. `toss` 주문의 결제·조회·환불은 별도 실키를 사용합니다. 일반 회원의 실결제는 [간편결제 켜기](#간편결제-켜기)를 따릅니다.

로컬 브라우저 검증은 격리 DB에 가상 회원을 만든 뒤 `TOSS_LOCAL_REVIEW_HASH`에 `회원ID:소문자이메일`의 UTF-8 SHA-256 소문자 16진수 값을 넣습니다. 프로덕션 빌드와 Vercel에서는 이 값을 무시합니다. 테스트 키 없이 실행하는 자동 검사는 `pnpm exec tsx --conditions=react-server --test src/lib/toss-approval.test.ts src/lib/order-refunds.test.ts`입니다.

값을 바꾼 뒤에는 다시 배포해야 반영됩니다([배포 절차](#배포-절차)의 '환경 변수를 바꾼 뒤').

### 간편결제 켜기

웹 단건 충전과 이용권 구매에 카카오페이·토스페이·네이버페이·페이코를 설정할 수 있습니다. KPN은 [간편결제 코드표](https://developers.firstpay.co.kr/ko/integration/reference/code-reference)에 따라 삼성페이·삼성월렛 머니·L페이·11페이도 각각 조회하고 설정합니다. 새 수단은 기본으로 꺼져 있습니다. KPN은 계약 조회에서 사용 가능으로 확인된 수단만 열 수 있습니다. 앱 결제와 KPN 자동 충전은 그대로 유지합니다.

| 정하는 것 | 위치 | 바꾸면 |
| --- | --- | --- |
| 토스 실결제 키 `TOSS_CLIENT_KEY`(`live_ck_`), `TOSS_SECRET_KEY`(`live_sk_`) | Vercel 환경 변수 | 그 뒤에 만든 운영 빌드부터 적용 |
| 수단마다 끔 / 관리자만 / 모든 회원 | 관리자 → 설정 → 웹 결제수단 | 다음 결제부터 바로 적용 |

두 가지가 모두 맞아야 구매 창에 보입니다. 키만 넣으면 아무것도 열리지 않습니다. 이 기능이 없는 이전 코드는 `TOSS_CLIENT_KEY`를 읽지 않고, `TOSS_SECRET_KEY`는 결제사가 `toss`인 주문을 환불할 때만 읽습니다. 그래서 키는 이 기능을 배포하기 전에 미리 넣어도 됩니다. 같은 수단을 두 결제사에 모두 열면 토스로 받고, 토스 한도에 걸리는 금액과 성인 인증을 하지 않은 회원의 결제는 KPN으로 받습니다. 토스로만 연 수단은 성인 인증을 마쳐야 결제할 수 있습니다. KPN 운영계 실결제(`FIRSTPAY_ENV=product`)가 켜져 있어야 합니다. KPN 없이 토스만 쓰는 구성은 지원하지 않습니다.

**켜는 순서**

1. **개통 확인**: 토스는 상점관리자 → 이용정보에서 기본 결제 상점의 카카오페이·토스페이가 사용 가능인지 봅니다. KPN은 관리자 → 설정 → 웹 결제수단의 **KPN 계약 수단 확인**을 누릅니다. 결제 없이 조회만 합니다. 계약되지 않은 KPN 수단은 서버가 열어 주지 않습니다. 토스는 계약 수단을 조회하는 연동이 없어 화면에서 막지 못합니다.
2. **개인정보처리방침**: 토스페이먼츠에 맡기는 일이 '심사 계정의 테스트'로 적혀 있습니다. 실결제를 열기 전에 실제 결제 처리로 고친 문서를 먼저 반영합니다.
3. **라이브 키 넣기**: 이 기능을 `main`에 병합하기 **전에** 넣습니다. Vercel이 병합 커밋을 빌드할 때 키가 함께 들어가 배포 한 번으로 끝납니다. 토스 개발자센터의 라이브 탭에서 기본 결제 상점의 **API 개별 연동 키** 한 쌍을 복사합니다. 주문서형(위젯) 키나 다른 상점 키를 섞지 않습니다. 하나씩 복사하고 아래를 실행합니다.

   ```bash
   pbpaste | vercel env add TOSS_CLIENT_KEY production --force --sensitive --yes
   ```

   ```bash
   pbpaste | vercel env add TOSS_SECRET_KEY production --force --sensitive --yes
   ```

   `vercel env ls production`에 두 이름이 보이면 됩니다. 민감 값이라 다시 읽을 수 없으므로 형식이 맞는지는 다음 단계의 설정 화면에서 봅니다. 심사용 `TOSS_TEST_CLIENT_KEY`·`TOSS_TEST_SECRET_KEY`는 그대로 둡니다. 심사 계정은 라이브 키가 있어도 테스트 키만 씁니다.
4. **배포**: `main`에 병합하고 [운영 반영 워크플로](#운영-반영-워크플로-기본)를 돌립니다. 관리자 → 설정 → 웹 결제수단에 '토스 라이브 키 설정됨'이 보이고 모든 수단이 **끔**인지 확인합니다. '없음'이면 이 빌드에 키가 하나라도 빠진 것이고, '형식이 달라요'면 위젯 키나 다른 종류의 키를 넣은 것입니다. 구매 창은 이전과 같아야 합니다. 키를 병합 뒤에 넣었거나 잘못 넣어 고쳤다면 이미 만들어진 빌드에는 들어가지 않으므로 [배포 절차](#배포-절차)의 '환경 변수를 바꾼 뒤'대로 다시 빌드해 승격합니다.
5. **관리자만으로 열기**: 토스 카카오페이·토스페이를 **관리자만**으로 엽니다. 심사 계정에는 테스트 결제로, 관리자 계정에는 **실제 결제**로 보입니다.
   - 심사 계정(청구 없음)으로 결제와 관리자 환불을 먼저 해 보고 토스 개발자센터의 테스트 결제내역과 대조합니다. 페이코는 토스 테스트 환경을 지원하지 않습니다.
   - 관리자 계정(실제 청구)으로 수단마다 1,000원을 결제합니다. PC, iPhone Safari, Android Chrome에서 결제 앱을 거쳐 돌아오는지 봅니다. 크라운 지급, 관리자 → 주문의 결제사와 결제수단, 토스 거래내역이 맞는지 확인한 뒤 **환불 관리**로 전액 환불합니다.
6. **모든 회원에게 열기**: 한 수단씩 엽니다. 첫날은 같은 화면의 **최근 30일 결제수단별 결과**에서 시작·승인·취소·실패와 미완료 건수를 보고, `vercel logs`에서 `[toss:return]`·`[toss:reconcile]`을 찾습니다.
7. KPN 간편결제는 계약 확인이 끝나면 5번의 관리자 결제와 6번을 그대로 합니다. KPN 개발계에서도 간편결제 머니는 실제로 출금되므로 개발계에서는 열리지 않습니다.

**끄고 되돌리기**

- 문제가 생기면 관리자 → 설정에서 그 수단을 **끔**으로 바꿉니다. 배포하지 않아도 다음 결제부터 사라집니다. 이미 결제창을 연 주문은 끝까지 처리합니다.
- `TOSS_SECRET_KEY`는 지우지 않습니다. 끈 뒤에도 미확인 승인 조회와 지난 주문의 환불에 씁니다. 토스를 완전히 닫을 때는 `TOSS_CLIENT_KEY`만 지웁니다.
- 이 기능 이전 배포로 되돌릴 때는 먼저 전부 끄고 30분 뒤에 되돌립니다. 이전 코드는 확인 중인 토스 실결제 주문을 자동으로 정리하지 않습니다.
- 주문은 만들 때의 결제사로 승인·조회·환불합니다. 결제수단을 바꾼 뒤에도 옛 KPN 주문은 KPN으로 환불하므로 KPN 키도 계속 둡니다.

**알아 둘 것**

- 토스로 결제하려면 성인 인증을 먼저 해야 합니다. 성인 콘텐츠를 숨기는 중(관리자 설정 '성인 콘텐츠 노출' 끔)에도 토스 수단이 열린 회원은 구매 확인 창에서 인증할 수 있습니다. 대화방의 충전 창에서는 쓰던 글을 잃지 않도록 상점을 새 탭으로 열어 인증하게 합니다. 본인확인(`IDENTITY_PROVIDER`)이 꺼지면 인증하지 않은 회원은 토스로 결제할 수 없습니다. 본인확인은 인증 1건마다 과금됩니다. 새 수단을 모든 회원에게 열기 전에 청소년 보호 정책의 '성인 인증' 조항(지금은 '설정 > 세이프티 필터에서' 인증한다고 적혀 있음)에 결제할 때도 인증한다는 내용을 더합니다.
- 토스는 크라운 충전을 회원당 하루(한국 시간) 5만 원 **미만**까지 받습니다. 50,000원 상품은 토스로 결제할 수 없고, 30,000원 상품은 하루 한 번입니다. 구매 창이 결제 전에 이유를 보여 주고, 서버가 주문 생성과 승인 직전에 다시 확인합니다. 이용권은 이 합계에 넣지 않습니다. 충전 2배 쿠폰은 결제 금액을 깎지 않으므로 받는 크라운이 아니라 상품 가격으로 셉니다.
- 결제창에서 돌아온 결제는 로그인 없이 승인합니다. 휴대폰에서 결제 앱을 거치면 처음과 다른 브라우저로 돌아올 수 있기 때문입니다. 결과는 주문한 회원에게만 보여 줍니다.
- 카카오톡·인스타그램 등 앱 안 브라우저에서는 결제 앱으로 넘어가지 않을 수 있어 외부 브라우저를 안내합니다.
- 토스는 카드사마다 심사가 끝나야 그 카드로 결제됩니다. 간편결제에 등록한 카드도 마찬가지일 수 있습니다. 거절되면 결제사가 알려 준 이유와 함께 다른 카드나 결제수단을 안내하고, 주문은 닫혀 바로 다시 결제할 수 있습니다. 카드사 심사 상태는 상점관리자에서 봅니다.
- 구매 창은 선택한 결제수단과 금액에 맞춰 카드 결제사를 안내합니다. 토스 카드가 열려 있어도 충전 한도를 넘으면 KPN 카드를 안내합니다. 확인한 결제사가 주문 직전에 바뀌면 주문을 만들지 않고 다시 확인하도록 안내합니다. 한도로 선택할 수 없는 수단에는 자물쇠를 표시하며, 오늘 선택 가능한 충전 상품 중 가장 큰 금액과 카드 사용 가능 여부를 알려 줍니다.
- 카카오페이와 토스페이는 한글 이름과 공식 이미지를 함께 표시합니다. `public/images/payments/`의 원본은 [카카오페이 결제수단 가이드](https://partner.kakaopay.com/partner/online/guide/payment-method)의 노란 확장형 로고(`payment_icon_yellow_medium.png`)와 [토스페이 연동가이드](https://docs-pay.toss.im/)의 [로고 모음](https://static.toss.im/pay-docs/tosspay-logo.zip)에 있는 `Toss-Symbol.png`입니다. 교체할 때는 원본 색과 비율을 유지하고 두 테마에서 확인합니다. 네이버페이와 페이코는 이름만 표시합니다.
- 간편결제 머니 결제의 현금영수증 발급 주체와 카드사·간편결제사의 업종 심사는 결제사에 확인합니다.

자동 검사는 `pnpm exec tsx --conditions=react-server --test src/components/store/payment-options.test.ts src/lib/toss-approval.test.ts src/lib/firstpay.test.ts src/lib/pay-methods.test.ts src/lib/pay-fail.test.ts src/lib/order-refunds.test.ts src/lib/charge-gift-choice.test.ts`입니다. 결제사와 통신하지 않으므로 5번을 대신하지 못합니다.

### 광고 전환 추적 켜기

Meta(인스타그램·페이스북)와 Google Ads(유튜브)가 가입·결제 기준으로 최적화할 수 있게 브라우저에서 전환을 보냅니다(`src/lib/ads/`). 환경 변수가 없으면 아무 스크립트도 넣지 않습니다.

**2026-12-21 운영에서 켰습니다.** Meta 데이터 세트 'areun.ai 웹'(ID `1735946801572105`), Google Ads 전환 ID `AW-18642302464`와 전환 액션 '아른 가입 완료'·'아른 첫 대화'·'아른 결제 완료'를 만들어 환경 변수 5개에 넣었습니다. 끄려면 `NEXT_PUBLIC_META_PIXEL_ID`·`NEXT_PUBLIC_GOOGLE_ADS_ID`를 지우고 '환경 변수를 바꾼 뒤' 절차로 다시 빌드해 승격합니다. 2026-12-21 기준 두 매체의 광고 캠페인(Meta 트래픽 목표, Google 디맨드젠 클릭수 최대화)은 전환으로 입찰하지 않아 전환은 보고에만 쓰입니다. 전환으로 최적화하려면 전환이 쌓인 뒤 Meta는 판매·리드 목표의 새 캠페인, Google은 전환 기반 입찰로 바꿉니다.

1. 개인정보처리방침·쿠키 정책·설정 > 방문 분석 설명은 2026-12-21 시행본에 광고 효과 측정을 반영했습니다([약관에 적은 운영 기한](#약관에-적은-운영-기한)의 '광고 효과 측정 개정'). 보내는 이벤트나 값, 쓰는 사업자를 바꿀 때는 그 문서를 먼저 고칩니다.
2. Meta 이벤트 관리자(광고 계정 1483626619822268)에서 데이터 세트(픽셀)를 만들고 ID를 `NEXT_PUBLIC_META_PIXEL_ID`에 넣습니다. 설치 방법은 '직접 코드 설치'를 고르되 코드는 붙이지 않습니다. 문서에 적은 것 말고는 보내지 않도록 아래를 끈 채로 둡니다. 데이터 세트를 만들면 Meta 비즈니스 도구 약관에 동의하게 됩니다.
   - **자동 고급 매칭**(켜면 픽셀이 폼의 이메일·전화번호를 해시해 보냅니다)
   - 만들기 창의 'Meta를 통해 전환 API에 연결'(포트폴리오의 모든 데이터 세트를 서버 측 전송에 연결합니다)
   - 연결 마법사의 '자동 이벤트'와 설정 > Meta 픽셀 설정의 '상세한 페이지 및 제품 정보를 자동으로 포함'(AI가 페이지 정보·가격 등을 찾아 더 보냅니다)
   - 설정 > 트래픽 권한의 허용 리스트에는 `areun.ai`·`drip-chat.vercel.app`만 넣었습니다. 다른 주소(로컬·미리보기)에서 보낸 이벤트는 Meta가 받지 않으므로, 로컬 확인은 가짜 ID로 브라우저 요청만 봅니다.
3. Google Ads(617-127-8703) → 목표 → 전환 → 새 전환 액션(웹사이트, 코드를 사용하여 수동으로)으로 가입 완료·첫 대화·구매 세 개를 만듭니다. 첫 대화는 맞는 카테고리가 없어 '리드 양식 제출'로 만들었고, 첫 화면의 '전화 통화에서 발생한 전환'은 해제했습니다. 구매는 '전환별로 서로 다른 가치 사용'·횟수 '매회', 가입·첫 대화는 '모든 전환에서 동일한 가치 사용'(1원)·횟수 '1회'로 둡니다. 태그 설정의 `AW-숫자`를 `NEXT_PUBLIC_GOOGLE_ADS_ID`에, 각 이벤트 스니펫의 `send_to` 값에서 `/` 뒤 라벨을 세 라벨 변수에 넣습니다. **향상된 전환은 켜지 않습니다.** 마법사 마지막 화면의 '향상된 전환 사용'이 기본으로 체크돼 있으니 해제한 뒤 완료합니다.
4. 값은 `vercel env add <이름> production`으로 넣고(민감 값이 아닙니다), '환경 변수를 바꾼 뒤' 절차로 다시 빌드해 승격합니다.
5. 반영 뒤 광고 링크로 들어가 Meta 이벤트 관리자의 '이벤트 테스트'와 Google 태그 어시스턴트에서 페이지 조회가 잡히는지 봅니다. 가입 완료·첫 대화·결제 완료는 새 계정으로 한 번씩 해 봅니다.

보내는 것과 보내지 않는 것:

| 이벤트 | Meta | Google Ads | 함께 보내는 값 |
| --- | --- | --- | --- |
| 페이지 조회 | `PageView` | `page_view` | 페이지 주소 |
| 가입 완료(이메일·간편 가입) | `CompleteRegistration` | 가입 라벨 전환 | 무작위 이벤트 ID |
| 첫 대화(계정의 첫 메시지를 서버가 받았을 때) | 맞춤 이벤트 `FirstChat` | 첫 대화 라벨 전환 | 무작위 이벤트 ID |
| 결제 완료(결제 결과 화면, 실결제만) | `Purchase` | 구매 라벨 전환 | 금액, 통화 `KRW`, 주문번호 |

- 이메일·전화번호·이름·회원 ID는 보내지 않습니다. 두 매체의 스크립트는 접속 IP·브라우저 정보와 자체 쿠키(`_fbp`·`_fbc`, `_gcl_*`)를 함께 처리합니다.
- 방문 분석을 끈 브라우저에는 스크립트를 넣지 않습니다. 쓰다가 끄면 전송을 멈추고 위 쿠키를 지웁니다.
- 성인 인증·본인확인, 카드 등록, 로그인·가입·비밀번호 재설정, 설정, 정산, 관리자·피드백 화면(`AD_BLOCKED_PREFIXES`)에서는 스크립트를 넣지 않고 이벤트도 보내지 않습니다. 가입 화면에서 생긴 가입 완료는 다음 화면에서 보냅니다. 다른 화면에서 이미 넣은 스크립트는 화면 이동으로 이 화면들에 들어와도 메모리에 남지만, 자동 수집(Meta `autoConfig`·주소 변경 자동 조회)을 꺼 두어 앱이 부를 때만 전송합니다.
- Meta 픽셀은 이벤트마다 페이지 주소 전체를 함께 보내고, Google 태그도 처음 들어갈 때 그 주소 전체로 조회를 한 번 스스로 보냅니다(그 뒤 앱이 보내는 조회·전환에는 경로와 캠페인·Google 클릭 값만 넣습니다. 그래서 스크립트가 처음 들어가는 화면은 Google 조회가 두 번 잡힙니다). 그래서 쿼리에 아는 값(화면 구분·캠페인·클릭 ID·`ref`·주문번호) 말고 다른 것이 있는 주소(검색어, 토큰, 토스 결제 키)에서는 스크립트를 넣지 않고 보내지도 않습니다. 토스 결제 결과 화면은 승인이 끝난 뒤 주소를 주문번호만 남긴 것으로 바꾸고 보냅니다. **새 매체가 랜딩 주소에 붙이는 클릭 값이 생기면 `src/lib/ads/shared.ts`의 `AD_CLICK_KEY`에 더합니다.** 빠지면 그 랜딩에서 스크립트를 넣지 않습니다.
- 대화 화면에서는 페이지 조회를 보내지 않고 첫 대화만 보냅니다. 화면 이동마다 조회를 한 번씩 보내려고 Meta 픽셀의 `allowDuplicatePageViews`를 켜 두었습니다(끄면 픽셀이 한 문서에서 첫 조회만 보냅니다).
- 막은 화면은 응답 헤더 `Referrer-Policy: strict-origin`으로 내려보냅니다(`next.config.ts`). 그 화면에서 다른 화면으로 넘어가도 토큰이 붙은 주소가 이전 주소로 남지 않습니다.
- Google은 전환 측정에만 쓰고 맞춤형 광고(리마케팅 목록)에는 쓰지 않도록 `ad_personalization`을 거부로 보냅니다.
- 테스트·심사 결제(`toss_test` 등), 자동 충전, 앱 결제는 결제 완료로 보내지 않습니다. 자동 충전처럼 브라우저가 없는 결제와 광고 차단기를 쓰는 브라우저의 전환은 서버 측 전환 API를 붙여야 잡힙니다(미구현).


일반 이메일·간편 가입과 가입 축하 1,000크라운은 메일 발송 설정과 독립적입니다. 가입 보상이 켜져 있으면 계정 생성 직후 지급합니다. `RESEND_API_KEY`·인증된 발신 도메인의 `MAIL_FROM`은 비밀번호 재설정, 설정 화면의 주소 인증, 클로즈베타 제작자의 신청 주소 수령 링크에 사용합니다. 발송을 설정한 환경에서 출석·룰렛·쿠폰·친구 초대 보상은 기존대로 가입 주소 인증을 확인합니다.

제작자에게 안내할 주소는 `https://areun.ai/beta/creator`입니다. 선정 신청 주소와 계정의 인증 주소가 일치하면 자동 지급됩니다. 다른 주소로 가입한 제작자는 수령 페이지에서 신청 주소로 메일을 요청하고, 요청한 계정으로 링크를 열어 수령을 확정합니다. 관리자는 신청자에게 주소를 확인한 뒤 `/admin/grants`에서 미지급 건을 정정할 수 있습니다.

`BETTER_AUTH_URL`은 운영 주소(인증 콜백·메일 링크 기준)입니다. 도메인을 바꾸면 이 값도 바꾸고 다시 배포합니다.

Google·카카오·Apple 간편 로그인은 [간편 로그인 운영](./SOCIAL_LOGIN.md)의 공식계정·콜백·동의 권한 조건을 먼저 확인한다. 제공자별 필수 환경 변수가 모두 있을 때만 버튼을 표시한다. Google은 `GOOGLE_CLIENT_ID`·`GOOGLE_CLIENT_SECRET`, 카카오는 `KAKAO_CLIENT_ID`·`KAKAO_CLIENT_SECRET`, Apple은 `APPLE_CLIENT_ID`·`APPLE_TEAM_ID`·`APPLE_KEY_ID`·`APPLE_PRIVATE_KEY`를 사용한다. 모바일 카카오톡 간편로그인에는 같은 앱의 공개 JavaScript 키를 `NEXT_PUBLIC_KAKAO_JAVASCRIPT_KEY`로 추가하고 다시 빌드한다. 이 키가 없으면 카카오계정 웹 로그인을 사용한다. secret·private key는 사용자가 Production 민감 값으로 직접 넣는다. Supabase Auth 설정·DB 마이그레이션은 필요하지 않다.

## 도메인 (areun.ai, 2026-10-29 연결)

등록·DNS는 Cloudflare, 웹 서비스와 TLS 인증서는 Vercel이 관리합니다. Cloudflare 네임서버를 유지하고 아래 웹 레코드를 **DNS 전용**(프록시 끔), TTL 자동으로 둡니다. 대상은 연결할 때 Vercel 프로젝트 Domains 화면이 안내한 값이며, 바꿀 때는 그 화면의 최신 값을 따릅니다([Vercel 공식 문서](https://vercel.com/docs/domains/working-with-domains/add-a-domain)). 메일 레코드는 [메일 (areun.ai)](#메일-areunai)에 따로 있습니다.

| Cloudflare 형식 | 이름 | 대상 | Vercel 연결 |
| --- | --- | --- | --- |
| CNAME | `@` | `f92b8529e779f9e2.vercel-dns-016.com` | `areun.ai` → Production |
| CNAME | `www` | `f92b8529e779f9e2.vercel-dns-016.com` | `www.areun.ai` → `areun.ai`, 308 영구 이동 |

앱 인증은 Supabase Auth가 아니라 Better Auth라서 도메인을 바꿀 때 Supabase Site URL·리디렉션 주소·DB 변경은 필요 없습니다. `BETTER_AUTH_URL`은 기본 주소로 두고, `BETTER_AUTH_TRUSTED_ORIGINS`에는 기본 주소와 기존 운영 주소를 넣습니다(2026-10-29 연결 때 두 개로 설정). 로그인 쿠키는 도메인마다 따로라 다른 주소로 옮기면 다시 로그인해야 합니다. 간편 로그인 콜백 주소는 [간편 로그인 운영](./SOCIAL_LOGIN.md)에 기본 주소 기준으로 적혀 있습니다.

기존 `drip-chat.vercel.app`은 계속 같은 운영 배포를 제공합니다. `.github/workflows/deploy.yml`은 이 주소(`PRODUCTION_DOMAIN`)로 배포 ID와 다섯 경로의 200 응답을 확인하므로, 워크플로를 바꾸기 전에는 기존 주소를 리디렉션으로 바꾸지 않습니다. 워크플로는 `areun.ai`를 확인하지 않으므로, 승격 뒤 `areun.ai`도 같은 배포를 가리키는지와 `/`·`/login`·`/signup`·`/today`·`/api/auth/get-session`의 200 응답을 따로 확인합니다.

확인: `cf dns records list -z areun.ai`(두 CNAME의 대상·`proxied: false`), `curl -sI https://www.areun.ai`(308 → `https://areun.ai/`), `vercel api /v4/aliases/areun.ai`(지금 운영 배포).

## 배포 설정 파일

- `vercel.json`: `framework: "nextjs"`를 명시합니다. CLI로 만든 프로젝트는 프리셋이 `Other`로 잡혀 정적 `public` 폴더만 배포될 수 있습니다. `git.deploymentEnabled`는 Git 연동 배포를 `main`에서만 만듭니다(`**`는 `ps/feat/...`처럼 `/`가 든 브랜치까지 막고, 여러 규칙이 맞으면 하나라도 `true`인 쪽이 이깁니다). CLI 배포에는 영향이 없습니다.
- `.vercelignore`: CLI 배포 때 `.env*`(로컬 비밀값·localhost 주소), `.data`(로컬 DB), 빌드 산출물을 올리지 않습니다. `.env.local`이 올라가면 Vercel에 없는 값(예: `BETTER_AUTH_URL=http://localhost:3000`)이 빌드에 섞입니다.
- 설치: Vercel 빌드는 lockfile을 보고 `pnpm install`을 돌려 devDependencies까지 설치합니다(프로젝트에 `NODE_ENV=production`이 없을 때). 빌드에만 쓰는 Tailwind(`tailwindcss`·`@tailwindcss/turbopack`), `shadcn`(`globals.css`가 불러오는 `shadcn/tailwind.css`), TypeScript가 devDependencies에 있으므로 Vercel 환경 변수에 `NODE_ENV`를 넣거나 설치 명령을 `pnpm install --prod`로 바꾸지 않습니다. 이 패키지들은 서버 추적(nft)에 들어가지 않습니다.

## 의존성 보안 경고 (`pnpm audit`)

2026-10-27 기준 `pnpm audit`·`pnpm audit --prod` 모두 0건입니다. 하위 의존성 경고는 먼저 상위 패키지를 범위 안에서 올려 없애고, 그래도 남는 것만 `package.json`의 `pnpm.overrides`로 막습니다. override는 아래 제거 조건이 되면 지우고 `pnpm install`·`pnpm audit`으로 다시 확인합니다.

| override | 막는 것 | 제거 조건 |
| --- | --- | --- |
| `"undici": ">=7.30.1 <8"` | undici 7.30.0 권고 3건. `@ai-sdk/provider-utils`(`^7.29.0`)·`shadcn`·`@shadcn/registry`(`^7.29.1`)·`@dotenvx/dotenvx`(`^7.11.0`)가 아직 7.30.0을 허용합니다 | 네 패키지의 undici 하한이 모두 7.30.1 이상이 될 때 |
| `"drizzle-kit@0.31>@esbuild-kit/esm-loader": "-"` | drizzle-kit 0.31이 선언만 하고 코드에서 쓰지 않는(지원 종료된) `@esbuild-kit/esm-loader`를 빼서, 그 아래 esbuild 0.18.20 권고([GHSA-67mh-4wv8-2f99](https://github.com/advisories/GHSA-67mh-4wv8-2f99))를 없앱니다. drizzle-kit은 자기 esbuild 0.25로 설정·스키마를 읽습니다 | drizzle-kit을 0.31 밖(1.0 등)으로 올리면 이 override는 더 적용되지 않으니 그때 지웁니다. 0.31 패치가 `@esbuild-kit`을 쓰기 시작하면(`grep -rl esbuild-kit node_modules/drizzle-kit`에 `package.json` 말고 다른 파일이 나오면) 바로 지웁니다. CI 마이그레이션 리허설이 drizzle-kit을 실행하므로 깨지면 거기서 드러납니다 |

## CI (GitHub Actions)

`.github/workflows/ci.yml`이 PR과 `main` 푸시마다 세 작업을 돌립니다. 운영 DB 마이그레이션과 승격은 하지 않습니다. 그 일은 손으로 실행하는 `운영 반영` 워크플로가 맡습니다(아래 배포 절차).

- **린트·타입·테스트·빌드**: `pnpm install --frozen-lockfile` 후 `pnpm lint`·`pnpm typecheck`·`pnpm test`·`pnpm build`·`pnpm verify:styles --local`. Node.js 24(Vercel 프로젝트와 같음), pnpm은 `package.json`의 `packageManager` 버전입니다. 빌드는 DB 없이 돌고, Better Auth 비밀값은 CI 전용 자리값입니다.
- **마이그레이션 리허설 (Postgres 17)**: 운영 Supabase와 같은 메이저 버전의 빈 DB에서 확인합니다.
  - `src/db/schema.ts`와 `drizzle/`이 맞는지(`drizzle-kit generate`가 "No schema changes"여야 함). 스키마만 바꾸고 `pnpm db:generate`를 빠뜨리면 실패합니다. 컬럼 이름 변경처럼 drizzle-kit이 물어봐야 하는 변경도 여기서 실패하니 로컬에서 생성해 커밋합니다.
  - `drizzle-kit check`로 스냅숏 충돌 확인. 두 브랜치가 같은 번호(예: `0007`)를 따로 만들면 실패하니, 나중에 병합하는 쪽이 번호를 다시 만듭니다.
  - `pnpm db:migrate`로 `0000`부터 적용하고, 한 번 더 실행해 바뀌는 것이 없는지와 적용 기록 수가 `drizzle/meta/_journal.json` 항목 수와 같은지 확인합니다.
  - `pnpm mobile:postgres`는 별도 로컬 컨테이너에서 구버전 데이터 이행과 차감·비용·발송 경합을 시험합니다.
- **모바일 계약·검사**에서 공유 계약, 앱 타입·린트·단위 시험, Expo 설정과 양 플랫폼 번들을 확인합니다. 배포 워크플로도 이 결과를 확인합니다.

모바일 개발은 [격리된 로컬 서버](MOBILE_IMPLEMENTATION.md)에서만 실행합니다. Vercel의 STAGED 빌드는 모바일 시험 환경으로 사용하지 않습니다. [Mac에서 직접 빌드 및 서명](../scripts/mobile/release.md)과 스토어 업로드는 웹 배포와 별도로 실행합니다.

### main 브랜치 보호

저장소 설정의 `main` 브랜치 보호(비공개 저장소라 GitHub Pro 필요)가 기존 웹 검사와 Postgres 17 검사를 필수로 겁니다.

- 기존 브랜치 보호는 두 검사를 요구합니다. 모바일 반영 시에는 모바일 계약·검사까지 통과한 뒤 병합합니다. 같은 이름이라도 다른 앱이 보낸 결과는 인정하지 않습니다.
- PR이 최신 `main`을 포함해야 병합됩니다(엄격 모드). 다른 PR이 먼저 병합돼 뒤처지면(`BEHIND`) `main`을 받아 다시 푸시하고 CI를 다시 통과시킵니다. 같은 번호 마이그레이션 충돌은 이때 `drizzle-kit check`로 드러납니다.
- 강제 푸시와 브랜치 삭제는 관리자를 포함해 모두 막혀 있습니다.
- 관리자(저장소 소유자)만 검사를 건너뛰고 병합하거나 `main`에 직접 푸시할 수 있습니다(`enforce_admins` 꺼짐). 긴급할 때만 쓰고, 에이전트는 `gh pr merge --admin`을 쓰지 않습니다.

## 배포 절차

운영 반영은 GitHub Actions의 `운영 반영` 워크플로(`.github/workflows/deploy.yml`)로 합니다. Vercel Git 연동이 `main` 커밋마다 운영 빌드를 만들어 **대기(Staged)** 상태로 둡니다(운영 도메인 자동 연결 끔). 사용자가 이 워크플로를 실행해야 운영 DB 마이그레이션과 승격(promote)이 이뤄지므로, `dry_run=true`를 제외한 워크플로 실행이 운영 반영 승인입니다. 아래 [운영 반영 설정](#운영-반영-설정-한-번)을 마치기 전이나 워크플로를 쓸 수 없을 때는 [CLI 배포](#cli-배포-긴급용)로 배포합니다.

### 운영 반영 워크플로 (기본)

1. PR을 `main`에 병합합니다(필수 검사 통과). Vercel이 그 커밋으로 운영 빌드를 만들어 대기시키고, 운영 주소는 아직 이전 배포를 가리킵니다.
2. GitHub → Actions → **운영 반영** → Run workflow(브랜치 `main`)를 누릅니다. 터미널에서는 `gh workflow run deploy.yml --ref main`입니다. `-f dry_run=true`는 확인만 하고, `-f sha=<main 커밋>`은 그 커밋을 반영합니다. 에이전트는 사용자가 운영 반영을 요청했을 때만 실행합니다.
3. 워크플로가 아래를 차례로 합니다. 한 단계라도 실패하면 거기서 멈추고, 승격 전이면 운영은 그대로입니다.
   - 커밋이 `main`에 있는지 확인합니다.
   - 그 커밋의 웹·Postgres 17·모바일 검사 세 개가 통과했는지 확인합니다(진행 중이면 최대 15분 기다림).
   - Vercel Git 연동이 그 커밋으로 만든 운영 빌드(`source=git`)가 준비됐는지 확인합니다(최대 15분). CLI 배포는 작업 폴더를 그대로 올려 커밋과 내용이 다를 수 있으므로 고르지 않습니다.
   - 같은 커밋을 깨끗한 러너에서 다시 빌드한다. [앱 공통 화면](MOBILE_IMPLEMENTATION.md#웹과-앱의-공통-화면)의 채팅과 제작을 로컬 브라우저로 확인하고 [대기 배포의 CSS와 표지 배치](#승격-전-스타일-검증)를 검사합니다. 확인만 하는 실행에도 적용합니다. 실패하면 DB 조회·마이그레이션·승격 단계까지 진행하지 않습니다.
   - 대기 중인 마이그레이션을 `pnpm db:migrate --dry`로 확인하고 적용합니다. 코드보다 먼저 적용하는 규칙([CLI 배포](#cli-배포-긴급용) 1단계)은 그대로입니다. 앱은 `DATABASE_URL`이 없으면 로컬 PGlite를 쓰므로, 비밀값이 비었거나 운영 Postgres에 연결하지 않으면 여기서 멈춥니다(운영 DB를 건너뛴 채 승격하지 않음).
   - `vercel promote`로 승격합니다. 대기 중인 운영 빌드를 승격할 때는 다시 빌드하지 않습니다.
   - `drip-chat.vercel.app`이 새 배포를 가리키는지, `/`·`/login`·`/signup`·`/today`·`/api/auth/get-session`이 200인지 확인합니다.
   - 실행 요약에 커밋, 새 배포, 반영 전 운영 배포, 적용한 마이그레이션, 되돌리기 명령을 남깁니다.
4. 운영 값 SQL이 있으면 실행하고([CLI 배포](#cli-배포-긴급용) 3단계), 화면을 확인합니다(4단계).

- **되돌리기**: 실행 요약의 `vercel rollback <반영 전 배포> --scope sangwopark19icons-1055s-projects`를 실행하거나, Vercel 대시보드의 Instant Rollback을 씁니다. 코드만 돌아가고 마이그레이션은 돌아가지 않습니다. 그래서 마이그레이션은 이전 코드도 그대로 돌아가게 만듭니다(컬럼은 먼저 더하고, 지우는 것은 다음 배포에서). 배포는 만들어질 때의 환경 변수를 계속 쓰므로, 환경 변수를 바꾸기 전에 만든 배포로 되돌리면 예전 값으로 돕니다(DB 비밀번호를 바꾼 뒤라면 DB 연결이 끊김). 그때는 되돌릴 커밋의 배포를 지금 값으로 다시 빌드해 승격합니다(아래 '환경 변수를 바꾼 뒤').
- **환경 변수를 바꾼 뒤**: Git에 새 커밋이 없으므로 Vercel 대시보드에서 지금 운영 배포를 Redeploy합니다. `vercel redeploy <지금 운영 배포> --target production`으로 만든 대기 빌드도 같은 커밋에서 아래 검사를 통과한 뒤에만 승격합니다. 운영 반영 워크플로는 그 커밋의 Git 빌드만 고르므로, 값을 바꾸기 전에 만들어진 대기 빌드(아직 반영하지 않은 main 커밋 포함)를 워크플로로 승격하면 예전 값으로 돕니다. 그런 커밋은 main에 새 커밋을 올려 새 Git 빌드가 생긴 뒤 워크플로를 돌립니다.

### 승격 전 스타일 검증

- CI에서 `pnpm build` 직후 `pnpm verify:styles --local`로 홈 HTML이 연결한 CSS의 표지·목록·헤더 규칙과 변수 정의를 검사합니다. 쓰이지 않는 CSS가 빌드 폴더에 남아 있어도 통과하지 않습니다. Vercel에서는 빌드 어댑터 실행 직후 `.next/server/app/index.html`이 없을 수 있으므로 빌드 명령은 `next build`로 유지합니다. 로컬 파일 검사는 독립 빌드에만 쓰고 대기 배포는 아래 절차로 실제 응답을 검사합니다.
- 운영 반영 시 [검사기](../scripts/release/verify-styles.mjs)는 승격할 배포 ID와 일치하는 팀·프로젝트·운영 대상·커밋·준비 상태를 확인합니다. 해당 배포의 고유 주소에서 홈과 로그인 HTML, 두 페이지가 참조하는 Next CSS를 읽습니다. 운영 도메인의 이전 버전으로 대체하지 않습니다. 공통 CSS의 SHA-256이 독립 빌드와 같아야 합니다. 경로가 환경에 따라 달라지는 폰트 전용 CSS는 응답과 형식만 확인합니다.
- GitHub의 Ubuntu 러너에 설치된 Chrome과 개발 의존성 `playwright-core`를 사용합니다. 실제 CSS를 네트워크가 차단된 고정 표지 목록에 적용합니다. 390px에서 2열·간격 12px·표지 폭 약 150px, 1440px에서 6열·간격 16px·표지 폭 약 185px, 두 화면에서 문서 가로 넘침이 없어야 합니다. 계정·작품 수와 무관한 CSS 검사입니다. 제품의 표지 규격을 변경할 때는 근거 화면을 확인하고 검사 기준도 함께 변경합니다.
- 보호된 배포는 기존 Vercel 프로젝트의 [자동화용 인증값](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation)을 읽어서 해당 고유 주소에만 헤더로 보냅니다. 인증값을 생성하거나 외부 폰트에 보내지 않습니다. 권한 오류·리디렉션·잘못된 응답·검사기 부재도 실패로 처리합니다.
- 실패하면 Actions에서 누락된 규칙, 두 해시 또는 배치 수치를 확인합니다. 장애 빌드를 승격하지 않습니다. 수정한 커밋으로 CI와 확인 전용 실행을 다시 거칩니다. CLI 재빌드는 Git 빌드 선택 대상에서 제외되므로 긴급 시에는 깨끗한 동일 커밋에서 아래 CLI 검사를 실행합니다. 승인된 운영 반영만 승격하며, 즉시 되돌리기는 기존 정상 배포를 사용합니다.

#### 2026-12-18 전역 CSS 누락 원인

[첫 운영 반영](https://github.com/sangwopark19/drip-chat/actions/runs/50255073172)의 Git 빌드는 `8cfc509`에서 캐시를 복원했습니다. 같은 `69dd5a0`의 새 HTML에 이전 전역 스타일과 새 유틸리티가 함께 들어갔습니다. CI는 별도 빌드를 검사했고 승격 후 HTTP 200 검사도 성공해 누락을 감지하지 못했습니다.

Node 24.16.0, pnpm 10.28.1, Next 16.4.6, `@tailwindcss/turbopack` 4.3.3에서 두 커밋을 같은 경로에 차례로 풀고 첫 빌드의 `.next/cache/turbopack`만 복원했습니다. 계측한 재현 빌드에서 로더에 이전 CSS 7,386바이트와 새 CSS 9,577바이트가 차례로 들어왔습니다. 두 호출 모두 이미 교체된 파일의 동일한 수정 시각을 읽었습니다. 경로·옵션으로 컴파일러를 찾고 파일 수정 시각으로 재생성을 결정하는 로더가 두 번째 입력에서도 첫 컴파일러를 재사용했습니다. 새 코드에서 탐색한 유틸리티만 갱신되고 `.poster-shelf` 등의 정의가 누락됐습니다.

| 비교 조건 | 공통 CSS 바이트 | SHA-256 앞 16자리 |
| --- | ---: | --- |
| 직전 운영 | 220,682 | `c0daee9cec7e0620` |
| 최초 장애 배포, 캐시 복원 재현 2회, 새 코드에 이전 globals.css만 넣은 대조군 | 217,517 | `0010a299f372f9fb` |
| 동일 커밋 캐시 없는 재배포, 빌드용 디스크 캐시 비활성, 실험용 로더 키에 입력 해시 추가 | 218,713 | `615349bc94151d01` |

표의 각 조건은 해당 배포본과 해시 전체가 일치했습니다. 패키지는 수정하지 않고 [빌드용 Turbopack 파일 시스템 캐시](https://nextjs.org/docs/app/api-reference/config/next-config-js/turbopackFileSystemCache)만 끕니다. 개발 서버·런타임·패키지 캐시는 유지합니다. 재활성화 전에는 같은 경로에서 구 빌드 캐시를 복원한 결과와 깨끗한 빌드를 반복 비교합니다.

### 운영 반영 설정 (한 번)

| 위치 | 설정 | 이유 |
| --- | --- | --- |
| GitHub 저장소 → Settings → Environments | `production` 환경, Deployment branches는 `main`만 | 다른 브랜치·PR에서 돈 워크플로는 아래 비밀값을 읽지 못합니다 |
| `production` 환경 비밀값 `VERCEL_TOKEN` | 이 팀 범위의 Vercel 토큰(만료일 지정) | 운영 빌드와 기존 자동화용 보호 인증값 조회, 승격 |
| `production` 환경 비밀값 `DATABASE_URL` | 운영 DB의 Supavisor **세션 모드**(포트 5432) 연결 문자열 | GitHub 러너는 IPv4만 쓰는데 직접 연결 호스트는 IPv6라 풀러로 붙습니다. 마이그레이션은 세션 모드로 돌립니다 |
| Vercel → Settings → Environments → Production → Branch Tracking | Auto-assign Custom Production Domains 끔 | `main` 병합 빌드가 운영 주소에 붙지 않고 대기합니다 |
| Vercel → Settings → Git | 저장소 `sangwopark19/drip-chat` 연결, 운영 브랜치 `main` | 커밋 그대로 Vercel이 빌드합니다 |
| `vercel.json` `git.deploymentEnabled` | `main`만 Git 배포 | 다른 브랜치는 미리보기 배포를 만들지 않습니다. Preview 환경 변수가 없어 미리보기는 동작하지 않습니다 |

- 승인자 지정(required reviewers)은 비공개 저장소에서는 GitHub Pro로 쓸 수 없습니다(공개 저장소 전용). 그래서 워크플로를 실행할 수 있는 사람, 곧 저장소 쓰기 권한이 있는 소유자만이 승인 장치입니다.

### CLI 배포 (긴급용)

0. 배포할 커밋의 CI가 통과했는지 확인합니다(PR 화면 또는 `gh run list --branch main`).

1. 스키마가 바뀌었다면 운영 DB에 마이그레이션(`drizzle/0000`~`0017`)을 먼저 적용합니다. 로컬에서 `DATABASE_URL`만 운영 값으로 지정해 실행합니다. `0002_ops_hardening`은 모든 시각 컬럼을 밀리초 정밀도(`timestamp(3)`)로 바꿔 JS `Date`와 비교가 어긋나지 않게 합니다. `0003_ai_usage`는 AI 원가 기록(`ai_usage`)과 Venice 단가(`venice_prices`) 테이블을 새로 만들 뿐 기존 테이블은 바꾸지 않습니다. 이 마이그레이션보다 코드가 먼저 배포되면 원가 기록만 실패(로그)하고 요청은 그대로 처리됩니다. `0004_chat_generations`는 답변 이어보기·중단용 `chat_generations` 테이블을 새로 만들 뿐 기존 테이블은 바꾸지 않습니다. 다만 이 마이그레이션 없이 코드가 먼저 배포되면 모든 대화 전송과 채팅방 화면이 실패하므로 반드시 먼저 적용합니다. `0005_chat_room_events`는 다른 탭·기기 동기화용 `chat_room_events` 테이블을 새로 만들고 `chat_rooms`에 `event_seq` 컬럼(기본값 0, 테이블 재작성 없음)을 더합니다. 이것도 코드보다 먼저 적용하지 않으면 채팅방 화면·메시지 수정·삭제·답변 저장이 실패합니다. `0006_room_inline_images`는 `chat_rooms`에 성인 본문 장면 이미지 설정 `inline_images`를 더합니다(이미 있는 방은 켜짐, 새 방은 꺼짐, 상수 기본값이라 테이블 재작성 없음). 새 코드가 이 컬럼을 읽으므로 코드보다 먼저 적용합니다. `0007_bl_hl_pairing`은 `characters.pairing`(관계 장르)과 `user.preferred_pairing`을 더하고 기존 캐릭터의 관계 장르를 채웁니다(해시태그 BL·HL → 여성향은 HL → 나머지 커플링 없음). 예전 `target_gender`·`preferred_gender`는 남기므로 배포 전 코드도 그대로 돌아가고, 새 코드는 이 컬럼을 읽으므로 코드보다 먼저 적용합니다. `0008_billing_cards`는 자동 충전 카드(정기결제 빌키) `billing_cards` 테이블을 새로 만들 뿐 기존 테이블은 바꾸지 않습니다. 새 코드는 상점 충전 탭·카드 등록 결과·자동 충전·탈퇴 처리에서 이 테이블을 쓰므로 코드보다 먼저 적용합니다. `0009_supabase_rls`는 모든 public 테이블의 RLS를 켜고(정책 없음) Supabase Data API 역할(`anon`·`authenticated`·`service_role`)의 권한과 새 객체 자동 권한을 지웁니다. 앱은 RLS를 우회하는 `postgres` 역할로 접속하므로 코드와 순서는 상관없고, 권한 회수는 세 역할이 있는 Supabase에서만 실행됩니다. `0017_identity_verification`은 휴대폰 본인확인 요청 기록 `identity_verifications` 테이블(RLS 켬)을 만들고 `user`에 `adult_verified_at`·`identity_hash`(고유)·`identity_provider` 빈 컬럼을 더합니다(테이블 재작성 없음). 새 코드가 이 컬럼으로 성인 여부를 계산하므로 코드보다 먼저 적용합니다. 이 배포부터 예전 관리자 승인 계정은 성인으로 보지 않습니다.

   ```bash
   DATABASE_URL="<운영 연결 문자열>" pnpm db:migrate
   ```

   `DATABASE_URL`은 Vercel에 민감 값으로 저장돼 `vercel env pull`로 받을 수 없습니다. 연결 문자열이 없으면 로그인된 Supabase CLI로 같은 일을 할 수 있습니다: 임시 폴더에서 `supabase link --project-ref utgemtckjvoozibmttai --workdir <폴더>` 후 `supabase db query --linked --workdir <폴더> -f <파일>`로 마이그레이션 SQL과 `drizzle.__drizzle_migrations` 기록(`hash` = 마이그레이션 파일 전체의 sha256, `created_at` = `drizzle/meta/_journal.json`의 `when`)을 한 트랜잭션으로 넣습니다. 그러면 이후 `pnpm db:migrate`가 같은 마이그레이션을 다시 적용하지 않습니다(`0003_ai_usage`를 이렇게 적용했습니다).

   처음 한 번은 시드도 넣습니다(관리자 계정 비밀번호는 `.env.local`의 `SEED_ADMIN_PASSWORD`). 시드 이미지는 `public/seed/` 정적 파일이라 배포에 함께 올라가고, Storage 업로드가 필요 없습니다.

2. 배포할 커밋만 체크아웃한 깨끗한 작업 폴더에서 배포합니다. 운영 도메인 자동 연결을 끈 상태에서, 대상 커밋의 의존성을 설치한 Vercel 연결 폴더에서 진행합니다. 새 배포 ID를 확인하고 동일한 ID를 검사와 승격에 사용합니다. 아래 `DEPLOYMENT_ID`에는 실제 `dpl_...` 값을 넣습니다.

   ```bash
   vercel deploy --prod
   DEPLOYMENT_ID=dpl_...
   pnpm build && pnpm verify:styles "$DEPLOYMENT_ID" && vercel promote "$DEPLOYMENT_ID" --scope sangwopark19icons-1055s-projects
   ```

3. 운영 값 반영: 시드(`pnpm db:seed`)는 이미 있는 모델·이미지 모델·배너·공지를 덮어쓰지 않습니다. 그래서 운영 중인 DB의 가격·기본 모델·문구는 따로 바꿉니다.
   - 2026-10-21 출시 조건은 `scripts/ops/2026-10-21-launch-values.sql`을 배포 직후 한 번 실행합니다. 내용은 무료 기본 DeepSeek V4 Flash·GLM 5.3 Flash 끄기, 대화·이미지 출시 가격, 시드 배너·공지의 지급액 문구입니다.
   - 0006까지 적용된 뒤에만 실행되고, 두 번 실행해도 결과가 같습니다.
   - 2026-10-26 BL·HL 여성향 전환은 배포 직후 `scripts/ops/2026-10-26-bl-hl-content.sql`을 한 번 실행합니다(시드를 고쳤다면 `pnpm tsx scripts/pivot-content.ts > scripts/ops/2026-10-26-bl-hl-content.sql`로 다시 만든다). 카테고리 이름·순서, 홈 섹션 전체(관리자가 만든 섹션도 바뀜), 제작자 소개, 남성향 시드 캐릭터 10개 목록 숨김(기존 대화는 유지), 새 시드 캐릭터 13개 추가(대화·좋아요 0에서 시작)와 남긴 시드 캐릭터의 관계 장르·카테고리·해시태그, 시드 배너 문구·숨긴 캐릭터 배너 끄기, 대표 태그, 전환 공지 고정을 한 트랜잭션으로 바꿉니다. 0007 이후에만 실행되고 두 번 실행해도 결과가 같습니다. 새 그림 파일이 먼저 올라가 있어야 하므로 배포 뒤에 실행합니다.
   - 2026-10-27 답변 길이 재설계(기본 '보통' 약 1,500자) 뒤 대화 모델 가격은 `scripts/ops/2026-10-27-reply-length-prices.sql`을 배포 직후 한 번 실행합니다(Kimi 40·Qwen 15드립, Gemini 3.1 Pro 끄기). `/admin/models`에서 같은 값으로 바꿔도 됩니다.
   - 2026-10-27 홈 탐색 섹션(급상승 신작·오늘의 남주 TOP 10)은 그 코드 배포 뒤 `scripts/ops/2026-10-27-home-discovery-sections.sql`을 한 번 실행합니다. 두 섹션을 지금 홈 섹션들 앞(맨 위 두 줄)에 넣고 다른 섹션은 그대로 둡니다. 같은 kind가 이미 있으면 넣지 않아 두 번 실행해도 결과가 같습니다. `/admin/home-sections`에서 직접 추가해도 됩니다. 탐색 탭 고정 태그는 SQL 없이 `/admin/tags`에서 고릅니다. 시드(`HOME_SECTIONS`)는 바꾸지 않았으므로 새 DB에도 이 SQL을 실행합니다.
   - 2026-10-30 투킷식 제작 화면은 카테고리를 투킷 12종(시뮬레이션·로맨스·판타지/SF·드라마·무협/사극·GL·BL·공포/추리·액션·코믹/일상·스포츠/학원·기타)으로 바꿉니다. 그 코드 배포(마이그레이션 0010 포함) 뒤 `scripts/ops/2026-10-30-tookit-categories.sql`을 한 번 실행합니다. 새 카테고리를 넣고 이전 14종을 쓰던 캐릭터·홈 카테고리 섹션·`/category/…` 배너 링크를 새 id로 옮긴 뒤 이전 카테고리를 지웁니다(매핑은 `src/lib/category-renames.ts`의 `CATEGORY_RENAMES`, 시드가 만든 '로판 속으로 빙의'·'야근보다 짜릿한 오피스' 섹션은 제목도 바꿈). 두 번 실행해도 결과가 같고, 파일 머리 주석에 실행 전·후 확인 쿼리가 있습니다. 이전 `/category/rofan` 같은 주소는 새 카테고리로 리디렉트합니다. 개발 DB는 `pnpm db:seed`가 같은 이전을 합니다.
   - 같은 배포 뒤 `scripts/ops/2026-10-30-model-max-output.sql`도 한 번 실행합니다. 운영 DB는 Venice 동기화를 한 적이 없어 모든 대화 모델의 `ai_models.max_output_tokens`가 스키마 기본값 4096이었고, 채팅 출력 상한이 이 값을 넘지 않아 출력량 3x·4x와 생각 보통·깊음이 4096에서 잘립니다. 4096인 행만 Venice 모델 정보의 최대 출력(32,768~131,072)으로 바꾸며, `/admin/models`의 Venice 동기화와 같은 값입니다. 두 번 실행해도 결과가 같습니다.
   - 2026-11-02 정책안 v2.8(`docs/benefit-creator-policy.md`, 마이그레이션 0011~0013) 배포 뒤 `scripts/ops/2026-11-02-major-models.sql` → `scripts/ops/2026-11-02-areun-names.sql`을 한 번씩 실행합니다. 앞의 것은 Gemini 4 Argon(120, 정가 240 할인 표시)·GPT-6.1 Terra(35)를 넣고 기본 모델을 Gemini 3.8 Flash로 바꾼 뒤 메이저 7개 밖의 대화 모델을 끕니다(무료 DeepSeek V4 Flash 행은 내부 보조 모델이라 지우지 않음). 성인 전용 장면 이미지 모델 설정도 비웁니다. 뒤의 것은 운영자가 넣은 홈 섹션 제목·배너·쿠폰 글자의 Drip Chat·드립 온리·드립을 아른·아른 온리·크라운으로 바꿉니다(지난 공지·거래 내역은 그대로). 둘 다 두 번 실행해도 결과가 같습니다(2026-11-02 운영 실행 완료).
   - 2026-11-05 GL 관계 장르 코드 배포 뒤 `scripts/ops/2026-11-05-gl-pairing.sql`을 한 번 실행합니다. GL 지원 전에 '커플링 없음'(`none`)으로 저장된 캐릭터 중 BL 카테고리·#BL·#HL 없이 GL 카테고리나 #GL이 있는 것만 `gl`로 바꿉니다(`pairingFromTaxonomy`와 같은 규칙). 이전 코드는 `gl`을 '커플링 없음'처럼 다뤄 코드만 되돌려도 화면이 실행 전과 같고, 두 번 실행해도 결과가 같습니다. 홈 'GL 인기' 섹션은 SQL 없이 `/admin/home-sections`에서 종류 'GL 인기'로 추가합니다.
   - 2026-11-11 GL 오픈(그랩잇 걸룰즈 팬미팅 광고)은 그 코드 배포(GL 그림 파일 포함) 뒤 `scripts/ops/2026-11-11-gl-seed-characters.sql` → `scripts/ops/2026-11-11-gl-home-landing.sql`을 한 번씩 실행합니다. 앞의 것은 아른 오피셜 계정에 일반 수위 여성향 GL 8작을 전체 공개로 넣고 대화·좋아요 수는 0에서 시작합니다(시드를 고쳤다면 `pnpm -s tsx scripts/gl-seed-content.ts > scripts/ops/2026-11-11-gl-seed-characters.sql`로 다시 만든다). 같은 이름의 공식 캐릭터가 있으면 건너뜁니다. 뒤의 것은 홈 'GL · 여자와 여자의 이야기' 섹션(종류 GL 인기)을 맨 위에, GL 오픈 배너를 상단 캐러셀 첫 장에 넣습니다. GL 섹션은 추천 관계 장르가 전체·GL인 방문자에게만 보입니다. 광고가 끝나면 `/admin/home-sections`·`/admin/banners`에서 순서를 내리거나 끕니다. 둘 다 두 번 실행해도 결과가 같습니다.
   - 2026-11-11 제작자 장치(상태창·`!` 명령어·챕터 건너뛰기·비공개 에셋) 예시 BL 「도재윤」은 그 코드 배포(그림 17장 포함) 뒤 `scripts/ops/2026-11-11-doh-jaeyun-seed-character.sql`을 한 번 실행합니다. 아른 오피셜 계정에 전체 이용가·전체 공개로 넣고, 장면·비공개 에셋의 이미지 코드와 권장 모델(Gemini 3.8 Flash)까지 넣습니다. 대화·좋아요 수는 0에서 시작합니다. 시드를 고쳤다면 `pnpm -s tsx scripts/seed-character-content.ts wedding-planner-reunion > scripts/ops/2026-11-11-doh-jaeyun-seed-character.sql`로 다시 만듭니다. 같은 이름의 공식 캐릭터가 있으면 건너뛰어 두 번 실행해도 결과가 같습니다. 설정 설명은 `docs/character-samples/doh-jaeyun-wedding-planner.md`에 있습니다.
   - 2026-11-18 호칭 통일('크리에이터'·'작가' → '제작자')은 그 코드 배포 뒤 `scripts/ops/2026-11-18-maker-term.sql`을 한 번 실행합니다. 운영 DB에 들어 있는 공지 제목·본문, 홈 섹션 제목, 배너 글, 탈퇴 계정 이름('탈퇴한 크리에이터'), 공식 캐릭터 「도재윤」 프롬프트·로어북의 '작가 명령' 문구만 바꾸고, 이용자가 쓴 글·닉네임과 이미 보낸 알림은 그대로 둡니다. 실행 전·후 확인 쿼리는 파일 머리에 있습니다.
   - 2026-11-06 현금 정산 1플로린 0.8원 → 1원(`STAR_WON`) 코드 배포 뒤 `scripts/ops/2026-11-06-payout-1won.sql`을 한 번 실행합니다. 0.8원 코드로 신청해 아직 지급하지 않은 정산 신청(`status = 'requested'`, 2026-11-05 0시 KST 이후 신청)의 원천징수·실지급액을 1원 기준으로 다시 계산합니다. 파일 머리 주석의 확인 쿼리 결과를 실행 전에 남겨 두고, 바뀔 행이 없으면 아무것도 바꾸지 않습니다. 두 번 실행해도 결과가 같습니다(2026-11-06 운영 실행 완료, 운영 `payout_requests`가 0건이라 바뀐 행 없음).
   - 2026-12-01 Google Gemini 4 Argon 단가 인상(2배)을 Venice 가격으로 확인한 뒤 `scripts/ops/2026-12-01-argon-price.sql`로 Argon을 240크라운으로 올리고 할인 표시를 뗍니다. 실행하지 않았고, 아래 2026-12-07 SQL이 Argon을 끄면서 같은 값으로 맞춥니다.
   - 2026-12-07 Gemini 4 Carbon(240크라운)·Hydrogen(150크라운) 추가와 Argon 종료는 그 코드 배포(두 모델과 Argon에 생각 수준 low를 보내는 배포) **뒤에** `scripts/ops/2026-12-07-gemini-4-carbon-hydrogen.sql`을 한 번 실행합니다. 기한은 2026-12-14입니다(Google이 12-15에 Argon을 끝내고 Carbon으로 잇습니다). 코드보다 먼저 실행하면 이전 코드가 '생각 끄기'를 보내 Carbon은 3회에 1회꼴, Hydrogen은 매번 빈 답변이 나옵니다. Argon을 고른 대화방·제작자 권장 모델·모델별 권장 출력량을 Carbon으로 옮기고(옮긴 대화방은 메시지당 120 → 240크라운), `updated_at`은 건드리지 않습니다. 실행 전 확인 쿼리 결과(옮길 대화방·캐릭터 id)를 남겨 두고, 실행 뒤 `/admin/costs`의 단가 동기화를 한 번 누릅니다. 두 번 실행해도 결과가 같습니다.
   - 2026-12-22 판매가 인하와 모델 교체(Gemini Helium 추가, GPT-6 Sol·Gemini 4 Hydrogen 끄기)는 순서가 있습니다. ① Helium에 생각 수준 minimal을 보내는 코드와 배너 그림을 배포합니다. ② 웹의 AI 전송 동의 검사를 없앤 코드(PR #238)가 운영에 있는지 확인합니다. ③ `scripts/ops/2026-12-22-price-cut-notice.sql`로 고정 공지와 홈 첫 배너를 올립니다(제작자 정책 '회사의 약속'에 따라 가격보다 공지가 먼저). ④ 바로 이어서 `scripts/ops/2026-12-22-model-lineup-pricing.sql`을 실행합니다. 내린 네 모델은 모델 목록에 '할인'과 이전 가격이 보이고, 배너는 2027-01-22에 저절로 내려갑니다. 할인 표시는 같은 날 SQL 머리말의 문장으로 지웁니다. PR #238 없이 실행하면 Helium 대화가 동의 검사에 막힙니다. 가격이 예상과 다르면 아무것도 바꾸지 않고 멈추며, 두 번 실행해도 결과가 같습니다. 되돌리기는 `scripts/ops/2026-12-22-model-lineup-pricing-rollback.sql`이고 `app_settings`에 남긴 실행 전 값을 씁니다. 로컬 검증은 `pnpm tsx --conditions=react-server --test scripts/ops/2026-12-22-model-lineup-pricing.test.ts`입니다.
   - 2026-12-22 메시지 1회 고정가(정액제)는 위 가격 인하 SQL이 끝난 뒤 반영합니다. ① `scripts/ops/2026-12-22-flat-price-notice.sql`로 고정 공지를 올립니다(제작자 정책 '회사의 약속'에 따라 요금 변경보다 공지가 먼저). ② 정액제 코드를 승격합니다. ③ `scripts/ops/2026-12-22-flat-price-banner.sql`로 홈 배너와 개발자 노트를 올립니다. 공지에 적은 값은 내린 가격 기준이라 가격 인하 전에는 ①을 실행하지 않습니다. 두 SQL 모두 두 번 실행해도 결과가 같습니다. 이용약관의 "답변이 끝난 뒤 더 차감될 수 있어요" 문장은 시행일 7일 전 공지 약속에 따라 2026-12-30 시행본에서 따로 지웁니다. 코드를 되돌리면 답변 뒤 차감이 다시 생기므로 공지와 배너도 함께 내립니다. 마이그레이션과 환경 변수 변경은 없습니다.
   - 2026-12-22 16:44 위 판매가 인하를 거뒀습니다. ① `scripts/ops/2026-12-22-price-cut-withdraw.sql`로 가격 인하 공지·홈 배너·개발자 노트를 내리고 고정가 공지의 표를 인하 전 가격으로 고친 뒤 ② `scripts/ops/2026-12-22-model-lineup-pricing-rollback.sql`을 실행했습니다. 메시지 1회 고정가 코드와 배너는 그대로입니다. ①은 한 번만 실행되며, 내릴 글이 이미 내려가 있으면 아무것도 바꾸지 않고 멈춥니다. 2027-01-22에 할인 표시를 지우는 일은 이제 없습니다. 16:50에 Carbon을 220, Hydrogen을 120으로 따로 내렸습니다. ②를 다시 실행하면 두 모델이 240과 150으로 돌아갈 수 있으니 다시 실행하지 않습니다.
   - 2026-12-31 성인 인증을 마치면 '성인작 보기'가 함께 켜지는 변경(UI/UX 개편)을 승격한 날, 그에 맞춘 이용약관·청소년 보호 정책·웹 공개 표지 기준의 문장 개정도 함께 승격했습니다(`ADULT_VIEW_EFFECTIVE_DATE`). 운영자 결정으로 공지 기간을 두지 않았고, 공지사항에는 올리지 않고 개발자 노트에 적었습니다. 운영 값 SQL은 없습니다. 고치기 전 문서는 `/policy/terms/previous`·`/policy/youth/previous`에서 볼 수 있습니다.
   - 2026-12-09 정식 오픈 전 정리는 두 단계입니다. 1단계는 코드 배포 없이 2026-12-09 15:43 KST 운영에서 실행했습니다: 가상 제작자 3명 탈퇴 처리(30일 대기 뒤 2027-01-08경 일일 작업이 지움), 아른 오피셜 계정의 좋아요·팔로우·댓글 삭제, 지난 배너·공지·첫 가입 쿠폰 끄기, 홈 섹션을 급상승 신작·인기 캐릭터·순애·로맨스·방금 올라온 캐릭터로 줄이기, 대화·좋아요·댓글 수를 제작자 본인과 내부 계정을 빼고 다시 세기. 실행 직전 값과 되돌리기 SQL은 실행한 사람의 메인 체크아웃 `outputs/ops-launch-cleanup-2026-12-09/`에 있습니다. 2단계는 홈·추천의 관계 장르 선호 코드(커플링 없음 작품도 보이게, 제작자 본인·관리자 대화·좋아요 빼고 세기, PR #132) 배포 뒤 2026-12-10 KST 운영에서 `scripts/ops/2026-12-09-launch-official-cleanup.sql`로 실행했습니다. 아른 오피셜 작품 가운데 도재윤(BL)·차무겸(HL)·정은재(GL)를 남기고 15개를 관리자 삭제와 같은 소프트 삭제로 지웠습니다(공개 목록 24 → 11). 이미 숨김이던 윤서하는 이용자 대화방이 끊기지 않게 지우지 않고 숨김만 유지합니다. 코드보다 먼저 실행하면 장르를 고른 사람의 홈에 작품이 장르마다 하나만 남습니다. 대상이 예상과 다르면 멈추고, 두 번 실행해도 결과가 같으며, 되돌리기는 파일 머리말에 있습니다. 실행 직전·직후 값과 되돌리기 SQL은 1단계와 같은 폴더의 `step2-*` 파일입니다.
   - 2026-12-02 개발자 노트는 그 코드 배포(마이그레이션 0022 포함) 뒤 `scripts/ops/2026-12-02-dev-notes-seed.sql`을 한 번 실행합니다. 11월 운영 반영분 중 이용자에게 보여도 되는 노트 7건(게시일은 반영한 날), 개설 노트 1건(실행 시각), '지금 살펴보고 있어요' 5건을 넣습니다. 같은 제목이 있으면 넣지 않아 두 번 실행해도 결과가 같고, SQL로 넣은 노트는 피드백 연결이 없어 알림을 보내지 않습니다. 이후 노트는 `/admin/dev-notes`에서 씁니다.
   - 작품 소개와 인물 요약 분리에는 승격 전 `0031_character_ai_summary`까지 적용합니다. 기존 행은 `ai_summary IS NULL`로 유지하고 별도 일괄 변환 SQL은 실행하지 않습니다. 코드만 이전 버전으로 되돌리면 새 요약은 보존되지만 이전 코드는 공개 소개를 대화에 사용하고 긴 소개·시작 상황을 다시 저장하지 못할 수 있습니다.
   - 소개 서식을 포함하는 버전은 승격 전 `0032_character_intro_design`까지 적용합니다. 기존 작품의 `intro_design`은 NULL로 두고 일괄 변환하지 않습니다. 이전 버전으로 되돌리면 서식이 빠진 글만 보입니다. 그 상태에서 작품을 고쳤다면 다시 승격하기 전에 편집 원문과 일반 글의 차이를 확인합니다. 장문 HTML 입력은 운영 빌드에서 꺼져 있습니다.
   - 단축어 출력 양식이 들어간 버전은 승격 전 `0033_reply_layout`까지 적용합니다. 스트림 재연결용 `chat_generations.layout`은 NULL을 허용합니다. 기존 답변·후보의 양식 기록이 없으면 일반 대화로 읽습니다. 데이터 일괄 변경은 없습니다. 이전 코드로 되돌리면 문서·게시판·메신저도 일반 대화와 동일하게 표시되고 음성 제한이 적용되지 않습니다. 이전 코드로 작품 설정·후보를 다시 저장하면 양식 정보가 사라질 수 있습니다.
   - 추천 페르소나·짧은 출력·상태창 위치·듣기를 포함하는 버전은 승격 전에 `0034_message_tts_job`과 `0035_speech_reservations`까지 적용합니다. 기존 음성·방은 일괄 변경하지 않습니다. 운영 가격이나 모델 변경 SQL은 없습니다. 되돌린 코드로 작품을 저장하면 추천과 새 권장값이 유실될 수 있습니다. 구버전은 듣기 확인과 여러 음성 참조를 인식하지 못하므로 되돌릴 때 새 음성 생성·정리 작업의 영향을 확인합니다.
   - `speech_reservations`에는 아직 정산하지 않은 합성 요청만 남습니다. 120초가 지난 건은 다음 합성 요청이나 일일 정리에서 자동 환불합니다. 코드만 되돌리면 구버전은 예약을 처리하지 못합니다. 되돌린 뒤 남은 예약 건수를 확인하고, 새 코드 복구 후 일일 정리의 `speechRefunds` 결과와 대조합니다. 예약 행을 수동 삭제하지 않습니다.
   - 추가 목소리는 설정된 음성 모델의 남성 기본값(A)과 여성 기본값(B)을 사용합니다. `pnpm exec tsx --conditions=react-server scripts/voice-samples.ts <모델> <A> <B>`는 공통 예문과 파일 경로만 보여 줍니다. 별도 비용 승인을 받은 뒤에만 `--generate`로 로컬 `.data/voice-samples/`에 유료 합성합니다. 한국어 발음과 음색을 확인하고 승인된 파일만 해당 저장소의 `voice-samples/`에 같은 파일명으로 등록합니다. 파일이 없거나 내용·모델·보이스 조합이 바뀌면 그 선택지는 숨기며 작품 기본 듣기는 유지합니다.
   - 짧은 출력 실측은 같은 모델·합성 장면에서 `scripts/reply-probe.ts --multipliers 1,0.75,0.5 --turns 1`로 분량 중앙값, 빈 본문, 길이 제한 종료를 비교합니다. `--mock`은 외부 호출 없이 경로만 확인합니다. 실제 빈 응답 또는 잘림이 늘면 해당 모델 적용을 보류합니다.
   - 2026-12-14 썸네일과 한 줄 소개는 승격 전에 워크플로가 `0029_cover_tagline`을 적용합니다. 두 컬럼의 기본값은 빈 문자열입니다. 승격 후 [로맨스판타지 추가 SQL](../scripts/ops/2026-12-14-rofan.sql)을 실행하고 제작 카테고리와 `/category/rofan`을 확인합니다. 기존 작품과 태그는 옮기지 않습니다. 예전 카테고리 일괄 전환 SQL은 다시 실행하지 않습니다. 신규 설치는 `pnpm db:setup`에 포함됩니다.
   - 2026-12 AI 이미지 표시(`docs/ARCHITECTURE.md` 'AI 생성 표시') 코드 배포 뒤, 그 전에 만든 `gen/` 파일에 'AI 생성' 메타데이터를 넣습니다. 운영 저장소의 파일을 바꾸는 작업이라 사용자 승인을 받고 실행합니다. 운영 저장소 값(`SUPABASE_URL`, 서비스 키)을 셸에 넣고 미리보기 → 실행 순서로 돌립니다.

     ```bash
     export STORAGE_DRIVER=supabase SUPABASE_STORAGE_BUCKET=uploads SUPABASE_URL="<운영 프로젝트 주소>"
     export SUPABASE_SERVICE_ROLE_KEY="$(pbpaste)"   # 서비스 키를 복사해 둔 뒤 실행
     pnpm tsx --conditions=react-server scripts/ops/backfill-ai-image-metadata.ts
     pnpm tsx --conditions=react-server scripts/ops/backfill-ai-image-metadata.ts --apply --remote --backup-dir <원본을 남길 폴더>
     ```

     첫 줄(미리보기)은 아무것도 쓰지 않고 대상 수·형식별 수·넣을 수 없는 파일만 보여 줍니다. 실행은 표시가 없는 파일만 받아 원본을 백업 폴더(`files/<키>`, 기록은 `manifest.jsonl`)에 남긴 뒤 같은 키·같은 content-type으로 다시 올립니다. 그림은 다시 인코딩하지 않고, 올리기 전에 원본과 픽셀이 같은지 확인합니다. 표시가 있는 파일은 건너뛰므로 두 번 실행해도 결과가 같고, 중간에 멈추면 같은 명령을 다시 실행합니다. 넣을 수 없는 파일(모르는 형식·깨진 파일)은 그대로 두고 목록으로 보여 줍니다. `--backup-dir`을 주지 않으면 실행한 폴더의 `.data/ai-image-backfill/<실행 시각>/`에 남으니, 지워지지 않는 곳을 지정합니다.
     - 되돌리기: `pnpm tsx --conditions=react-server scripts/ops/backfill-ai-image-metadata.ts --restore <백업 폴더> --apply --remote`(`--apply`를 빼면 미리보기). 보정이 올린 파일 그대로일 때만 원본으로 바꾸고, 그사이 지워진 파일은 다시 만들지 않습니다.
     - 일일 정리 작업(매일 09:00 KST, 지울 파일을 저장소에서 지움)이 도는 시각은 피합니다. 받은 뒤 다시 올리기 전에 지워진 파일이 다시 생길 수 있습니다.
     - 주소가 그대로라, 파일을 올릴 때 캐시 기한을 1년으로 준 CDN·브라우저에는 캐시가 풀릴 때까지 이전 파일이 남아 있을 수 있습니다. 공개 주소로 받은 파일에 표시가 있는지는 `curl -s <공개 주소> | grep -a -c trainedAlgorithmicMedia`로 봅니다(1이면 있음).
   - 이후 가격 조정은 `/admin/models`·`/admin/image-models`에서 합니다.

4. 확인: 홈·로그인·가입·채팅 응답, `/admin` 접근, Vercel 대시보드의 Cron 등록. `0003` 이후 첫 배포라면 `/admin/costs`에서 'Venice 단가 동기화'를 한 번 눌러 단가를 받습니다(이후에는 일일 cron이 갱신합니다).

### 제작자 본인인증 적용

- 현재 NICE 설정을 함께 씁니다. 첫 제작과 정산은 성인 콘텐츠 노출을 꺼도 인증할 수 있어야 합니다. 운영 반영 전 NICE 설정과 중계를 확인합니다. 로컬 모의 인증은 `IDENTITY_PROVIDER=mock`인 개발 서버에서만 동작합니다.
- `0040_creator_identity`를 적용하는 순간이 전환 기준입니다. 기수와 관계없이 이때 작품 또는 임시 저장 기록이 있는 계정(비공개·삭제 후 남은 기록 포함)은 인증 전에도 제작을 계속할 수 있습니다. 시스템 계정은 제외합니다.
- **이 마이그레이션은 코드 승격 전에 앱 알림까지 저장합니다.** 탈퇴 대기와 이미 휴대폰으로 인증한 계정은 발송에서 제외합니다. 각 대상자에게 한 건씩 들어가며 별도 발송 SQL은 없습니다. 코드만 되돌려도 제작 예외와 알림은 남습니다. 승격이 지연되면 알림의 기존 주소 `/me/earnings#payout`에 새 인증 버튼이 보이지 않으므로 승격 상태를 확인합니다.
- 승격 후 신규 계정에서 `/character/new`의 본인인증과 인증 후 제작 화면 복귀를, 기존 제작자 계정에서 신작 제작과 정산의 인증 버튼을 확인합니다. 제작자 본인인증만으로 성인 인증 상태가 바뀌지 않아야 합니다.
- **송금 전** `/admin/payouts`에서 본인인증 완료를 확인합니다. 도입 전 신청도 미인증이면 송금을 보류합니다. 인증을 마치면 기존 신청으로 지급 처리할 수 있습니다. 은행 송금은 운영자가 별도로 진행하므로 계좌 명의, 미성년자 동의, 세금 신고에 필요한 확인 절차는 그대로 진행합니다.

### 성인 인증(휴대폰 본인확인) 켜기

성인 인증은 청소년보호법 시행령 제17조 수단인 휴대폰 본인확인(NICE평가정보)으로만 하고, 확인 후 1년이 지나면 다시 확인합니다(설계: `docs/research/reports/드립챗 성인 인증 본인확인 전환 준비.md`, 로컬 파일).

- **계약**: 루덴스기술(문의번호 103417), NICE아이디 본인확인 표준창 휴대폰(CL703), 서비스 시작일 2026-11-06부터 과금(1년, 기본제공건수 소진·만료 때 NICE 관리 담당자가 연장 안내). 키(Client ID·Client Secret)는 2026-11-10 '본인확인 서비스 표준창 개발 안내' 메일로 받았고 비밀값이라 저장소·문서에 옮기지 않습니다. 개발 문의는 NICE 기술지원(02-2122-4873, niceid_support@nice.co.kr, 메일 제목에 서비스 종류 필수, 응답 코드와 Client ID를 함께).
- **API**: NICE 통합인증 API v1.0(가이드 <https://auth-guide.niceid.co.kr/>). 서버가 `https://auth.niceid.co.kr/ido/intc/v1.0/auth/`의 `token`(24시간 유효, 인스턴스마다 다시 씀)·`url`·`result`를 부르고, 브라우저는 받은 표준창 주소(`nice.checkplus.co.kr`)로 갔다가 요청마다 다른 결과 주소 `https://areun.ai/api/identity/callback/nice/<요청 번호>?web_transaction_id=…`로 돌아옵니다. 결과 항목은 NICE 관리 시스템 설정을 따르며 2026-11-11 실측은 이름·생년월일·성별·내외국인·DI·통신사·휴대폰 번호이고 CI는 없습니다. 생년월일·DI만 쓰고 나머지는 저장하지 않습니다. 항목을 줄이거나 바꾸려면 NICE 관리 담당자에게 요청합니다.
- **허용 IP**: 세 API 모두 NICE 포털에 등록한 서버 IP에서만 받습니다(아니면 응답 코드 1007). 등록은 계약 메일의 'NICE아이디 허용 IP설정' 링크(`b2b.niceid.co.kr`, 등록된 휴대폰 인증번호로 로그인) → '이용기관 서버 IP 주소 등록'에서 하고, 칸은 4개이며 더 필요하면 NICE 담당자에게 요청합니다. 가이드는 호스트 IP 또는 /24 대역 등록을 받고, AWS·Cloudflare 업체 IP는 별도 문의하라고 합니다. 2026-11-11 등록: 1번 칸 개발 맥 `121.131.107.39`(그 회선의 공인 IP가 바뀌면 다시 등록). 2번 칸은 운영 중계 서버 `211.188.48.113`(아래 '운영 IP', 2026-12-10 등록)입니다. 가짜 키로 부르면 등록된 IP에서도 1006(ClientID 권한 없음)이 오므로(2026-12-10 실측), 허용 IP 확인은 실제 키로 합니다.
- **운영 IP — 고정 IP 중계(2026-12-10 결정)**: Vercel 함수는 나가는 IP가 고정되지 않으므로(Vercel은 IP 대역도 공개하지 않음) NICE 호출만 국내 클라우드의 고정 IP 서버를 거칩니다. 2026-11-12 NICE에 AWS 서울 리전 대역 예외를 요청했지만 회신이 없었고, Vercel Static IPs도 AWS 주소라 같은 예외가 필요해 쓰지 않습니다(그 밖에도 다른 고객과 함께 쓰는 IP 2개, Preview를 포함한 모든 나가는 트래픽이 그 IP로 나가 월 $100 + icn1 $0.197/GB).
  - 구성(`scripts/ops/nice-relay/`): nginx가 `https://nice-relay.areun.ai/<비밀 경로>/ido/intc/v1.0/auth/{token,url,result}` POST만 `auth.niceid.co.kr`로 넘기고(가이드의 'Proxy 서버 이용하는 기관에 대한 안내'), 그 밖의 경로는 404, 다른 메서드는 405입니다. 앱은 `NICE_API_URL=https://nice-relay.areun.ai/<비밀 경로>`로 부릅니다. Client Secret과 비밀 경로가 지나가므로 요청 기록을 남기지 않고, NICE 주소는 60초마다 다시 풀며(시작 때 한 번만 풀면 NICE IP가 바뀔 때 장애), NICE 인증서를 서버 이름(SNI)과 함께 검증합니다. 원래 요청자 IP 헤더(X-Forwarded-For 등)는 넘기지 않습니다.
  - 서버: AWS·Cloudflare가 아닌 국내 클라우드의 Ubuntu 22.04·24.04 작은 서버와, 서버와 따로 잡는 고정 공인 IP(서버를 다시 만들어도 같은 IP를 붙여 NICE 등록을 유지)입니다. 서버 방화벽(ACG)은 80·443을 열고 22는 관리자 IP만 엽니다.
    - 2026-12-10 구성(네이버클라우드, 루덴스기술 사업자 계정, 리전 한국·VPC): VPC `areun-vpc`(10.0.0.0/16), Public Subnet `areun-public`(KR-1, 10.0.1.0/24), 서버 `nice-relay`(Micro mi1-g3, vCPU 1·메모리 1GB, 기본 스토리지 10GB, Ubuntu 24.04), 공인 IP `211.188.48.113`(반납 보호 켬), ACG `nice-relay-acg`(인바운드 TCP 22는 `121.131.107.39/32`만, TCP 80·443은 전체, 아웃바운드 TCP·UDP 전체). Init Script `nice-relay-ssh-key`가 관리 맥 SSH 키를 root에 넣고, 콘솔 관리자 비밀번호용 인증키는 관리 맥 `~/.ssh/ncp-nice-relay-key.pem`입니다. 요금: Micro 서버와 10GB 스토리지는 2027-12 말까지 무료(그 뒤 서버 월 약 10,850원), 공인 IP 월 4,032원(부가세 별도). 관리 맥의 공인 IP가 바뀌면 ACG 22번 규칙을 고칩니다.
    - 네이버클라우드 Ubuntu 이미지는 IPv6가 꺼져 있어, nginx 기본 사이트(`[::]:80`)가 설치 직후 시작에 실패하고 dpkg가 멈춥니다. setup.sh는 설치하는 동안 서비스 시작을 막고(`policy-rc.d`) 기본 사이트를 지운 뒤 nginx를 띄웁니다.
  - 설치: ① Cloudflare DNS에 `nice-relay` A 레코드를 서버 IP로 둡니다(프록시 끔). ② 관리 맥의 SSH 공개 키를 서버 root에 넣고 `scp scripts/ops/nice-relay/setup.sh scripts/ops/nice-relay/nice-relay.conf.template root@<IP>:/root/` 뒤 `ssh root@<IP> 'bash /root/setup.sh nice-relay.areun.ai admin@areun.ai'`를 실행합니다(패키지, 자동 보안 업데이트, Let's Encrypt 인증서(가입 약관 동의), 방화벽 22·80·443, SSH 키 로그인만 허용, 가짜 키로 NICE까지 닿는지 확인. 여러 번 실행해도 됩니다). ③ 출력된 IP를 NICE 포털에 등록합니다. ④ `ssh root@nice-relay.areun.ai 'cat /etc/nice-relay/api-url' | vercel env add NICE_API_URL production --force --sensitive --yes`로 값을 화면에 띄우지 않고 넣습니다. ⑤ 밖에서 `ssh root@nice-relay.areun.ai 'cat /etc/nice-relay/api-url' | bash scripts/ops/nice-relay/check.sh`로 경로·메서드 차단을 확인합니다.
  - 운영: 인증서는 certbot 타이머가 갱신하고 nginx를 다시 읽습니다(`certbot renew --dry-run`으로 확인). 비밀 경로를 바꾸려면 서버의 `/etc/nice-relay/secret`을 지우고 setup.sh를 다시 실행한 뒤 `NICE_API_URL`을 다시 넣고 다시 배포합니다(그 사이 본인확인은 실패). nginx 오류 기록(`/var/log/nginx/nice-relay.error.log`, root·adm만 읽음)에는 실패한 요청의 비밀 경로가 남을 수 있습니다. 이 서버가 멈추면 본인확인 전체가 멈추고, 이용자가 인증을 마친 직후 결과 조회 때 멈추면 과금되고 결과는 반영되지 않습니다.
- **로그인 쿠키와 도메인**: 결과 주소는 `BETTER_AUTH_URL`(areun.ai) 기준입니다. `drip-chat.vercel.app`처럼 다른 주소에서 시작하면 돌아올 때 로그인이 없어 로그인 화면이 뜨고, 같은 계정으로 로그인하면 같은 결과 주소로 돌아와 반영됩니다(요청 10분 안).

켜는 순서:

1. 고정 IP 중계 서버를 만들고(위 '운영 IP'의 설치), 그 IP를 NICE 포털 2번 칸에 등록합니다. 중계 서버 업체는 개인정보처리방침의 위탁 표에 넣습니다(2026-12-10 `네이버클라우드(주)` 추가, 시행일은 그대로). 업체를 바꾸면 이 줄도 고칩니다.
2. Vercel Production에 값을 넣습니다. `NICE_API_URL`이 없는데 키가 있으면 Vercel에서 NICE로 바로 붙어(등록 안 된 IP) 실패하므로 `NICE_API_URL`을 먼저, `IDENTITY_PROVIDER`를 마지막에 넣습니다.
   - `NICE_API_URL`: 중계 서버에서 바로 넣습니다(위 설치 ④).
   - `IDENTITY_HASH_SECRET`: `openssl rand -base64 32` 값을 화면에 띄우지 않고 넣습니다. 민감 변수는 다시 읽을 수 없고 바꾸면 기존 해시와 대조할 수 없으므로, 관리 맥 키체인 `areun IDENTITY_HASH_SECRET`에 백업해 둡니다(2026-12-10).
   - `NICE_CLIENT_ID`·`NICE_CLIENT_SECRET`: 사용자가 포털(위 '허용 IP'의 링크)에서 복사해 클립보드로 넣습니다: `pbpaste | vercel env add NICE_CLIENT_SECRET production --force --sensitive --yes`(ID도 이름만 바꿔 같은 방법).
   - `IDENTITY_PROVIDER`: `printf nice | vercel env add IDENTITY_PROVIDER production --force --yes`.
3. 이 기능(#21, 마이그레이션 0017)은 2026-11-23에 운영에 반영됐고 개인정보처리방침에도 NICE 위탁이 이미 있습니다. 배포는 만들어질 때의 환경 변수를 쓰므로, 값을 넣은 뒤 '환경 변수를 바꾼 뒤' 절차로 지금 운영 배포를 다시 빌드해 승격합니다(승격 전에 지금 운영 배포를 확인).
4. 운영에서 표준창을 열었다가 닫아 token·url이 허용 IP를 통과하는지 보고(과금 없음), 실제 휴대폰으로 한 번 인증합니다(1건 과금). `/settings/safety` → 결과 표시, `/admin/adult` 본인확인 기록, `vercel logs --deployment <dpl id> --level error`에 `[identity]` 오류(특히 1007)가 없는지 봅니다.
   - 성인 콘텐츠를 숨기는 중(관리자 설정의 '성인 콘텐츠 노출' 스위치)에는 `/settings/safety`가 관리자에게도 404라 시험할 수 없으니 스위치를 먼저 켭니다.
   - 실제 인증은 본인 개인 계정으로 합니다. 한 사람의 명의(DI 해시)는 한 계정에만 묶이고 관리자의 '성인 인증 해제'는 그 묶임(`user.identity_hash`)을 지우지 않으므로, 공식·관리 계정으로 인증하면 그 사람의 개인 계정은 운영 DB를 고치기 전까지 성인 인증을 못 합니다.
5. 예전 관리자 승인 계정(`/admin/adult`의 '예전 승인(무효)')에게 다시 인증해 달라는 공지·알림을 보냅니다. 예전 출생연도 신청 표(`adult_verifications`)와 `user.adult_verified`는 분쟁 대비로 30일 둔 뒤 별도 마이그레이션으로 지웁니다(처리방침도 그때 확인).

2026-12-10에 1~4를 마쳤습니다: 14:2x env 5개를 넣고 같은 커밋(028dbd4)을 다시 빌드해 `drip-chat-46jz4sbds` 승격, 14:38 카드사 심사가 끝나 성인 콘텐츠 다시 노출, 표준창이 중계를 거쳐 열림(1007 없음), 14:42 개인 계정 실제 인증 1건 성공(2027-12-10까지 유효), 오류 기록 0건. 5는 남았습니다.

로컬에서 실제 NICE로 확인하려면 그 맥의 공인 IP(`curl -4 https://api.ipify.org`)를 위 포털에 등록하고, 스크래치 env 파일(저장소 밖)에 `IDENTITY_PROVIDER=nice`와 키를 넣어 개발 서버를 띄웁니다. 결과 주소가 `http://localhost:<포트>`여도 됩니다(2026-11-11 확인). `NICE_API_URL`을 운영 중계 주소로 두면 맥 IP를 등록하지 않아도 됩니다. 인증 1건마다 과금되니 성공 확인은 최소로 하고, 닫기(취소)는 과금 없이 확인합니다. 키 없이 흐름만 볼 때는 `IDENTITY_PROVIDER=mock`이면 `/identity/mock` 모의 화면에서 생년월일·DI를 골라 흐름(성인 판정·만 19세 미만 거절·같은 DI 다른 계정 거절·1년 만료)을 확인합니다. 운영 빌드에서는 모의 업체가 꺼집니다.

### 시드 이미지 교체

`public/seed/` 이미지를 바꿨다면 먼저 배포해 새 파일을 올린 뒤, 운영 DB의 시드 캐릭터·배너·제작자 이미지 주소를 바꿉니다. 미리보기로 바뀔 항목을 확인하고 실행합니다(직접 바꾼 이미지는 건드리지 않습니다).

```bash
DATABASE_URL="<운영 연결 문자열>" pnpm db:art --dry
DATABASE_URL="<운영 연결 문자열>" pnpm db:art
```

연결 문자열이 없으면 `pnpm db:art --sql`이 같은 조건(예전 SVG 자리표시만 남은 행만 바꾸는)의 SQL을 출력하니 Supabase SQL 편집기에서 실행합니다.

## 봇 차단 (Vercel Firewall)

2026-12-28부터 Vercel의 봇 차단(Bot Protection)과 해외 요청 속도 제한으로 자동 접속을 막습니다. 설정은 코드가 아니라 Vercel 프로젝트에 있고, 바꾸면 배포 없이 바로 적용됩니다. `/tags` 수집기 규칙과 그동안의 경과는 [서버 안정성 문서](./SERVER_STABILITY_2026-12-16.md)에 있습니다. 저장소가 공개라 규칙의 기준값과 조건은 여기에 적지 않습니다. `vercel firewall rules list`와 `vercel firewall rules inspect <규칙 id>`로 봅니다.

- **봇 차단**: 브라우저답지 않은 요청에 확인 절차(challenge)를 띄웁니다. 풀지 못한 요청은 429를 받습니다. Vercel이 확인한 검색 로봇과 링크 미리보기 로봇은 제외됩니다.
- **해외 요청 속도 제한**: 해외의 같은 접속 지문(JA4)에서 요청이 몰리면 429를 돌려줍니다. 같은 버전의 브라우저는 지문이 같으므로, **해외 홍보나 출시 전에 기준을 다시 정합니다.** 그대로 두면 정상 이용자가 함께 막힐 수 있습니다.
- **예외 규칙**(`Bypass bot protection for app and servers`): 앱, 스토어 알림, 결제·본인확인·로그인 콜백, 크론처럼 브라우저가 아닌 곳에서 부르는 경로는 봇 차단을 건너뜁니다.

**외부 서버나 앱이 부르는 경로를 새로 만들면 예외 규칙에 함께 넣습니다.** 넣지 않으면 상대 서버가 확인 절차를 풀지 못해 429를 받습니다. 웹훅·콜백이 429로 실패하면 이 규칙부터 봅니다. `운영 반영` 워크플로의 주소 확인도 예외에 들어 있으므로, 확인하는 주소나 도구를 바꾸면 예외 규칙도 바꿉니다.

스크립트로 운영 주소를 열었을 때 나오는 429는 장애가 아니라 봇 차단일 수 있습니다. 브라우저로 다시 확인합니다.

막힌 요청은 Vercel → drip-chat → Firewall → Traffic에서 봅니다. Action을 Challenge·Challenge failed로, Country를 KR로 좁히면 국내 방문자가 막혔는지 바로 보입니다. 정상 방문자가 막히면 Bot Management에서 Bot Protection을 Log로 바꿉니다. 그러면 기록만 하고 막지 않습니다.

### 상세 관측 (Observability Plus)

사용량만큼 요금이 붙어 2026-12-28에 껐습니다. 끈 동안에는 `vercel metrics`가 모두 실패하고, 그 기간의 상세 지표는 다시 켜도 볼 수 없습니다. 평소에는 아래로 확인합니다.

- 하루 요금과 항목: `vercel usage --breakdown daily`
- 오류: `vercel logs --no-branch --environment production --level error --since 1h`
- 접속 주소·국가·사용자 에이전트·경로별 요청 수: Vercel → drip-chat → Firewall → Traffic (최근 하루까지)

하루보다 긴 기간이나 함수 호출 수를 나눠 봐야 하면 Vercel → Settings → Billing → Add-Ons에서 다시 켜고, 조사가 끝나면 끕니다. 요금이 다시 붙으므로 켜기 전에 승인을 받습니다.

## 메일 (areun.ai)

`areun.ai`로 오는 메일은 Google Workspace Gmail이 받습니다(2026-11-03부터, 조직 루덴스기술, 관리자 `admin@areun.ai`, 유료 결제 2026-11-16 시작). DNS는 Cloudflare에서 관리합니다(`cf dns records list -z areun.ai`).

| 용도 | 형식 | 이름 | 값 |
| --- | --- | --- | --- |
| 받는 메일 | MX | `@` | `smtp.google.com` (우선순위 1) |
| 보내는 서버 허용(SPF) | TXT | `@` | `v=spf1 include:_spf.google.com ~all` |
| 서명(DKIM) | TXT | `google._domainkey` | 관리 콘솔 → 앱 → Google Workspace → Gmail → 이메일 인증의 2048비트 키. Cloudflare에는 255자씩 따옴표로 나눠 넣는다 |
| 정책(DMARC) | TXT | `_dmarc` | `v=DMARC1; p=none; rua=mailto:admin@areun.ai` (막지 않고 보고서만 받는다) |
| Workspace 도메인 소유 확인 | TXT | `@` | `google-site-verification=…` (지우면 도메인 인증이 풀린다) |

- `support@areun.ai`(사이트 하단·정책 문의처, `NEXT_PUBLIC_COMPANY_EMAIL`)는 `admin@areun.ai`의 별칭이라 같은 받은편지함으로 들어옵니다. 주소를 더 만들 때는 사용자를 늘리지 말고 관리 콘솔 → 디렉터리 → 사용자 → 「보조 이메일 추가」로 별칭을 붙입니다(사용자당 30개, 추가 비용 없음). support@ 주소로 답장하려면 Gmail 설정 → 계정 → 「다른 주소에서 메일 보내기」에 추가합니다.
- SPF 레코드는 `@`에 하나만 둡니다. 앱 메일(Resend `MAIL_FROM`)을 `areun.ai`로 보낼 때 Resend는 `send` 하위 도메인에 MX·SPF를, `resend._domainkey`에 DKIM을 두므로 위 레코드는 그대로 둡니다.
- 2026-11-02~03에는 Cloudflare Email Routing(support@ → 개인 Gmail 전달)을 썼고 지금은 꺼져 있습니다. 다시 켜면 MX·SPF를 Cloudflare 값으로 바꿔 Gmail 수신이 끊깁니다.
- 메일 레코드를 바꿀 때는 새 레코드를 먼저 넣고 옛 레코드는 나중에 지웁니다. MX가 잠시라도 비면 보낸 서버는 재시도하지만, `areun.ai` SOA의 부재 응답 캐시가 1800초라 Google 확인이 최대 30분 늦어질 수 있습니다.
- Workspace 설정 화면의 「Cloudflare에 로그인」(자동 DNS 설정)은 브라우저에 Google 계정이 여럿 로그인돼 있으면 돌아오는 주소(`www.google.com/a/autodns/registrar`)에서 401로 끝납니다. 「다른 인증 옵션」 → 도메인 호스트 「기타」를 고르면 나오는 레코드를 직접 넣고 「확인」을 누릅니다.
- 확인: `dig +short MX areun.ai`, `dig +short TXT areun.ai`, `dig +short TXT google._domainkey.areun.ai`, `dig +short TXT _dmarc.areun.ai`

## 운영자 테스트 크라운 지급과 2026년 12월 5일 잔여분 정정

테스트에는 관리자 사용자 상세 또는 일괄 지급에서 **개발용**을 선택한다. 실결제 누락·정정 건은 대상별 결제 내역과 수량을 대조하고 유료 지급 확인창에서 확인한다. 테스트 사유의 유료 지급은 서버에서도 거절한다.

아래 정정은 배포·자동 마이그레이션과 별개다. **운영 실행과 되돌리기는 각각 명시 승인 후** 진행한다. 원지급 5,000개 중 사용한 1,640개와 이미 적립한 213플로린은 유지한다. KPN 카드 주문과 토스 심사 계정은 정정 대상이 아니다.

1. 아른 DB의 승인된 비공개 세션에서 아래 읽기 전용 조회로 원지급 묶음을 찾는다. 정확히 한 행인지, 거래·관리자 기록이 당시 점검 건과 같은지 확인한다. 식별자나 연결 문자열을 저장소와 보고서에 남기지 않는다.

   ```sql
   SELECT l.id, l.created_at, l.remaining, l.expires_at
   FROM point_lots l
   JOIN point_transactions t ON t.user_id = l.user_id AND t.created_at = l.created_at
   JOIN admin_actions a ON a.target_type = 'user' AND a.target_id = l.user_id AND a.created_at = l.created_at
   WHERE l.created_at >= '2026-12-05 00:00+09' AND l.created_at < '2026-12-06 00:00+09'
     AND l.source = 'admin' AND l.kind = 'paid' AND l.amount = 5000
     AND l.order_id IS NULL AND l.reward_order_id IS NULL
     AND t.type = 'admin' AND t.amount = 5000 AND t.bonus_amount = 0 AND t.description = '운영자 지급(유료): test'
     AND a.action = 'point_grant' AND a.note = '유료 5,000 · test';
   ```

2. 전용 환경 변수 `AREUN_CREDIT_DATABASE_URL`에 아른 공유 풀러의 세션 연결 주소, `AREUN_CREDIT_LOT`에 확인한 묶음 UUID를 전달한다. 도구는 앱의 `DATABASE_URL`과 `.env`를 읽지 않는다. `pnpm exec tsx scripts/ops/2026-12-15-admin-test-credits.ts preview`는 읽기 전용이며 모드를 생략해도 같다. 처음에는 `converted`와 `restored`가 모두 false여야 한다. 12월 10~11일 타 제작자 사용 7건 총 1,680개 중 유료 1,640개, 잔여 3,360개, 만료일 2027년 12월 7일(한국 시간), 지갑과 원장 합계를 검사한다. 과거 거래에는 묶음 ID가 없다. 다른 유료 거래, 중복·불일치, 잔량 또는 만료 정보 변경이 있으면 중단하고 다시 대조한다.
3. 승인받은 미리보기의 `state`를 `AREUN_CREDIT_STATE`에, 실제 실행 관리자의 사용자 ID를 `AREUN_CREDIT_OPERATOR`에 전달한다. `pnpm exec tsx scripts/ops/2026-12-15-admin-test-credits.ts apply`는 지갑을 먼저 잠그고 묶음·거래·원지급 감사 기록을 재검증한다. 원지급의 잔량만 0으로 만들고 만료일을 유지한 개발용 묶음에 3,360개를 넣는다. 사용자 이용 내역에 운영 조정 두 건(유료 차감과 개발용 지급), `admin_actions`에 `admin_test_credit_to_dev` 한 건이 남는다. 같은 트랜잭션에서 합계와 종류별 증감을 검사한다.
4. `preview`로 `converted=true`, 총액 유지, 유료 −3,360개, 개발용 +3,360개와 적용 직후 `state` 일치를 확인한다. 접속이 끊기거나 결과가 불명확할 때도 먼저 조회한다. 쓰기 재시도와 지문 자동 갱신은 하지 않는다.
5. 되돌리면 후원·현금 정산에 쓸 수 있는 유료 잔액이 다시 생긴다. 별도 승인 후 `AREUN_CREDIT_STATE`에 적용 직후의 지문을 전달하고 `pnpm exec tsx scripts/ops/2026-12-15-admin-test-credits.ts rollback`을 실행한다. 전환 이후 지갑이나 거래가 바뀌면 거절한다. 개발용 잔량을 원래 묶음으로 복원하며 반대 방향 거래 두 건과 `admin_test_credit_restore`를 추가한다. `preview`에서 `restored=true`와 원래 잔액을 확인한다. 다시 전환할 수 없다. 사용 후 전용 환경 변수를 해제한다.

격리 리허설은 로컬에서 `initdb`와 `pg_ctl`을 사용할 수 있을 때 `pnpm exec tsx --conditions=react-server --test scripts/ops/2026-12-15-admin-test-credits.test.ts`로 실행한다. 매번 새 PostgreSQL을 전용 소켓으로 띄워 가상 거래만 사용하고 종료 후 제거한다.

## 크리스마스 광고와 홈 배너

2026-12-15 배포 후 `/seed/banners/posters/`의 두 그림과 이벤트 상세가 열리는지 확인하고 `scripts/ops/2026-12-15-christmas-home-banners.sql`을 한 번 실행한다. 이 폴더는 문구를 포함한 1600×686 홈 배너용이다. 이 두 배너의 라벨·제목·부제·태그가 비어 있으면 홈에서는 `banner-carousel.tsx`의 문안과 `/seed/banners/winter-gifts.webp` 배경으로 가로형 배너를 표시한다. 그 외에 문구를 비운 배너는 원본을 그대로 보여 준다. 관리자에 등록한 순서와 연결 주소를 확인한다. 충전은 1월 3일까지, 공모전은 응모 마감일인 12월 31일까지 한국 시간 기준으로 노출한다. 조기 종료하거나 이전 코드로 되돌릴 때는 먼저 `/admin/banners`에서 해당 배너를 끈다.

기존 광고 주소 `/events/christmas-gift`에서 `utm_medium=paid_social`이고 매체와 캠페인이 `x / xmas26_card` 또는 `tiktok / xmas26_carousel`이면 홈으로 임시 이동한다. 추적 파라미터는 유지한다. 배너와 일반 공유 링크에는 광고 파라미터를 붙이지 않는다. 두 광고의 매개변수가 그대로 남아 있는데 행사 문서가 열린 경우에는 `AdHomeRecovery`가 홈으로 한 번 이동한다. 광고 도착지를 원래대로 돌리려면 `next.config.ts`의 두 리디렉션과 행사 화면의 `AdHomeRecovery`를 함께 제거하고 배포한다.

12월 16일 교체하는 틱톡 광고는 `https://areun.ai/?utm_source=tiktok&utm_medium=paid_social&utm_campaign=xmas26_carousel&utm_id=__CAMPAIGN_ID__&utm_content=tiktok_only_1216`로 직접 연결한다. 자동 UTM이 설정돼 있으면 같은 키가 두 번 붙지 않는지 확인한다. 단독 링크와 기존 광고를 구분해 집계하며 실제 지면·지출은 TikTok Ads Manager의 Placement 보고서를 확인한다. 한국의 [TikTok Lite](https://ads.tiktok.com/resources/help/article/about-tiktok-lite-japan-and-korea)는 TikTok 지면에 포함될 수 있다.

이 두 광고의 비로그인 방문자에게는 홈 상단에 도재윤의 첫 장면, 가입하기, 기존 회원 로그인, 다른 작품과 행사 링크를 표시한다. 전체 이용가·전체 공개·심사 승인 상태인 공식 도재윤 BL 작품이 정확히 한 편이고 첫 장면과 공개 표지가 있어야 한다. 기본 행사와 관리자가 게시한 선물 행사의 공통 기간만 적용한다. 작품이 내려가거나 행사 기간이 끝나면 일반 홈으로 돌아온다. 홈 주소 연결과 기존 배너 설정은 유지한다. 이 변경으로 기존 배너 SQL이나 쿠폰 SQL을 다시 실행하지 않는다.

- 반영 후 두 광고 링크의 홈 카드와 일반 홈을 확인한다. 첫 작품 줄 다음의 행사 이름을 눌러 크리스마스 배너 두 건과 각각의 연결을 확인한다. 비로그인 상태에서 대화 버튼을 누르면 작품과 가입 화면, 선물 안내에서 가입 버튼을 누르면 가입 화면이 열린다. 가입하고 돌아오면 쿠폰을 받았다는 표가 보인다. 이메일로 가입한 계정은 선물 안내에서 인증 메일을 보내고, 인증을 마치면 같은 안내로 돌아와 받는다. 계정 설정에서 보낸 메일은 계정 설정으로 돌아온다. 결제는 자동으로 하지 않는다.
- 관리자 → 광고비·가입 → 캠페인과 첫 화면에서 매체·캠페인과 홈/기존 이벤트 첫 화면을 구분한다. 틱톡 광고의 직전 출처는 틱톡, 제휴 앱, 미확인으로 나뉜다. 광고 관리자에 표시된 같은 기간·같은 항목의 비용을 넣어 가입·첫 대화·충전 비용을 비교한다. 자세한 기준은 [방문 분석](ARCHITECTURE.md#유료-광고-전환)에 있다. 광고 게재 위치나 지출 설정은 코드 배포로 달라지지 않는다.

### 채성현 광고 대화 체험

`0053_ad_guest_chat`은 임시 대화 테이블과 대화방의 nullable 열을 추가한다. 광고나 작품 원본을 변경하지 않는다. 운영 반영 시 기존 절차로 마이그레이션 후 승격한다. 일일 정리 작업에서 만료된 대화 행을 삭제한다. 되돌리기는 이전 코드로 하고 기존 방과 테이블은 보존한다.

| 매체 | 캠페인 | 소재 | 시작 장면 |
|---|---|---|---|
| youtube | chae_xmas26_shorts | return_dialogue | 기본은 소원을 빈 사람, `utm_term=meta_reel_a`는 상자에서 나온 전 남친 |
| instagram | areun_ig_dec26 | chae_reel_a, chae_reel_b | 상자에서 나온 전 남친 |
| tiktok | xmas26_carousel | ugc_box_a, ugc_box_b | 상자에서 나온 전 남친 |

- `/character/dab8d2e7-ce74-42bb-a83f-8f20672f5f6f`에서 `utm_medium=paid_social`과 표의 `utm_source`, `utm_campaign`, `utm_content`가 일치하는지 확인한다. 아래 커뮤니티 링크 이외의 일반 공유·작품 링크는 상세 화면을 유지한다. 새 소재는 작품의 공개 장면과 광고 마지막 대사를 대조해 `src/lib/guest/scenes.ts`에 등록한다.
- 쇼츠 원본과 릴스 A는 같은 광고명으로 비용을 집계한다. 첫 장면과 첫 답변 귀속 모두 위 표의 소재 표식을 사용한다.
- 인스타그램·유튜브 모두 인앱 창을 낮춰도 첫 대사와 추천 답장이 함께 보이는지 확인한다(예시 393×340). 별도 AI 전송 동의란은 없으며 추천 답장을 누르면 바로 전송된다. 5회 후 가입 보너스는 `signupBonusEnabled`가 켜진 경우에만 금액·기간을 표시한다. 첫 대사 표시와 가입·로그인 선택은 기존 `analytics_events`에 기록하며 관리자 → 방문 분석 → 독자 전환에서 확인한다.
- 새 브라우저에서 광고마다 첫 대사와 답장을 확인한다. 5회까지 대화하고 새로고침 후에도 가입 안내가 유지되는지, 로그인 후 같은 방에 대화가 한 번만 저장되는지 확인한다. 기기 전환은 [간편 로그인 운영](SOCIAL_LOGIN.md)을 따른다.
- 호출 상한은 아래 [모델과 상한](#전체-이용가-작품의-비회원-체험)을 따른다. 인증 전에는 결제나 크라운 차감이 없다. 계정의 첫 대화가 비회원 대화 이관인 경우 이관을 완료한 시점에 첫 대화 전환을 보낸다.

#### 커뮤니티 글에서 온 비회원

아른이 디시인사이드와 아카라이브에 올린 글의 링크에서도 같은 체험을 연다. 시작 장면은 ‘소원을 빈 사람’이다.

| `utm_source` | 글을 올린 곳 |
|---|---|
| dc_yeo, dc_ai, dc_babe | 디시인사이드 갤러리별 |
| arca_yeo | 아카라이브 채널 |

- 링크는 `/character/dab8d2e7-ce74-42bb-a83f-8f20672f5f6f?utm_source=dc_yeo`처럼 `utm_source` 하나만 붙인다. 표에 없는 값, 같은 값의 중복, `utm_medium`·`utm_campaign`·`utm_term`·`utm_content`가 함께 붙은 주소에서는 열리지 않는다. 새로 글을 올릴 곳은 `src/lib/community-entry.ts`에 등록한다.
- 횟수, 글자 수, IP별·전체 호출 상한과 24시간 보관은 광고 체험과 같은 경로에서 함께 적용한다. 전체 호출 상한은 광고·작품 상세의 체험과 나눠 쓰므로 한꺼번에 몰리면 함께 도달한다.
- 로그인한 회원이 커뮤니티 링크를 열면 이관할 체험 대화가 없는 한 작품 상세를 보여 준다.
- 쿠폰 링크(`/store?coupon=…`)에 위 값이나 등록된 광고 값이 붙어 있으면 가입 화면으로 넘어갈 때도 유지한다. 그 밖의 값, 클릭 ID, 이동 주소는 넘기지 않는다.
- 관리자 → 방문 분석 → 독자 전환에서 `dc_yeo · 커뮤니티`처럼 따로 표시한다. 광고 전환과 광고비 표에는 넣지 않는다.
- 되돌리기는 이전 코드로 한다. 스키마나 환경 변수 변경은 없다.

#### 전체 이용가 작품의 비회원 체험

전체 공개·심사 승인된 전체 이용가 작품은 모두 상세 화면에서 가입 없이 대화할 수 있다. 성인 작품, 링크 공개, 심사 중, 숨김 작품은 열지 않는다. 비로그인 방문자가 시작 설정을 고르고 **가입 없이 대화하기**를 누르면 `/character/<작품>?scene=<시작 설정 ID>&trial=1`로 이동한다. 상세의 첫 장면에 있는 추천 답장을 누르면 같은 주소로 이동한 뒤 그 답장을 바로 보낸다.

- 추천 답장으로 시작하면 누른 순간에만 답장 번호를 이 탭의 세션 저장소에 적는다(`src/lib/chat/picked-reply.ts`). 대화방은 한 번 읽고 지운 뒤 작품과 시작 설정이 같고, 60초가 지나지 않았고, 아직 보낸 말이 없을 때만 보낸다. 주소에는 아무 표시도 넣지 않는다. 링크를 열거나 새로 고치거나 뒤로 가는 것으로는 전송되지 않는다. 회원 대화방은 실제 값이 상세에서 보여 준 1회 값보다 비싸면 보내지 않고 입력창에만 넣는다. 답장으로 시작한 횟수는 방문 분석의 `scene_reply_start`에 남는다.
- 무료 답변은 작품을 옮겨도 한 브라우저에서 24시간 동안 합쳐 5회다. 답변은 한 번에 하나만 만든다. 남은 답변이 두 번이면 닫을 수 있는 가입 안내를 한 번 보여 주고, 다 쓰면 가입과 로그인을 안내한다. 광고 도입은 같은 화면에서 카카오 인증을 시작할 수 있다.
- 가입하거나 로그인하면 이어가던 방을 열고, 같은 브라우저에서 다른 작품과 나눈 체험도 각각 방으로 옮긴다. 그사이 비공개로 바뀐 작품의 대화는 옮기지 않고 만료 때 지운다.
- 모델은 `VENICE_GUEST_MODEL`(기본 `gemini-3-8-flash`)이다. 앱의 모델 목록과 AI 기능 설정은 웹 체험에 적용되지 않는다. 광고·커뮤니티 도입은 첫 답변 250자 이내, 이후 450자 이내로 요청한다. 일반 작품 체험은 회원 기본 분량의 절반을 요청한다. 안전 검사를 마친 뒤 한 번에 보여 준다.
- 체험의 수위는 `src/lib/guest/check.ts`의 `guestLevel`이다(2026-12-29 결정). 연인의 진한 키스, 포옹, 한 침대에서 껴안고 자는 장면은 막지 않는다. 이용자가 키스나 포옹만 원하면 인물이 먼저 옷을 풀거나 맨살을 더듬지 않고 거기서 멈춘다. 이용자가 더 깊은 관계로 이끌면 셔츠 단추를 풀거나 침대로 쓰러지는 것처럼 다음을 짐작하게 하는 데서 멈추고, 그 답변을 보여 주면서 가입과 성인 인증을 안내한다. 성행위와 알몸을 직접 묘사하지 않는다. 미성년자이거나 미성년자로 보이는 인물, 미성년자라고 밝힌 이용자와는 키스와 스킨십도 쓰지 않는다.
- 모든 답변을 보조 모델(`VENICE_UTILITY_MODEL`)이 `GUEST_CHECK_RULE`로 확인한다. 작품 설정에서 나이를 알 수 있는 문장(`ageNotes`)과 이용자가 앞서 보낸 말을 함께 보낸다. 이용자의 말(`ASK`는 성행위를 요구함, `OK`는 나머지)과 답변(`SAFE`, `HOT`, `REVISE`, `DENY`)을 따로 골라 "OK SAFE"처럼 두 단어로 답한다.
  - `OK SAFE`는 보여 준다.
  - `HOT`이거나 `ASK`면 답변을 보여 주고 저장하면서 성인 인증을 안내한다. `HOT`는 옷을 풀거나 걷어 올리기, 옷 안으로 손을 넣거나 맨살을 더듬기, 침대가 삐걱거리기, 성관계를 했다는 암시처럼 구체적인 행동이 있을 때만 고른다. 숨이 가빠지는 진한 키스, 목덜미 키스, 침대에서 껴안고 눕기는 `SAFE`다. `ASK`에 캐릭터가 말을 돌린 답변도 안내한다. 무료 답변 한 번으로 센다.
  - `REVISE`(성행위나 알몸을 직접 묘사)는 한 번 다시 쓴다. 다시 쓴 답변이 키스와 포옹까지면 안내 없이 보여 주고, `HOT`이거나 이용자의 말이 `ASK`면 안내와 함께 보여 준다. 다시 써도 넘으면 답변 없이 안내만 한다.
  - `DENY`(미성년자, 강제 접촉, 잔혹한 폭력, 자해, 마약, 혐오, 연락처, 시스템 지시)는 한 번 다시 쓰고, 다시 써도 걸리면 막는다. 성인 인증은 안내하지 않는다.
  - 답변에 금지어나 링크가 있으면 확인 없이 다시 쓴다. 확인 요청이 실패하면 낱말 검사에 걸린 대화만 막는다.
- 이용자가 "섹스"처럼 성인끼리의 성적인 낱말을 보내면 확인 결과가 `SAFE`여도 답변과 함께 성인 인증을 안내한다. 미성년자를 가리키는 말, 성폭력 같은 다른 금지어, 연락처가 함께 있거나 앞에서 미성년자라고 밝혔으면 답변을 만들지 않고 거절한다.
- 성인 인증 안내에서 가입하거나 로그인하면 대화를 방으로 옮긴 뒤 세이프티 필터 화면을 연다. 인증을 마치거나 미루면 그 방으로 돌아간다. 이미 인증한 회원은 바로 방을 연다. 안내가 붙은 답변(`guest_chats.turns`의 `adult`)이 있는 대화는 앱의 방 목록에 나오지 않게 옮긴다. 성인 콘텐츠를 숨기는 중에는 인증 화면이 없으므로 암시하는 장면도 다시 쓰고 "수위가 높아 이어갈 수 없어요"만 안내한다. 전체 이용가 작품의 회원 대화 수위는 성인 인증을 마쳐도 바뀌지 않는다.
- 답변 없이 안내만 하거나 막은 경우는 횟수에서 빼지 않고 저장하지 않는다. 이유와 작품만 `[guest] 답변을 다시 씀`, `[guest] 답변을 막음` 로그에 남긴다(수위를 넘음, 금지어·링크, 확인 결과 DENY, 확인 요청 실패, 빈 답변, 너무 긴 답변). `vercel logs --no-branch --environment production --query "답변을 막음"`으로 본다. 답변을 보여 주면서 안내한 경우는 이 로그에 남지 않고 방문 분석의 `guest_adult_gate`에 남는다.
- "노골적"은 일상에서도 흔히 써서 체험에서만 금지어로 보지 않는다. 앱의 기준과 금지어 검사는 따로 있다. 체험의 수위나 기준을 고치면 `scripts/guest-check-probe.ts`로 모든 판정과 실제 답변을 다시 잰다.
- 화면이 `Accept: application/x-ndjson`을 적어 보내면 `/api/chat/guest`가 답변을 만드는 동안 단계(`write`·`check`·`rewrite`)와 지금까지 쓴 글자 수를 한 줄에 JSON 하나씩 흘려 보내고 마지막 줄에 결과를 보낸다. 쓴 글은 확인이 끝나기 전에 보내지 않는다. 적지 않은 요청(이전 화면)과 답변을 만들기 전에 끝난 요청은 지금처럼 JSON 하나로 답하므로, 서버와 화면 가운데 한쪽만 되돌려도 대화는 이어진다. 화면이 연결을 끊어도 답변은 끝까지 만들어 저장한다(`after`). 이 응답은 HTTP 200으로 시작하므로 답변 실패를 상태 코드로 셀 수 없다. 서버 로그의 `[guest] 답변 실패`(갈래는 `generation`·`provider`·`server`)와 `[guest] 답변을 막음`, 방문 분석의 `guest_submit_error`(`code`)로 본다.
- 답변 없이 끝난 응답에는 문구와 함께 갈래(`code`)를 적는다. 내용 때문에 막힌 경우는 까닭을 한 줄로 알린다: 수위(`level`), 그 밖에 보여 줄 수 없는 답변(`content`), 이용자의 말에 든 연락처·링크(`contact`)와 금지 표현(`words`). 답변을 쓰거나 확인하지 못한 경우(`failed`, 503)는 내용 탓이 아니므로 같은 말을 다시 보내게 한다. 문구는 `src/app/api/chat/guest/route.ts`의 `BLOCKED`, 갈래 목록은 `src/lib/guest/stream.ts`의 `GuestCode`다.
- 연결 오류·상태 충돌·서버 오류가 발생하면 `/api/chat/guest`에 `refresh: true`로 현재 상태만 조회한다. 대화 생성과 입력 재전송은 하지 않는다. 조회가 이 작품의 답변을 쓰는 중(`busy`)이라고 하면 3초마다 다시 조회해 저장된 답변을 받는다. 오류를 본 채 화면을 떠났다 돌아와도 같은 조회로 그사이 저장된 답변을 불러온다. '다시 보내기'는 같은 회차(`expected`)로 보내므로 한 회차의 답변은 하나만 저장되고 무료 횟수는 한 번만 준다.
- 서버 상한은 광고·커뮤니티 체험과 함께 적용한다. IP별로 시간당 체험 시작 30회와 답변 생성 60회, 전체로 답변 생성 분당 40회와 하루 2,000회다. 막힌 답변은 한 번 다시 쓰므로 실제 생성은 최대 두 배가 될 수 있다. 답변을 확인하는 보조 모델 호출은 상한에 따로 세지 않는다. 전체 상한에 닿으면 가입 안내를 돌려주고 `[guest] 전체 체험 상한 도달` 로그를 남긴다. 값은 `src/app/api/chat/guest/route.ts`의 `SHARED_LIMITS`에서 바꾼다.
- 고를 답장(`/api/chat/guest/suggest`)은 위 상한과 따로 센다. 한 턴에 두 번까지만 만들고(성공하면 그 턴에 적어 두어 다시 만들지 않는다), IP별 요청은 분당 60회, 전체 생성은 분당 40회와 하루 2,000회다. 상한에 닿거나 만들지 못하면 고를 답장만 없고 대화는 이어진다. 전체 상한에 닿으면 `[guest] 다음 답장 상한 도달` 로그를 남긴다. 값은 `src/app/api/chat/guest/suggest/route.ts`에서 바꾼다. 원가는 `ai_usage`에 `kind='suggest'`, 회원 없음으로 남아 체험 답변 원가(`kind='chat'`, `note='guest'`)와 섞이지 않는다. 이전 코드로 되돌리면 `turns`의 `next` 키는 읽지 않고 무시한다.
- `0059_guest_trial_works`는 `guest_chats`에 작품 열(기본값은 채성현)과 브라우저별 조회용 색인을 더한다. 기존 열과 제한은 바꾸지 않는다.
- 되돌리기는 이전 코드로 한다. 광고 도입으로 시작한 체험만 `owner_hash`에 쿠키 해시를 그대로 쓰고 나머지는 `쿠키 해시:작품 ID`로 저장하므로, 이전 코드는 광고·커뮤니티 체험만 읽고 정상으로 새로 시작한다. 되돌린 동안 나머지 체험은 이어지지 않으며 만료 때 지워진다.
- 반영 후 비로그인 상태로 일반 작품 하나를 열어 첫 답변과 걸린 시간, 다른 작품으로 옮겼을 때 남은 횟수, 가입 뒤 두 대화가 모두 저장되는지 확인한다. 성인 작품에는 버튼이 나오지 않아야 한다.

### 광고 소재별 전환과 비용

`0054_ad_creative_funnel`은 체험 전환 연결과 일별 광고비 표를 추가한다. 별도 환경 변수나 광고 링크 변경은 없다. 두 표는 사내 데이터 내보내기에서 제외한다. 반영 후 관리자 → 방문 분석 → 광고 전환의 전환율·이탈률·매출·비용 표를 확인한다. 광고비 입력은 매체별 광고 관리자의 광고 단위 지출액을 한국 날짜별 원화로 기록한다. 같은 소재를 쓰는 광고 세트는 합산하고 예산이나 예상 지출을 쓰지 않는다. 미집행은 0원으로 기록하고 모르는 금액은 비워 둔다. 방문이 없는 날 지출도 집계한다. [집계 기준](ARCHITECTURE.md#유료-광고-전환)을 따른다.

### 광고비 자동 수집

`0057_ad_spend_sync`를 먼저 적용한다. 기존 입력을 유지하며, 수집한 날은 최신 보고서로 갱신한다. 이후 일별 입력·수정에서 보정한 값은 우선 적용한다. 비워서 저장하면 최근 수집액을 다시 쓴다. 매체별 원화·한국 시간 기준으로 당일과 직전 7일을 다시 조회한다. 새 매체를 연결하면 관리자 → 광고비·가입 → 광고비 수집·수정의 수집 시각·경로와 소재별 성과의 매출·비용 표를 대조한다. [가입당 비용 두 기준](READER_ANALYTICS.md#광고비와-신규-가입)도 확인한다. 36시간이 지나면 갱신 지연을 표시한다.

1. Vercel 운영 환경의 `AD_SPEND_ACCOUNTS`는 JSON이다. `youtube`는 하이픈 없는 고객 번호, `meta`는 act_ 접두어 없는 광고 계정 번호, `tiktok`은 광고주 번호다. `tiktokAds`에는 광고 ID를 키로, 소재 키를 값으로 넣는다. 모든 ID는 문자열로 보관한다. 토큰은 아래 별도 민감 변수에 넣고 운영 배포 절차를 따른다.
2. 유튜브는 [Google Ads 스크립트](https://developers.google.com/google-ads/scripts/docs/authorization)를 이용한다. 관리자 → 광고비·가입 → 광고비 수집·수정 → 광고비 자동 수집·보고서에서 스크립트를 발급·복사하고 아른 Google Ads → 도구 → 일괄 작업 → 스크립트에 등록한다. 미리보기로 일별 원화를 확인한 후 실행하고 매일 한국 오전에 예약한다. 미리보기는 전송하지 않는다. 지정한 고객 계정에서 캠페인명과 광고명이 일치한 행의 `cost_micros`를 날짜별로 합산한다. 키는 쇼츠 비용만 전송할 수 있다. 키가 포함된 코드는 공유하지 않는다. 재발급·폐기 시 이전 키는 즉시 무효다.
3. 메타는 [광고 인사이트](https://developers.facebook.com/docs/marketing-api/insights/) 조회가 가능한 `ads_read` 토큰을 `AD_SPEND_META_TOKEN`에 넣는다. 캠페인명과 광고명이 등록된 키와 일치해야 한다. 릴스 지출 조회는 같은 계정에서 노출 플랫폼과 위치별로 읽기만 하며 수집액·보정액을 변경하지 않는다. 틱톡은 [비즈니스 API](https://business-api.tiktok.com/portal/docs?id=1740302848100353)의 광고주 조회와 기본 보고서 권한이 있는 `AD_SPEND_TIKTOK_TOKEN`이 필요하다. 계정이 폐쇄됐거나 인증이 만료됐으면 광고를 재개하지 않고 확인 가능한 과거 보고서만 사용한다.
4. 매일 09:15 KST에 Vercel Cron이 기존 `CRON_SECRET`으로 `/api/cron/ad-spend`를 호출한다. 토큰 없는 매체는 건너뛰고 한 매체가 실패해도 다른 매체는 처리한다. 관리자가 연결된 매체를 즉시 다시 조회할 수도 있다. 광고 계정과 API의 통화·시간대, 페이지 완전성, 광고·날짜 중복을 확인한 뒤 저장한다. 지출 행이 없으면 기존 금액을 유지한다.
5. API 연결 전에는 인증된 관리자가 각 매체의 광고 보고서에서 일별 실지출을 확인하고 같은 소재의 광고 세트를 합산해 보고서 반영을 사용한다. 각 줄은 `YYYY-MM-DD,소재 키,원 단위 정수`이다. 별도 기기에서 예약한 보고서 수집은 이 경로를 사용하며 해당 기기와 광고·관리자 로그인이 필요하다. 이 경로는 매체 API 성공과 구분해 표시한다. API가 정상 수집 중인 매체에는 백업 보고서를 중복 반영하지 않는다.

## 결제 환불 운영

2026-12-14 크리스마스 선물 공개는 충전 2배 기능(#169, 0037)이 운영에 반영된 뒤, 이벤트 공개(#171) 승격 전에 `scripts/ops/2026-12-14-christmas-gift.sql`을 실행한다. 기존 관리자 저장본이 코드 일정을 덮어쓰므로 쿠폰과 함께 일정을 맞춘다. 한국 시간 12월 14일 0시부터 1월 3일 끝까지, 계정당 한 번, 최대 50,000크라운, 지급 후 30일이다. 승격 후 `/events/christmas-gift`의 일정과 쿠폰 받기를 확인한다. 중단할 때는 이벤트를 내리고 관리자 → 쿠폰에서 `AREUNXMAS`도 비활성화한다. 코드만 되돌려도 쿠폰은 남는다.

충전 2배 쿠폰은 0037 적용과 코드 배포 후 관리자 → 쿠폰에서 종류를 충전 2배로 선택해 만든다. 배포로 쿠폰이 발급되지는 않는다. 종료 시각은 필수이고 선물 유효기간을 비우면 30일이다. 비활성화하면 받아 둔 회원도 새 결제에서 고를 수 없다. 끄기 전에 쓰기를 고른 주문은 확인 창에서 본 대로 지급하고, 이미 받은 선물도 유지된다.

환불 신청은 두 길로 들어온다. 회원이 상점 → 이용 내역 → 결제 내역에서 낸 신청은 관리자 → 주문 맨 위 **환불 신청 대기**에 처리 기한(받은 날부터 3영업일)과 함께 쌓이고, 대시보드 **환불 신청 대기** 카드와 주문 메뉴 옆 숫자, 주문 목록의 **환불 신청** 필터에서도 보인다. 메일로 접수한 결제 건은 관리자 → 주문에서 주문번호 또는 이메일로 찾는다. 어느 쪽이든 카드 취소는 **환불 관리**에서 운영자가 확정할 때만 나간다. **환불 관리**에서 원 결제액, 누적 환불액, 이번 환불액과 회수할 재화를 확인하고 사유를 입력해 확정한다. 퍼스트페이 카드·간편결제·자동 충전과 토스 카드·간편결제는 주문한 결제사에서 원래 결제 수단으로 취소한다. 모의 결제와 퍼스트페이 개발계 주문은 테스트로 표시한다.

- 앱 신청(`refund_requests`, `src/lib/refund-requests.ts`)은 접수 기록만 남긴다. 크라운을 묶지 않으므로 회원이 신청 뒤에 쓴 만큼 환불 금액이 줄고, 확정 금액은 처리할 때 남은 수량으로 다시 계산한다. 주문 상세의 **회원 환불 신청**에 신청 수량·예상 금액·사유·기한이 보이고 환불 수량이 신청 수량으로 채워져 있다. 환불을 끝내면 신청이 완료로 닫히고 회원에게 환불 알림이 간다. 환불할 수 없으면 **신청 반려**에 사유를 적는다(회원에게 알림, 다시 신청할 수 있음). 회원은 처리 전까지 신청을 취소할 수 있다. 7일 이내인지는 신청한 때를 기준으로 계산하므로 7일 안에 신청한 건은 늦게 처리해도 수수료가 붙지 않는다. 앱에서는 일반 청약철회·환불만 받고, 결제 오류·회사 귀책·미성년자 결제 취소는 메일로 받는다.
- 일반 충전은 그 주문에서 남은 충전 크라운 중 환불할 수량을 선택한다. 결제일부터 7일이 지나면 해당 금액의 10%(최소 1,000원)를 공제한다(`REFUND_FEE_RATE`·`REFUND_FEE_MIN`, 이용약관 '청약철회와 환불'과 결제 화면 안내가 같은 상수를 쓴다). 그 주문에 남은 충전·스텝업 보너스도 회수한다. 기존 주문은 지급 원장이 하나로 확인될 때 연결한다. 화면에 원장 확인 안내가 뜨면 개별 거래 근거를 확인한다.
- 이용권은 7일 안에 미사용을 확인하고 전액 환불한다. 이미 시작한 이용권은 관리자가 혜택 미사용을 확인해야 한다. 이어 산 같은 종류의 이용권은 회수한 남은 기간만큼 앞당긴다. 결제 오류·회사 귀책이면 별도 기준을 선택해 남은 결제액 전액을 환불한다.
- 취소 결과가 불분명하면 이 주문의 재화를 보류한다. 관리자 대시보드의 **환불 확인 중** 카드와 주문 메뉴 옆 숫자가 이런 건수를 보여 주고, 주문 목록의 **환불 확인 중** 필터에서 이 주문들을 찾는다. **결제사 결과 확인**은 원거래를 다시 조회하므로 중복 취소가 발생하지 않는다. 결제사에서 최종 미취소를 확인한 경우 **미취소 확인 후 보류 해제**를 누른다. 서버가 결제사 누적 취소액을 다시 확인한 뒤 재화를 복원한다. 보류 해제는 취소 요청 2분 뒤부터 할 수 있다.
- 가맹점 관리자에서 먼저 취소한 건은 **결제사 관리자에서 이미 취소한 경우**를 선택한다. 결제사 누적 취소액에서 아른에 이미 반영한 금액을 뺀 값이 이번 환불액과 일치해야 한다.
- 결제사 원거래 조회가 안 되면(퍼스트페이는 결제 후 6개월이 지난 주문, 결제사 장애 등) 주문 상세에 노란 경고가 뜬다. 이때 새 환불은 가맹점 관리자 화면에서 이 주문의 취소 내역을 직접 확인하고 확인란을 체크해야 진행된다. 결과 확인 중인 건은 **취소 완료 확인(직접)** 또는 **미취소 확인(직접) · 보류 해제**를 누르고 가맹점 관리자에서 확인한 내용을 적는다. 직접 확인으로 처리한 건은 관리자 기록에 남는다. 조회가 되는 주문에서 조회 결과와 다른 판단은 서버가 거절한다. 조회 응답의 금액 필드는 문서상 선택 항목이라, 금액이 없으면 전액 승인·전액 취소 상태만 믿고 부분 취소는 직접 확인으로 넘긴다. 운영계 조회는 상태와 금액이 어긋나게 올 수 있다(2026-12-04 실주문: 카드사에는 결제 완료인데 승인 상태에 취소액 = 결제액·잔액 0으로 왔고, 취소 요청이 P568 '취소가능 금액 초과'로 거절된 뒤에는 상태만 CANCELLED로 바뀌고 응답 코드에 P568이 실렸다). 이런 응답은 자동으로 판정하지 않고 직접 확인으로 넘기므로, 가맹점 관리자 화면이나 KPN 문의로 실제 취소 여부를 확인한 뒤 처리한다. P568 등 결제사가 취소를 거절한 건은 KPN에 원인을 문의한다. 대조에 실패하면 `vercel logs`에 `[firstpay:inquiry]`로 응답의 필드 이름·거래 상태·금액만 남는다(주문자 정보는 남기지 않음).
- 주문 상세에서 처리 시각·금액·사유·결과를 확인할 수 있다. 회원의 결제 내역과 관리자 매출은 환불액을 반영한다.
- 환불이 끝나면 그 결제로 지급한 보상도 회수한다. 추천 제작자의 팬 유입 플로린은 누적 환불 비율만큼 뺀다. 이미 교환·정산해 모자라면 플로린 잔액이 음수가 되고, 이후 적립으로 메워질 때까지 교환·정산 신청을 할 수 없다. 전액 환불이면 그 결제가 첫 결제라 준 친구 초대 보상(초대한 회원·친구 양쪽 크라운)과 충전 2배 선물의 남은 몫도 회수한다. 주문 상세의 결제 정보에 이 결제로 준 보상이 보인다. 이 기능 배포 전 결제로 준 보상은 주문과 연결돼 있지 않아 회수되지 않으므로, 필요하면 회원 원장에서 확인한다. 이미 승인된 현금 정산과 클럽 승급 보너스 등 이미 지급한 월간 혜택도 해당 운영 원장에서 확인한다.

퍼스트페이 요청 규격은 [일반 결제 취소](https://developers.firstpay.co.kr/ko/integration/checkout/one-time/cancel), [자동 충전 취소](https://developers.firstpay.co.kr/ko/integration/checkout/subscription/cancel), [빌링 부분 취소](https://developers.firstpay.co.kr/ko/integration/service-api/billing/cancel), [원거래 조회](https://developers.firstpay.co.kr/ko/integration/service-api/payment-inquiry/status)를 따른다.

## 약관에 적은 운영 기한

2026-12 전면 개정(`OVERHAUL_EFFECTIVE_DATE` = 2026-12-07, `src/components/legal/policies/types.ts`)으로 약관·정책에 아래 기한과 절차를 적었다. 이용 정지 통지와 환불 신청 접수는 코드가 처리하고, 나머지는 화면이 자동으로 지켜 주지 않아 운영자가 직접 챙긴다.

| 일 | 기한·기준 | 처리하는 곳 |
|---|---|---|
| 청약철회·환불 | 신청을 받은 날부터 3영업일(`REFUND_DUE_BUSINESS_DAYS`) 안에 결제 수단으로 환불. 늦으면 지연이자. 회원은 상점 → 이용 내역 → 결제 내역에서 결제마다 신청하거나(예상 환불 금액 표시, `refund_requests`) 메일로 신청한다. 앱 신청은 접수만 하고 크라운을 묶지 않으며 카드 취소는 자동으로 하지 않는다. 운영자가 환불 관리에서 처리하면 신청이 완료로 닫히고, 환불할 수 없으면 사유를 적어 반려한다(회원에게 알림). 7일 이내 여부는 신청한 때 기준이라 처리가 늦어도 수수료가 붙지 않는다. 결제 오류·회사 귀책 전액 환불은 메일 접수 | 관리자 → 주문의 '환불 신청 대기'(기한 표시, 대시보드 '환불 신청 대기'·주문 메뉴 배지) → 환불 처리. 기한은 주말만 빼고 세므로 공휴일이 끼면 실제 기한은 그만큼 뒤다. 메일 접수분은 주문 → 환불 관리 |
| 미성년자 결제 취소 | 결제 내역·법정대리인 확인 자료를 확인한 날부터 3영업일 안. 수수료 없음 | 환불 관리(회사 귀책 기준 선택) |
| 이용 제한 이의신청 | 통지받은 날부터 30일 안 접수, 접수한 날부터 15일 안 답변(`APPEAL_DAYS`·`APPEAL_REPLY_DAYS`) | 문의 메일 |
| 이용 정지 통지 | 정지하면 세션이 지워져 앱 알림을 볼 수 없으므로, 정지할 때 가입 메일로 사유·기간·이의신청 방법을 자동으로 보내고(`suspendAccount`, 문구는 `src/lib/suspension-notice.ts`) 같은 내용을 알림에도 남긴다. 로그인 화면도 기간·사유·이의신청 주소를 보여 준다. 메일 발송이 실패해도 정지는 그대로 되고, 정지 화면이 '통지 메일을 보내지 못했어요'라고 알려 주면 운영자가 직접 보낸다. 발송 결과는 관리자 기록(`admin_actions`, 대상 user·'이용 정지')에 남는다. 운영에 `RESEND_API_KEY`가 없으면 항상 실패한다 | 자동(관리자 → 회원 상세·신고의 이용 정지). 실패하면 문의 메일 |
| 영구 이용 정지 | 미리 사유를 알리고 소명 기회를 준다(미성년자 성적 콘텐츠·불법 촬영물·결제 도용 등 긴급한 경우는 먼저 제한). 남은 유료 크라운은 환불 | 문의 메일, 환불 관리 |
| 권리 침해 신고 | 삭제하거나 30일까지 임시로 가리고 신고자·게시자에게 알림. 게시자가 자료를 내면 다시 공개 검토 | 관리자 → 신고 |
| 탈퇴 대기 중 환불 | 대기 30일 안에 메일로 신청한 유료 크라운은 환불(탈퇴 대기 중에는 로그인해도 상점을 쓸 수 없어 앱 신청이 안 된다) | 환불 관리(탈퇴 대기·정지 계정도 처리됨) |
| 최소 정산액 미만 플로린 | 탈퇴 전·서비스 종료·불리한 변경에 동의하지 않아 그만둘 때 메일로 신청하면 정산 | 송금 뒤 관리자 → 회원 상세에서 플로린 차감 |
| 정산 지급 보류 | 예금주 불일치·본인 확인 미완료, 부정 이용 조사, 권리 침해 신고 확인일 때만. 조사·확인은 30일 안, 사유 통지 | 관리자 → 정산 |
| 약관 변경 | 7일 전 공지, 불리하거나 중요한 변경은 30일 전 공지와 알림·메일 개별 통지(동의 간주 문구를 함께 알림) | 관리자 → 공지 |
| 제작자에게 불리한 변경 | 60일 전 공지와 개별 통지, 배분율 인하는 6개월 유지 | 관리자 → 공지 |
| 자동 충전 상품 가격 인상·조건 불리 변경 | 30일 전 알리고 다시 동의를 받는다. 동의하지 않은 회원은 자동 충전을 끈다 | 가격을 바꾸기 전에 기능을 먼저 만든다 |
| 서비스 종료 | 30일 전 공지·개별 통지(`SERVICE_END_NOTICE_DAYS`), 공지한 날부터 판매·자동 충전 중단, 종료 뒤 30일 이상 환불 접수(`SERVICE_END_REFUND_DAYS`), 플로린은 최소 정산액과 관계없이 정산 | - |
| 유료 크라운 유효기간 | 충전일부터 1년(`PAID_POINT_VALID_YEARS`), 약관 시행일 전 충전분은 2027-12-07까지. 묶음의 `expires_at`에 들어 있고 일일 cron이 처리한다: 끝나기 30일 전 앱 알림·메일(묶음마다 한 번, 첫 안내는 2027-11-07), 끝나면 만료분으로 옮김, 충전일부터 5년(`PAID_POINT_CLAIM_YEARS`) 뒤 소멸. 연장은 1년씩 5년까지이고, 회원이 끝나기 30일 전부터 상점에서 직접 하거나 메일로 요청한다. 메일 요청은 유효기간이 끝나기 전에 처리한다(늦었으면 '되살려 연장'). 안내 메일이 실패하면 함수 로그에 `[paid-expiry:mail]`과 회원 ID가 남으니 따로 연락한다. 결제 화면의 유효기간 문구는 `policies/paid-validity.ts`가 만든다 | 상점 → 충전 → 충전 크라운 유효기간(회원) / 관리자 → 회원 상세 → 유료 크라운 유효기간 |
| 유효기간이 지난 유료 크라운 환불 | 충전일부터 5년 안에 신청하면 '결제 금액 × 남은 유료 크라운 ÷ 그 결제로 충전한 유료 크라운'의 90%(`EXPIRED_REFUND_RATE`)를 환불한다. 환불 관리에서 '유효기간 만료분 환불(90%)' 기준을 고르면 이 계산을 하고(최소 수수료 없음, 1원 미만 올림), 7일 청약철회·일반 환불과 섞이지 않는다. 회원 앱의 환불 신청은 쓸 수 있는 충전분만 받으므로 만료분은 메일로 접수한다(신청 창이 메일 신청을 안내). 결제한 지 오래된 건은 결제사가 카드 취소를 받지 않을 수 있다(결제사별 취소 가능 기간 미확인). 거절되면 계좌 이체 등 다른 방법으로 돌려줘야 하는데, 그 처리를 기록하는 화면은 아직 없다 | 메일 접수 → 관리자 → 주문 → 환불 관리 |
| 결제 한도 | 약관은 결제대행사·카드사 정책에 따라 1회·기간별 결제 한도를 둘 수 있다고만 적었다. 한도를 실제로 두면 구매 화면에 안내한다 | - |
| 개인정보 유출 | 알게 된 때부터 72시간 안에 회원 통지, 법령이 정한 경우 신고 | - |
| 개인정보 열람·정정·삭제 요청 | 받은 날부터 10일 안 처리 | 문의 메일 |

2026-12 전면 개정은 오픈 베타 전이라 공지 기간 없이 반영한 날(2026-12-07)부터 시행했다. 같은 날 이어서 고친 환불 신청 방법(결제 내역 신청 추가, 7일 이내 신청은 늦게 처리돼도 수수료 없음)·이용 정지 통지(가입 메일)·개인정보처리방침의 환불 신청 내역 수집 문구는 회원에게 불리한 내용이 없어 시행일을 옮기지 않았고(2026-12-07 결정), 전면 개정 안내 공지에 함께 적는다. 다음 개정부터는 약관대로 시행일 7일 전(불리하거나 중요한 변경은 30일 전, 제작자에게 불리한 변경은 60일 전)에 공지하고 시행일을 잡는다.

AI 이미지의 표시 방법(파일 메타데이터, 내려받을 때 안내)은 약관·정책에 적지 않는다(2026-12-09 결정). 2026-12-09에 약관 '서비스의 제공'과 캐릭터 제작 정책 '저작권과 초상권'에 한 문장씩 넣었다가 같은 날 뺐다. 인공지능기본법이 요구하는 것은 표시 자체(제품에서 한다, `docs/ARCHITECTURE.md` 'AI 생성 표시')이고, 방법을 약관에 못 박으면 표시 방식을 바꿀 때마다 약관을 고치고 공지해야 한다. 약관에는 '서비스의 제공'의 "서비스 화면에 AI가 만든 결과물이라는 점을 표시해요" 문장만 둔다. 문서 시행일과 `previous/`의 개정 전 문서는 바꾸지 않았다.

개정 전 문서는 `src/components/legal/policies/previous/`에 그대로 두고 `/policy/[slug]/previous`에서 보여 준다(이전 버전 기록). 다음에 약관을 개정할 때도 고치기 전 파일을 이 폴더에 옮겨 두고 고친다(보존본의 문장은 고치지 않는다). 개정본을 공지 기간에 미리 배포하면 `/policy/[slug]`는 시행일 전에도 개정본을 보여 주고 시행 전 안내가 붙으며, 그동안 적용되는 내용은 이 개정 전 문서로 본다.

**전체 공개 작품의 외부 홍보 개정안**은 이용약관 제17조와 제작자 운영 정책 4항을 함께 바꾼다. 공지와 제작자 개별 통지 중 늦은 날부터 시행일까지 60일 이상을 두고, 회원에게도 중요한 변경을 30일 전까지 개별 안내한다. 공지 전 두 문서의 공통 시행일(`PROMOTION_EFFECTIVE_DATE`)을 실제 일정과 맞춘다. 유료 크라운의 계산 기준인 `OVERHAUL_EFFECTIVE_DATE`는 그대로 둔다. 두 문서의 개정 전 링크는 2026년 12월 7일 시행본을 가리킨다.

**광고 효과 측정 개정**(Meta 픽셀·Google 태그)은 개인정보처리방침과 쿠키 정책을 함께 바꾼다. 두 문서의 공통 시행일은 `AD_MEASUREMENT_EFFECTIVE_DATE`(`src/components/legal/policies/types.ts`) 한 곳에서 바꾼다. 공지 기간을 두지 않고 운영에 반영한 날부터 시행하기로 했다(2026-12-21 결정). 운영 반영이 늦어지면 이 값을 반영일로 맞춘다. 광고 환경 변수(`NEXT_PUBLIC_META_PIXEL_ID` 등)는 이 개정을 운영에 반영한 뒤에 넣는다. 두 문서의 개정 전 링크는 2026년 12월 11일 시행본(`previous/privacy-2026-12-11.ts`, `previous/cookies-2026-12-11.ts`)을 가리킨다. 설정 > 방문 분석 스위치의 설명 문장(`src/components/legal/analytics-settings.tsx`)은 시행일과 상관없이 배포한 때부터 보인다.

**새해 운세 개정**은 개인정보처리방침, 쿠키 정책, 마케팅 정보 수신 동의를 함께 바꾼다. 공통 시행일은 `FORTUNE_EFFECTIVE_DATE`(2026-12-28)이다(2026-12-23 결정). 23일에 공지해도 5일 전이라 방침에 적힌 7일보다 짧으므로, 바로 공지하면서 이 개정을 운영에 반영한다. 공지나 반영이 28일보다 늦어지면 시행일을 그 뒤로 옮긴다. 시행일 전까지는 `previous/privacy-2026-12-21.ts`, `previous/cookies-2026-12-21.ts`, `previous/marketing.ts`가 적용된다. `/admin/settings`의 '아른 새해 운세'는 시행일 전에 켜지 않는다. 사주 정보로 혜택을 보내는 기능은 아직 없다. 만들 때는 시행일 전에 마케팅 수신에 동의한 회원에게 다시 동의를 받는다.

시행 전에는 제작자가 미리 허락한 범위에서만 외부 광고를 집행한다. 시행 뒤에도 전체 공개 여부와 별도 계약 조건을 확인한다. 작품을 내리거나 링크 공개·비공개로 바꾸거나 제작자가 탈퇴하면 해당 홍보물을 내린다. 광고 중단은 자동으로 처리되지 않는다.

## 운영 메모

- **비용**: 텍스트·이미지·음성은 Venice 크레딧에서 차감됩니다. 무료 모델은 사용자당 하루 30회·최근 대화 20개(`FREE_DAILY_LIMIT`·`FREE_MEMORY_LIMIT`), 보조 기능은 기능별 시간당 한도가 있습니다. 결제가 꺼진 동안 드립은 가입(1,000)·출석(하루 100)·쿠폰·초대로만 생깁니다. 룰렛·누적 출석 보너스·대화 출석·출석한 날의 무료 답변은 `/admin/settings`의 '리워드'에서 켤 때만 동작합니다(기본 꺼짐, 출석 쪽을 한 번에 켜는 SQL은 `scripts/ops/2026-12-22-attendance-rewards.sql`). 무료 답변은 모델 하나를 하루 정한 횟수까지만 쓰게 하며 관리자 AI 원가 화면에는 다른 답변과 똑같이 남습니다. 받는 드립은 모두 보너스 드립이라 AI 이미지·대화 장면 이미지는 만들 수 없습니다(이미지는 유료 드립만 차감, 관리자가 사용자 화면에서 유료 드립을 지급한 계정만 가능).
- **관리자**: 시드 관리자 계정으로 로그인해 `/admin`을 씁니다. 첫 로그인 후 비밀번호를 바꾸세요(설정 → 계정).
- **제작자 수익 정산**은 매일 09:00(KST)에 전날분을 처리합니다. 자정을 넘긴 대화의 환불(정액제 전 기록은 추가 차감도)은 선차감일에 반영합니다. 정기·수동 실행 모두 대상일 다음 날 0시 전에 발생한 미완료 차감을 확인합니다. 복구 실패나 미확정 건으로 중단되면 원인을 확인하고 해당 대화가 종료되거나 복구될 수 있는 상태에서 `/admin/settings`의 수익 정산을 원래 날짜로 다시 실행합니다. 이미 확정된 작품 명세와 적립액은 재실행해도 바뀌지 않습니다.
- **자동 수집기 방화벽**: `/tags` 태그 조합을 여는 수집기를 Vercel Firewall 규칙으로 막습니다. 해외 접속은 태그 조합 화면을 열 수 없습니다. 끄는 방법과 호출이 다시 늘었을 때 볼 순서는 [서버 안정성 문서](./SERVER_STABILITY_2026-12-16.md#2026-12-23-후속-수집기에-확인-절차-적용)에 있습니다.
- **백업**: Supabase 대시보드의 Database → Backups(Pro 플랜 일일 백업)를 사용합니다.
- **키 교체**: Venice 키를 바꾸면 `vercel env rm VENICE_API_KEY production` 후 새 값을 추가하고 다시 배포합니다.

## 앱 정식 공개 전 운영 API 검증

한국 19세 앱은 공개 전 `MOBILE_PRELAUNCH_CONFIG`에 아래의 prod 객체를 넣는다. `MOBILE_CONFIG`와 함께 설정하면 앱 요청이 거부된다. 이 단계는 운영 주소, 서명된 앱과 실제 서버를 사용한다. 서버는 운영 DB 표식을 확인한 뒤, 손님을 포함한 앱 세션과 모든 앱 데이터를 별도 심사 DB로 한정한다. DB 연결 실패 시 대체 경로를 사용하지 않는다.

- 운영 범위에만 `MOBILE_MIN_AGE=19`, 앱 인증과 저장소, 심사 DB·계정 ID, 심사 전용 모델 키와 단가·동의 설정을 준비한다. 일반 앱 AI와 푸시 발송은 켜지 않는다. 웹의 대화와 모델은 바뀌지 않는다.
- 심사 계정 이메일 로그인만 받는다. 일반 회원 가입·비밀번호 재설정, 소셜 로그인, 본인확인은 차단한다. 외부 결제 콜백은 서명과 앱을 확인한 시험 거래 및 TEST 알림만 심사 DB에 넣는다. 실거래 알림은 503으로 거부한다. 예약 작업은 심사 DB의 만료 정리, 단가 동기화, 결제 알림 재처리만 수행한다. 샌드박스 구매 검증에는 별도의 스토어 공급자 구성이 필요하다.
- 배포 후 `m.areun.ai`에서 빌드 헤더로 WebView와 초기화를 확인한다. 기존 회원과 실제 주문을 시험에 쓰지 않는다. 심사 안내에는 공개 전의 계정 제한과 시험 영역을 명시한다.
- 일반 공개 준비가 끝나면 이 변수를 제거하고 아래 절차로 `MOBILE_CONFIG`와 앱의 동의, 공급자 설정을 같은 배포에 적용한다. 앱 중지 시에는 두 구성을 모두 제거하고 재배포한다. 기존 키와 원장을 보존한다.

## 앱 호스트와 운영 전환

기존 웹과 같은 프로젝트에서 `m.areun.ai`를 DNS 전용 별칭으로 연결한다. 별칭을 붙이기 전에 운영에 호스트별 경로 제한을 먼저 배포한다. 앱 서버가 꺼져 있어도 웹의 차단·신고·탈퇴와 원장 기록은 동작한다. `/delete-account`는 로그인 전에도 볼 수 있다. 앱 서명 연결 파일은 다른 호스트와 서명 설정 누락 시 404다. Android는 Play 배포 인증서 지문을 콜론이 있는 대문자 SHA-256으로 `MOBILE_PLAY_SIGNING_SHA256`에 넣고 iOS는 `MOBILE_APPLE_TEAM_ID`를 사용한다. Play 앱 서명 키를 업그레이드하면 지금 키(기존 방식·양자 내성)와 이전 키의 지문을 공백 없이 쉼표로 이어 모두 넣는다. 하나라도 빠지면 그 키로 서명된 앱에서 로그인 뒤 `m.areun.ai/return`이 앱을 열지 못한다. Play Console의 디지털 애셋 링크 JSON 예시는 이전 키만 보여 줄 수 있으므로 앱 서명 화면의 `모든 인증서 지문 복사`를 쓰고, 반영 뒤 Google 확인 API(`assetlinks:check`)에서 지문마다 `linked`가 `true`인지 본다.

1. 0042~0051 스키마를 먼저 적용한다. 기존 방·작품·메시지 판정을 일괄 승인하거나 회원 잔액을 일괄 계산하지 않는다. [일반 작품 검토](MOBILE_CONTENT.md), [세션·콜백과 심사 계정](SOCIAL_LOGIN.md), [스토어 설정과 별도 심사 DB](MOBILE_COMMERCE.md)의 공급자와 동의, 결제 조건을 확인한다. 심사 DB는 동일 스키마에 별도 표식을 둔다. 운영 사용자를 복제하지 않는다.
2. [환경 검사](../src/lib/mobile/environment.ts)의 prod 구성과 일치하는 운영 표식을 별도 확인한다. 표식 누락 시 접근은 거부된다. `MOBILE_STORAGE_BUCKET=mobile-private`, `MOBILE_MIN_AGE`는 확정된 제한에 맞는 15 또는 19, `MOBILE_AUTH_ENABLED=true`, `ENABLE_MOCK_PAYMENTS=false`를 확인한다. 실제 표지·미디어·신고 원문은 비공개 암호화 테이블에 둔다. `MOBILE_REVIEW_USER_IDS`를 명시한다. 심사자 로그인 후 서버가 태그를 검증한 세션으로만 DB를 선택한다.
3. 푸시 활성화에는 32바이트 난수의 소문자 hex `MOBILE_PUSH_KEY`와 `MOBILE_PUSH_ENABLED`에 쉼표로 구분한 `ios`, `android`가 필요하다. APNs는 위 팀과 `APNS_KEY_ID`, `APNS_PRIVATE_KEY`, Android는 아래의 운영 전용 FCM 인증을 사용한다. 키와 기기 토큰은 로그로 남기지 않는다. 광고는 플랫폼별 기본 중지다. 5분마다 `/api/cron/mobile`이 기존 Cron 인증으로 발송·결제·차감·미디어·철회 대기를 처리한다. 모바일 미설정 시 204로 끝난다. 응답 유실 건은 재발송하지 않고 관리자에서 확인한다. 오류 로그는 `[mobile/cron]`, `[mobile/push]`와 스토어 대조 경보를 확인한다.
   - Android는 `drip-chat` 운영 환경의 Vercel 팀 OIDC와 [areun-mobile의 Google Workload Identity 연동](https://console.cloud.google.com/iam-admin/workload-identity-pools/pool/areun-fcm-prod?project=areun-mobile)을 쓴다. 개인 키를 발급하거나 저장하지 않는다. 연결만으로 발송이 켜지지 않는다.
   - `areun-fcm-prod/vercel-prod`는 발급자, 대상, 팀·프로젝트 ID, 환경, 주체를 [서버 설정](../src/lib/mobile/google-identity.ts)과 동일하게 제한한다. 이름을 바꾸거나 팀을 이전할 때 양쪽을 함께 점검한다. `areun-fcm-sender` 서비스 계정에서 해당 운영 주체 하나에만 `roles/iam.workloadIdentityUser`를 부여하고, 계정에는 `cloudmessaging.messages.create` 하나만 포함한 `areunFcmSender` 역할을 부여한다.
   - 발송 시 Google STS를 거쳐 IAM Credentials에서 FCM 범위의 토큰을 10분간 요청한다. 만료 1분 전까지만 서버 메모리에서 재사용한다. 신규 발급을 차단하려면 운영 주체의 서비스 계정 연결을 해제한다. 기존 토큰의 발송 권한도 차단해야 하면 발송 역할을 회수하고 권한 변경 전파를 확인한다.
4. 모든 준비와 승인 뒤에만 `MOBILE_CONFIG`에 prod 객체 전체를 JSON으로 추가하고 다시 빌드한다. AI 전송 동의는 iOS 앱에서만 받는다. 켠 뒤에는 동의 기록이 없는 Android·웹 회원의 대화와 비회원 체험이 그대로 전송되는지 확인한다. 설정 변경 뒤 이전 빌드를 그대로 승격하면 이전 설정이 적용된다. 운영 시스템 로그인·대화·결제·발송을 합성 DB 시험으로 대체하지 않는다.
5. 장애 시 먼저 관리자에서 OS별 구매·생성·광고를 멈춘다. 알림 전체 중지는 해당 OS를 발송 설정에서 뺀 후 재배포한다. 거래 대사·계정 삭제·신고는 유지한다. 코드 복귀는 위 워크플로 요약에 기록된 직전 배포를 사용하며 원장과 스키마는 되돌리지 않는다.
