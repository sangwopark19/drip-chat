# 간편 로그인 운영

아른은 Better Auth의 Google·카카오·Apple 제공자를 사용한다. Supabase Auth는 사용하지 않는다. 모바일 인증과 철회 기록에는 별도 DB 이행이 필요하다. **제공자 앱과 인증키는 아른 공식계정으로만 만든다.** 개인 계정·아이콘스·그랩잇 앱의 키나 OAuth 동의 화면을 재사용하지 않는다.

## 모바일 개발 환경

[모바일 개발 서버](MOBILE_IMPLEMENTATION.md)는 별도 앱 세션과 일회용 교환권을 사용합니다. 소셜 3종과 본인확인은 합성 자료로만 시험합니다. 이 문서의 웹 제공자 키를 모바일 개발 서버에 복사하면 시작이 차단됩니다.

## 모바일 정식 빌드의 인증 경로

운영 연동은 `MOBILE_AUTH_ENABLED=true`, `MOBILE_MIN_AGE=15` 또는 `19`, 운영 구성과 DB 환경 표식을 모두 대조한 뒤 열린다. 스토어에서 더 높은 등급이 나오면 높은 하한을 적용한다. 19세 설정에서는 직접 입력한 연령만으로 활동할 수 없다. 프로필 생일과 제작 유예를 나이 증빙으로 쓰지 않는다. 가입 자체는 웹과 같은 만 14세 기준이다. 하한이 콘텐츠 열람 자체에 적용되는 경우 별도 접근 제한 검토 전에는 출시하지 않는다.

모바일에 별도 앱을 만들거나 기존 웹 콜백을 지우면 기존 소셜 회원과 연결이 끊길 수 있다. 같은 공식 제공자 설정에 아래 주소를 **추가**한다. 설정을 마치기 전에는 각 공급자의 실인증을 통과로 기록하지 않는다.

| 항목 | 추가 주소와 확인할 내용 |
|---|---|
| Google | 기존 웹 클라이언트에 `https://m.areun.ai/api/mobile/browser/callback/google` 추가 |
| 카카오 | 기존 앱의 REST API 키에 `https://m.areun.ai/api/mobile/browser/callback/kakao` 추가 |
| Apple | 기존 Services ID와 기본 App ID 그룹 확인 후 `m.areun.ai`, `https://m.areun.ai/api/mobile/browser/callback/apple` 추가. 기본 App ID 서버 통지 URL은 `https://areun.ai/api/apple-login/events` |
| NICE | 기존 NICE 고정 IP 연동을 사용하고 결과 URL 및 닫기 URL로 `https://m.areun.ai/api/mobile/browser/nice/{요청번호}` 허용 확인 |
| 앱 복귀 | iOS Associated Domains와 Android App Links에서 `https://m.areun.ai/return`만 인증 복귀로 등록. 중간 페이지 `https://areun.ai/api/app-return`는 다른 도메인을 사용 |
| 비밀번호 | 웹의 `/reset-password`와 Better Auth 재설정 메일을 사용. `RESEND_API_KEY`와 검증된 `MAIL_FROM` 설정 전에는 버튼을 숨긴다. Apple 가리기 이메일 전달 설정 확인 |

- 앱의 회원가입 화면은 「필수 약관에 동의해 주세요」 체크 하나로 만 14세 이상·이용약관·개인정보 처리(iOS는 AI 정보 전송 포함) 동의를 함께 받는다. 약관 전문은 아래 작은 링크로 기본 브라우저에서 연다. 다녀와도 비밀번호를 뺀 입력과 체크는 남는다.
- 네이티브 앱이 시스템 브라우저를 열고 가입을 선택한 경우에만 필수 동의를 함께 보낸다. 시작권은 10분 안에 한 번만 유효하다. 앱 PKCE와 제공자별 OAuth state는 각각 독립적이다. Apple은 `form_post`로 돌아온다. 전용 브라우저 쿠키와 요청을 검증해 공급자 코드를 암호화한 뒤 앱으로 돌아가는 60초짜리 일회권만 URL 프래그먼트에 싣는다. 서버·프록시의 접근 로그와 분석 도구에서 인증 경로·쿼리·헤더 원문을 남기지 않는다.
- 원래 설치·세션·PKCE·state를 확인한 뒤 Better Auth로 교환한다. 웹 쿠키를 앱에 전달하지 않고 임시 세션을 지운다. 앱을 종료했거나 만료되면 새로 시작한다. 계정 연결은 같은 이메일만 허용한다. 탈퇴 신청·철회·전 기기 로그아웃은 기존 로그인 방식으로 다시 확인하고 같은 명령에 한 번만 쓸 수 있는 5분짜리 재인증권을 발급한다. 앱 비밀번호·소셜·NICE 인증에서 정산 목적은 거절한다. 제작과 연령 확인은 유지한다.
- NICE 콜백 쿼리로는 결과를 확정하지 않는다. 네이티브 복귀와 세션을 검증하고 결과 조회를 한 번 선점한다. 서버 간 조회가 끊겨 `identity_verifications.status = 'processing'`으로 남으면 같은 계정의 신규 앱 인증이 닫힌다. 운영자가 업체 거래 번호로 상태를 대조한 후에만 재처리한다. 앱의 연령 확인은 웹 성인 노출을 켜지 않는다.
- [계정 삭제 안내](https://areun.ai/delete-account)는 로그인 전 열리며, 계정 설정에서 회원 탈퇴를 신청한다. 탈퇴 시 웹·앱 세션과 광고 동의를 함께 해제한다. `0050`·`0051` 이행 후 탈퇴 대기 중인 계정의 공급자 인증 철회 요청만 암호화해 보관한다. 웹에서 탈퇴할 때 모바일 운영 구성과 인증이 모두 활성화되고 실제 운영 DB 표식이 일치하는 경우에만 철회 대기열에 등록한다. 모바일 예약 작업이 5분부터 최대 1시간 간격으로 재시도하며 24시간이 지나면 만료시킨다. 철회 대기 작업은 성공·탈퇴 철회·계정 삭제 때 제거한다. `[oauth]` 오류 건수를 확인한다. 이미 전송된 철회는 되돌아가지 않으며 로그인 시 다시 인증한다.
- Apple 서버 통지는 서명·발급자·수신자·시각을 확인한다. 이메일 릴레이 변경은 가리기 이메일 발송에 반영하고, 연결 철회나 Apple 계정 삭제가 확인되면 해당 토큰과 웹·앱 세션을 폐기한다. 아른 계정과 다른 로그인 연결, 원장은 유지한다.
- 회귀 시험은 `pnpm exec tsx --conditions=react-server --test src/lib/mobile/auth/*.test.ts`로 실행한다. 합성 키와 공급자 응답만 사용한다. 실기기 시스템 인증 복귀, NICE 등록, 실제 메일 수신, 스토어 도메인 검증과 서버 통지 도달은 별도 확인 대상이다.

참고 자료는 [Apple 인증 상태 변경](https://developer.apple.com/documentation/signinwithapple/processing-changes-for-sign-in-with-apple-accounts), [Apple 토큰 철회](https://developer.apple.com/documentation/signinwithapplerestapi/revoke-tokens), [서로 다른 도메인에서 앱으로 복귀하기](https://developer.apple.com/documentation/technotes/tn3155-debugging-universal-links), [Google OAuth 정책](https://developers.google.com/identity/protocols/oauth2/policies), [Google 토큰 철회](https://developers.google.com/identity/protocols/oauth2/web-server#tokenrevoke), [카카오 연결 끊기](https://developers.kakao.com/docs/ko/kakaologin/rest-api#unlink)다.

### 심사 전용 이메일과 예시 데이터

심사자는 정식 앱의 이메일 로그인 화면에 전용 정보를 입력한다. `@review.areun.ai`는 일반 이메일·소셜 신규 가입과 재설정에서 사용할 수 없는 도메인이다. 서버가 별도 DB에서 계정과 허용된 ID를 확인한 뒤 해당 영역의 설치 증명과 세션을 발급한다. 설치 증명이 바뀌면 로그인 전에 고른 장면의 선택권은 폐기한다. 이용 설정에서 전송에 동의한 후 작품을 다시 고르거나 최근 대화에서 이어 갈 수 있다. DB를 선택하는 메뉴나 요청 헤더는 제공하지 않는다. 심사 전용 회원에게는 외부 소셜 연결·휴대폰 인증·실기기 알림 등록을 제공하지 않는다.

[시드 도구](../scripts/mobile/review-seed.ts)는 스키마 이행을 마친 **별도의 빈 심사 프로젝트**에만 쓴다. `mobile_environment`의 단일 행은 `realm=review`, `environment_id=6d2ac19e-6ddb-47b8-b834-f9d653ded41d`여야 한다. 이 도구는 DB나 표식을 만들지 않으며 기존 회원·작품·주문·설치·모델이 하나라도 있으면 중단한다. 개발 DB나 운영 자료를 복제하지 않는다.

| 변수 | 입력 형식과 사용처 |
|---|---|
| `MOBILE_REVIEW_DATABASE_URL` | 심사 프로젝트의 공유 풀러 6543 연결 문자열. TLS 검증을 강제하며 운영 프로젝트 주소는 거부한다. 시드와 앱 서버에 각각 안전하게 설정한다. |
| `MOBILE_REVIEW_USER_IDS` | 독자·제작자·탈퇴 확인 순서로 서로 다른 UUID 세 개를 담은 JSON 배열. 앱 서버와 시드에서 같은 값을 사용한다. |
| `MOBILE_REVIEW_CREDENTIALS` | 같은 순서의 `email`과 `password` 객체 세 개를 담은 JSON 배열. 전용 주소와 각기 다른 16자 이상의 무작위 암호를 시드 실행 환경으로만 전달한다. 앱 서버와 저장소에는 두지 않는다. |
| `MOBILE_REVIEW_MODEL` | 승인된 대화 모델의 `id`와 크라운 단가 `cost`를 담은 JSON 객체. 이 값은 시드에만 쓴다. 실제 발신·비용 승인과는 별개다. |
| `MOBILE_REVIEW_IMAGE_MODEL` | 일반 장면 모델의 `id`, 크라운 단가 `cost`, 크기 지정 방식 `sizing`(`aspect` 또는 `pixel`)을 담은 JSON 객체. 1:1 이미지 지원을 확인한다. |
| `MOBILE_AI_POLICY` | 시드에는 `chat`과 `scene` 두 모델 ID만 있으면 된다. 실제 서버에는 [동의와 모델 설정](MOBILE_CONTENT.md)에 맞는 전체 승인본이 필요하다. 시드의 두 모델은 서로 달라야 하고 정책과 각각 일치해야 한다. |

심사 서버와 시드 도구는 [Supabase 루트 인증서](../src/db/supabase-review-ca.json)를 심사 DB 연결에만 사용한다. 연결 문자열에 쿼리 매개변수를 넣지 않는다. [pg의 SSL 설정](https://node-postgres.com/features/ssl)은 주소에 `sslmode`가 들어가면 지정한 인증서를 덮어쓴다. 인증서 체인과 풀러 호스트 이름을 모두 확인한다. 인증서가 바뀌거나 2031년 4월 26일 만료되기 전에 [Supabase 공식 안내](https://supabase.com/docs/guides/platform/ssl-enforcement)에 따라 새 인증서와 지문을 대조하고 심사 풀에서 검증 후 교체한다.

운영 설정을 읽지 않는 전용 셸에서만 `pnpm exec tsx --conditions=react-server scripts/mobile/review-seed.ts --apply`를 실행한다. 명령 인자나 로그에 비밀을 넣지 않는다. 합성 계정마다 3,000크라운과 성인 연령 구간을 넣고 제작자에게만 제작 확인 상태를 부여한다. 독자는 장면 기능을 시험할 수 있는 개발용 잔액을, 나머지 두 계정은 보너스를 받는다. 심사자에게 일반 작품 ‘비 오는 토요일’과 기존 대화, 검토 대기 작품 ‘마지막 수요일’을 제공한다. 실제 매출이나 가입 보상·관리자 권한을 만들지 않으며 AI 전송(iOS)과 광고 수신은 동의 전 상태다. 실사용자에게는 발급하지 않는다. 앱 심사 메모에는 이 격리 방식과 한국 휴대폰 인증을 거치지 않는 이유를 설명하고 로그인 정보는 심사자 전용 입력란에만 넣는다.

## 활성화 조건

각 제공자의 필수 환경 변수가 모두 있을 때 로그인·회원가입·설정 → 계정에 해당 버튼을 표시한다. 시크릿과 개인 키는 서버에서만 읽는다. 콘솔 등록·동의 권한 설정을 끝낸 후 운영 값을 넣고 재배포한다. 운영 반영 절차는 [DEPLOYMENT.md](./DEPLOYMENT.md#배포-절차)를 따른다.

| 제공자 | 필수 환경 변수 | 운영 Redirect / Return URL |
| --- | --- | --- |
| Google | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | `https://areun.ai/api/auth/callback/google` |
| 카카오 | `KAKAO_CLIENT_ID`, `KAKAO_CLIENT_SECRET` | `https://areun.ai/api/auth/callback/kakao` |
| Apple | `APPLE_CLIENT_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` | `https://areun.ai/api/auth/callback/apple` |

`BETTER_AUTH_URL=https://areun.ai`를 유지한다. 이전 `drip-chat.vercel.app`에서 간편 로그인을 누르면 기본 주소의 인증 화면에서 계속한다. OAuth state 쿠키와 콜백을 서로 다른 도메인에서 처리하지 않는다. 이메일 로그인과 운영 워크플로의 기존 주소 200 확인은 유지한다.

## Google

아른 공식 소유자는 `admin@areun.ai`, 전용 Cloud 프로젝트는 [`areun-auth`](https://console.cloud.google.com/auth/overview?project=areun-auth)다.

1. 아른 공식 Google 계정의 Cloud 프로젝트를 사용한다. OAuth 브랜딩은 `아른`, 홈페이지 `https://areun.ai`, 개인정보처리방침 `https://areun.ai/policy/privacy`, 이용약관 `https://areun.ai/policy/terms`, 승인된 도메인은 `areun.ai`다.
2. 대상은 외부 사용자다. 필요한 범위는 기본 OpenID Connect `openid`, `email`, `profile`뿐이다. Gmail·Drive 등 추가 데이터 권한은 요청하지 않는다.
3. 웹 애플리케이션 OAuth 클라이언트를 만들고 위 콜백을 등록한다. JavaScript origin을 등록하는 경우 `https://areun.ai`를 사용한다. 테스트를 위해 localhost를 등록할 때는 별도 개발 클라이언트를 쓴다.
4. 운영 환경 변수에 ID와 secret을 넣는다. secret은 사용자가 Vercel의 민감 값으로 직접 입력한다. 저장소·채팅·테스트 로그에 복사하지 않는다.
5. 외부 사용자가 로그인할 수 있도록 공개 상태와 검증 센터의 요구 사항을 확인한다. 테스트 사용자만 가능한 상태를 운영 완료로 취급하지 않는다.

## 카카오

1. 아른 공식 카카오계정의 [아른 비즈 앱(1695739)](https://developers.kakao.com/console/app/1695739)을 사용한다. 앱 대표 도메인은 `https://areun.ai`다. 회원번호가 앱별로 다르므로 기존 앱을 그대로 유지한다.
2. 카카오 로그인을 켠다. 앱 → 플랫폼 키 → REST API 키에서 카카오 로그인 리다이렉트 URI를 `https://areun.ai/api/auth/callback/kakao`로 등록한다. 클라이언트 시크릿을 활성화하고 REST API 키를 `KAKAO_CLIENT_ID`, 같은 키의 카카오 로그인 시크릿을 `KAKAO_CLIENT_SECRET`으로 설정한다. REST API 키와 시크릿은 Vercel Production의 Secret으로 저장한다.
3. 카카오 로그인 → 동의항목에서 이메일(`account_email`)은 필수 동의와 미등록 시 수집, 닉네임(`profile_nickname`)은 선택 동의로 설정한다. 일반 로그인과 계정 연결에서는 [추가 동의용 scope](https://devtalk.kakao.com/t/topic/117991)를 생략한다. 닉네임을 거절하면 `아른친구`로 가입하고 다음 로그인에도 닉네임 동의를 강제하지 않는다. 프로필 사진·전화번호·생일은 요청하지 않는다. 이메일을 제공하지 않으면 동의를 안내하고, 이메일이 유효하고 인증된 경우에만 새 회원을 만들거나 기존 계정에 연결한다.
4. 모바일에서 카카오톡으로 인증하려면 같은 앱의 플랫폼 키 → JavaScript 키에 JavaScript SDK 도메인 `https://areun.ai`와 카카오 로그인 리다이렉트 URI를 등록한다. 공개 JavaScript 키만 `NEXT_PUBLIC_KAKAO_JAVASCRIPT_KEY`로 설정한다. 이 값은 빌드에 포함되므로 변경하면 다시 빌드한다.
5. 일반 모바일 브라우저에서는 Better Auth가 발급한 일회용 state와 콜백을 JavaScript SDK에 전달한다. [카카오 웹뷰 연동 문서](https://developers.kakao.com/docs/ko/javascript/hybrid)에 따르면 앱 실행에 호스트 앱의 처리가 필요할 수 있다. 틱톡에서 로그인·가입을 시작할 때는 외부 브라우저를 먼저 연다. 다른 인앱 브라우저, 틱톡의 대체 로그인, 설정의 계정 연결은 인앱에서 SDK를 실행하지 않고 [카카오계정 웹 인가](https://developers.kakao.com/docs/ko/kakaologin/rest-api)를 쓴다. PC, JavaScript 키 미설정, SDK 로딩·초기화 실패 시에도 웹으로 로그인한다. 토큰 교환은 두 경로 모두 서버에서 수행한다. SDK 버전을 바꿀 때는 `src/components/auth/kakao-login.ts`의 버전과 SHA-384 무결성 값을 [공식 다운로드](https://developers.kakao.com/docs/ko/javascript/download)와 함께 대조한다.

실기기에서는 iOS Safari와 Android Chrome에서 카카오톡 인증 후 원래 브라우저로 돌아오는지, 앱을 열 수 없을 때 웹으로 이어지는지 확인한다. 카카오톡 인앱에서도 취소 후 재시도와 설정 → 계정 연결을 확인한다. `KOE006`은 사용한 플랫폼 키의 리다이렉트 URI를, `KOE205`는 동의항목 설정과 권한을 확인한다.

## Apple

1. 아른 공식 Apple Developer 계정에 유효한 개발자 멤버십이 있어야 한다. 결제·멤버십 가입·약관 동의는 소유자가 진행한다.
2. 아른 전용 App ID에 Sign in with Apple을 활성화하고, 별도 Services ID를 만들어 웹 로그인을 연결한다. Services ID가 `APPLE_CLIENT_ID`다. 도메인은 `areun.ai`, Return URL은 위 값이다. Apple은 HTTP·localhost 콜백을 허용하지 않는다.
3. 같은 App ID용 Sign in with Apple 키를 만들고 `.p8`을 안전하게 보관한다. 사용자만 `APPLE_PRIVATE_KEY`에 파일 전체를 입력하고, Team ID·Key ID도 맞춘다. 실제 줄바꿈과 리터럴 `\n` 형식을 모두 지원한다.
4. 서버 인스턴스를 초기화할 때 `.p8`로 180일짜리 ES256 client secret JWT를 만든다. 만료되는 JWT 자체를 환경 변수에 저장하지 않는다. `https://appleid.apple.com`의 `form_post` 콜백만 추가 trusted origin으로 허용한다.
5. 재로그인에서 이메일·이름이 빠지면 이미 연결된 Apple `sub`로 회원 정보를 찾는다. 처음부터 이메일이 없는 미등록 계정에는 임의 이메일을 만들지 않는다. 이메일 가리기 가입도 지원한다.
6. 메일 발송을 활성화할 때는 사용하는 발신 도메인·주소를 Apple Private Email Relay에 등록해야 가리기 이메일로 인증·재설정 메일을 전달할 수 있다.

## 가입·기존 계정 연결

- `/login`은 기존 회원의 이메일 로그인 폼을 바로 보여 준다. `/signup`은 간편 인증과 이메일 가입을 먼저 제시하고, 설정된 제공자가 없으면 이메일 폼을 바로 연다. 위쪽 전환과 하단 링크 모두 검증된 `next`를 유지한다. 제공자를 선택하면 기존 회원은 인증 직후 원래 페이지로 돌아간다. 처음 이용하는 계정은 인증한 이메일과 가입 동의를 확인한 뒤 같은 인증으로 가입과 로그인을 마친다.
- 두 경로 모두 만 14세 이상·이용약관·개인정보 수집·이용의 필수 동의를 받는다. ‘필수 항목 모두 동의’는 이 세 항목만 선택한다. 마케팅과 야간 수신은 선택 항목이며 마케팅 미동의 시 야간 수신도 미동의로 기록한다.
- 인증 시작 시 유입 코드를 OAuth state에 보관한다. 신규 가입으로 이어질 때에는 서버가 확인한 계정 정보와 원래 경로를 기존 `verification` 저장소에 암호화해 둔다. 요청은 10분간 유효하며, 동의 화면을 연 브라우저의 서명 쿠키로 한 번 사용할 수 있다. 동의 전에는 회원·세션·가입 보상을 만들지 않으며, 취소하거나 시간이 지나면 다시 간편로그인을 시작할 수 있다.
- 신규 소셜 이름은 20자 제한에 맞추고, Apple 등에서 이름을 주지 않으면 `아른친구`로 시작한다. 기존 회원의 닉네임은 덮어쓰지 않는다.
- 기존 이메일 계정과 제공자 이메일이 모두 인증된 경우에만 같은 이메일로 자동 연결할 수 있다. 미인증 기존 계정은 기존 방식으로 로그인한 뒤 설정 → 계정에서 명시적으로 연결한다. 다른 이메일 연결은 허용하지 않는다. Apple 연결은 '나의 이메일 공유'를 선택해야 기존 이메일과 맞출 수 있다.
- 가입 축하 보상은 기존 계정당 1회 규칙을 유지한다. 이용정지·탈퇴 후 재가입 제한도 그대로 적용된다.
- 운영 메일 발송이 설정되지 않은 동안에는 소셜 회원의 '비밀번호 만들기'를 표시하지 않는다. 소셜 로그인 자체는 메일 발송에 의존하지 않는다. 기존 비밀번호가 있는 회원의 비밀번호 변경은 그대로 제공한다.
- 취소·state 만료·이메일 미제공·계정 미연결 오류는 한국어로 안내하며 시작 화면의 `next`를 유지한다. 서버 메시지를 담은 `error_description`은 화면에 그대로 출력하지 않는다.

## 인앱 브라우저와 인증 복구

- [Google의 지원 브라우저](https://developers.google.com/identity/gsi/web/guides/supported-browsers)와 [OAuth 정책](https://developers.google.com/identity/protocols/oauth2/policies)을 따른다. TikTok·Pangle·X와 Android·iOS 웹뷰 표식은 Google 전환 안내와 카카오톡 SDK 실행 여부를 판단할 때 사용한다. 광고 출처로 웹뷰 여부를 추정하지 않는다. Chrome·Safari 등 일반 브라우저에서는 Google 인증을 직접 시작한다.
- [AetherWave](https://aetherwavestudio.com/kb/troubleshooting/sign-in-from-facebook-instagram.html), [한컴독스](https://support.hancomdocs.com/df0964f8-f827-48ed-96ed-b2f4b79c6053), [Bevy](https://help.bevy.com/hc/en-us/articles/27325430022039-Open-Bevy-in-a-browser-when-Google-shows-403-disallowed-useragent)의 안내처럼 같은 페이지를 지원 브라우저에서 연다. Android에서는 직접 누를 때만 [Chrome 인텐트](https://developer.chrome.com/docs/android/intents)를 요청한다. iPhone 인스타그램 밖의 iPhone 앱과 외부 앱 이동을 막는 웹뷰에서는 메뉴로 열도록 안내한다. 현재 주소가 정리한 주소와 일치할 때만 메뉴를 안내한다. 메뉴를 쓸 수 없거나 주소 변경이 반영되지 않으면 정리한 주소만 복사한다. 이메일은 앱에서 그대로 선택할 수 있다.
- Apple도 앱 안 브라우저에서는 바로 인증하지 않고 Google과 같은 방법으로 외부 브라우저에서 이어 간다. 앱 안에서는 Face ID 화면이 뜨지 않고 패스키도 동작하지 않아 Apple 계정·비밀번호·인증 번호를 직접 입력해야 한다([Apple 답변](https://developer.apple.com/forums/thread/762420)). 2026-11-12 도입 뒤 12-28까지 인스타그램 앱 안에서 Apple 인증을 마친 사람은 없었다. 전환 링크는 `open=apple`이다.
- iPhone 인스타그램에서는 Apple·Google 버튼을 누른 순간 `instagram://extbrowser/?url=<주소>`로 기본 브라우저(대개 Safari)를 바로 연다. 인스타그램이 문서로 공개하지 않은 주소다. [2026-09-10에 인스타그램 445.0·iOS 27에서 확인했다는 기록](https://github.com/shalanah/inapp-debugger/pull/23)이 있고, 아른도 2026-12-28 운영에서 실제 iPhone 인스타그램으로 Safari가 열려 Apple 인증·신규 동의·가입 완료까지 이어지는 것을 확인했다(기종과 앱 버전은 남기지 못했고 Google은 따로 시험하지 않았다). 공개된 주소가 아니므로 언제든 막힐 수 있다. 막히면 화면이 그대로 남으므로 메뉴 안내와 주소 복사를 항상 함께 펼친다. `auth_apple_safari_open`·`auth_safari_open`에 비해 `auth_apple_resume`·`auth_google_resume`이 거의 없으면 막힌 것으로 보고 `auth-entry.ts`의 `INSTAGRAM_OPENS_SAFARI`를 `false`로 바꿔 반영한다. 스레드·페이스북·TikTok에는 쓰지 않는다. 예전 방식인 `x-safari-https`는 인스타그램이 막는다는 보고가 있어 쓰지 않는다.
- 체험 대화를 마치면 광고 도입뿐 아니라 모든 작품에서 카카오 사용 설정과 앱 환경을 확인해 바로 인증 버튼을 표시한다. 다른 작품에서 횟수를 다 써 이 작품의 대화가 없으면 문구가 ‘카카오로 대화 시작하기’로 바뀐다. 인스타그램·유튜브 앱에서는 카카오 웹 인증을 우선한다. 외부 브라우저가 필요한 틱톡과 인증 도메인이 다른 주소에서는 원래 가입 화면을 먼저 열어 이어받기 표를 만든다. 카카오를 직접 선택해도 신규 회원의 동의 절차는 동일하다.
- 비회원 체험 대화의 복귀 경로는 `/chat/guest?resume=<UUID>`다. 이 번호만으로 대화를 열 수 없다. 같은 브라우저에서는 임시 대화 쿠키를 확인해 자동으로 이어간다. 다른 브라우저에서는 아래 이어받기 표로 자동으로 이어가고, 표가 없거나 만료됐을 때만 원래 가입·로그인 화면의 ‘다른 브라우저에서 대화가 안 이어지나요?’에 접어 둔 8자리 번호를 받는다. 번호는 주소·방문 분석에 넣지 않는다. 10분에 대화별 6번, 회원별 12번으로 시도를 제한한다.
- 이어받기 표는 앱 안 브라우저의 가입·로그인 화면이 외부 브라우저 주소에 붙이는 `pass` 값이다. 바로 열기, Chrome 인텐트, 앱 메뉴, 주소 복사와 인증 도메인 이동이 모두 같은 주소를 쓴다. 체험을 시작한 쿠키가 있는 화면에서만 만들고, 대화 ID와 만료 시각(화면을 연 뒤 1시간)을 서버 비밀값으로 서명한다. DB에는 저장하지 않는다. 도착하면 `src/proxy.ts`가 HttpOnly 쿠키(`areun-guest-pass`)로 옮기고 표를 뺀 주소로 다시 열어 주소창과 방문 분석에 남지 않는다. 앱 안 화면의 주소에는 메뉴로 열 수 있게 표가 남고, 호스팅의 요청 기록에도 처음 연 주소가 남는다. 링크 미리보기가 먼저 열어도 표는 소모되지 않는다.
- 이어받기 표로는 로그인할 수 없고 그 대화 하나만 옮길 수 있다. 처음 가져간 계정만 대화를 갖고 다른 계정은 만료 안내를 본다. 표를 만든 뒤 로그인한 계정은 바로 이어지고, 이미 로그인돼 있던 브라우저는 남이 보낸 주소를 열었을 수도 있어 ‘이 계정에서 이어가기’를 한 번 누르게 한다. 주소를 복사하면 다른 사람에게 보내지 말라고 안내한다.
- 인증 도메인의 주소를 재구성한다. 공개 쿠폰 `AREUNXMAS`의 상점 링크와 크리스마스 이벤트 페이지는 경로를 유지하고 다른 쿠폰은 리워드 탭으로 보낸다. 공식 작품과 제작자 작품 모두 비로그인 접근이 가능한 전체 공개·전체 이용가 작품일 때만 작품 ID와 선택한 장면 순번을 보낸다. 일반 대화의 새 링크는 공개 작품과 시작 설정에서 만든 장면 코드도 함께 보낸다. 표시 순서가 바뀌면 코드와 일치하는 장면을 우선하고 사라졌으면 상세에서 다시 선택한다. 독자가 친구 초대 담기를 선택한 경우에는 초대한 제작자의 공개 작품 ID만 추가한다. 로그인 후 두 작품의 접근과 차단을 다시 확인하며 초대 등록은 방에서 직접 선택한다. 링크 공개·운영자 숨김·성인 작품은 제외한다. 새 브라우저에서 노출 조건과 장면을 재확인하고 로그인 전이면 새 대화 시작 표를 발급한다. 이미 로그인된 브라우저는 새 방을 만들지 않고 작품 상세에서 해당 장면을 선택한다. 선택한 설정이 삭제됐다면 첫 설정으로 대체해 대화 시작 표를 발급하지 않는다. 비회원 대화의 이어받기 표를 빼면 원본 대화 시작 표, 이메일, 인증 코드, 임의 쿼리, 방문자·클릭 식별자를 전환 링크에 넣지 않는다.
- 틱톡 앱 표식이 있는 로그인·가입 화면에서 카카오를 누르면 Android는 Chrome 열기를 시도하고 iOS는 브라우저로 여는 방법을 안내한다. Google 사용 설정과 독립적으로 동작한다. 이동이 막히거나 틱톡 안에서 다시 열리면 메뉴·주소 복사 또는 ‘이 화면에서 카카오계정으로 로그인’을 이용할 수 있다. 이 단계까지는 외부 인증용 state와 쿠키를 만들지 않는다.
- 전환 링크의 `open=kakao`·`open=google`·`open=apple`은 해당 버튼을 맨 위에 보여 주는 표식이다. [카카오 SDK 안내](https://devtalk.kakao.com/t/sdk/141471)에 따라 화면 로드만으로 앱을 실행하지 않는다. 일반 모바일 브라우저에서 ‘카카오톡으로 로그인’을 누르면 새 인증을 요청하고 카카오톡을 호출한다. 앱 호출에 실패하면 카카오계정 웹 로그인으로 재시도할 수 있다. 인증, 신규 동의, 가입, 작품 또는 쿠폰 이용은 열린 브라우저에서 마치며 웹뷰에 로그인 세션을 전송하지 않는다.
- 분석이 켜진 틱톡 크리스마스 캠페인의 선물상자 소재는 카카오와 Google 모두 `utm_content=ugc_box_a` 또는 `ugc_box_b`를 유지하고 `utm_term=browser_switch`로 전환을 구분한다. 등록한 쇼츠와 릴스도 공개 소재와 `utm_term=browser_switch`를 유지한다. 포스타입 등 등록된 캠페인의 미등록 소재는 `utm_content=browser_switch`로 표시한다. 등록된 커뮤니티 글은 `utm_source`를 유지하고 `utm_content=browser_switch`를 붙인다. 일반 장면 공유는 `scene_share`의 공개 배포 코드와 일치하는 출처 코드만 옮기며 초대 코드나 계정 ID를 포함하지 않는다. 원본 검색어, 클릭 ID, 브라우저 ID는 옮기지 않는다. 분석을 끈 경우 전환 주소에 광고 표식을 붙이지 않는다.
- 모든 제공자에서 Better Auth로 인가 주소를 발급받은 뒤 제공자별 HTTPS 주소, 현재 출처의 콜백, 하나의 state를 검사하고 이동한다. 앱이 웹 이동을 무시하거나 카카오톡이 열리지 않으면 취소할 수 있다. 카카오톡 호출 이후에는 웹으로 계속할 수 있으며, 선택 시 새 state를 발급받는다. SDK 거절·무응답을 이유로 같은 인가 주소를 자동으로 다시 호출하지 않는다.
- 요청은 20초, SDK 로드 대기는 3초, 로그인·가입에서 카카오톡을 호출했는데 원 화면이 계속 보이면 5초 후 대기를 해제한다. 웹 이동과 계정 연결의 대기 시간은 12초다. 앱 전환 시 숨겨진 시간은 세지 않는다. 화면이 다시 보이면 콜백이 이동할 수 있도록 2초 기다리고 뒤로 가기 캐시로 돌아오면 즉시 진행 표시를 해제한다. 이전 시도의 늦은 응답은 새 시도의 화면을 바꾸지 않는다.
- 카카오톡 호출 오류·대기 초과·대기 취소·앱에서 돌아온 뒤에는 ‘카카오계정으로 웹에서 계속하기’를 먼저 보여 준다. 모바일에서 앱으로 재시도할 수도 있다. 둘 다 직접 눌러 새 인증을 요청하며 원래 이어가려던 화면을 유지한다. 같은 탭의 로그인·가입 화면을 다시 열 때만 참고하도록 웹 버튼 우선 표시의 만료 시각을 10분간 `sessionStorage`에 둔다. 저장소가 차단돼도 현재 화면에서는 선택할 수 있다. 계정이나 인증 상태는 저장하지 않는다.
- 쿠폰을 받으러 온 경로에서는 돌아가면 쿠폰이 바로 들어온다는 안내와 가입 선물을 구분한다. 메일 발송 설정이 켜져 있으면 쿠폰을 받을 때 이메일 인증이 필요하다. 신규 가입 선물은 지급 설정이 켜진 경우에만 표시한다. 크리스마스 쿠폰은 공개 행사와 버튼이 유효할 때만 충전 조건을 안내한다.

## 인증 행동 집계

기존 방문 분석 설정을 따른다. 새 이벤트는 이름만 보내고 이메일·인증 주소·쿠폰·입력값·오류 내용은 속성으로 전송하지 않는다. 설정의 기존 계정 연결은 제외한다.

| 이벤트 | 시점 |
| --- | --- |
| `auth_login_form` | 소셜 가입 동의 화면과 구분한 로그인 폼 표시 |
| `auth_email_attempt` / `auth_email_error` | 필수 동의와 입력 검사를 통과한 이메일 가입 제출 / 요청 실패 |
| `auth_google_start` / `auth_kakao_start` / `auth_apple_start` | 해당 서비스 인증 요청 직전 |
| `auth_kakao_web` / `auth_kakao_talk` | 카카오계정 웹 이동 / 카카오톡 SDK 호출 시도 |
| `auth_google_redirect` / `auth_apple_redirect` | 인가 주소 검증 후 제공자 웹 이동 시도 |
| `auth_social_request_error` | 요청 실패, 인가 주소 누락·검증 실패 |
| `auth_social_redirect_error` / `auth_kakao_talk_error` | 웹 이동 / SDK 호출 예외 또는 화면에 남아 대기 제한 도달 |
| `auth_kakao_talk_timeout` / `auth_kakao_talk_rejected` | 카카오톡 호출 뒤 화면 유지 / 호출 예외·거절. 기존 `auth_kakao_talk_error`의 세부 분류로, 합산하지 않는다. 앱 설치 여부나 인증 제공자의 장애를 의미하지 않는다. |
| `auth_social_cancel` / `auth_social_return` | 아른 화면에서 명시적 취소 / 이전 화면 복구·앱 전환 후 원 화면 대기 해제 |
| `auth_kakao_web_retry` | 카카오톡 시도 후 웹 재시도 선택. 새 인증 요청도 집계 |
| `auth_google_resume` / `auth_kakao_resume` / `auth_apple_resume` | 일반 브라우저에서 전환 링크의 Google / 카카오 / Apple 우선 버튼 표시 |
| `auth_kakao_browser_guide` / `auth_kakao_chrome_open` | 카카오 외부 브라우저 안내 선택 / Android Chrome 열기 시도 |
| `auth_apple_browser_guide` / `auth_apple_chrome_open` / `auth_apple_safari_open` | 앱에서 Apple 안내 선택 / Android Chrome 열기 시도 / iPhone 인스타그램 Safari 열기 시도 |
| `auth_social_error` | 간편 인증 요청·이동 실패, 취소 등 오류 화면 표시, 가입 처리 실패 |
| `auth_social_consent` / `auth_social_complete` | 신규 간편 가입 동의 화면 표시 / 동의 후 완료 응답 수신 |
| `auth_browser_guide` / `auth_chrome_open` / `auth_safari_open` | 앱에서 Google 안내 선택 / Android Chrome 열기 시도 / iPhone 인스타그램 Safari 열기 시도 |
| `auth_browser_copy` | 주소 쓰기 성공 |

기존 이메일 가입 완료 `sign_up`과 로그인 `login` 이벤트는 그대로 둔다. 이동 시도는 제공자 화면 도착을 보증하지 않는다. 뒤로 가기나 복사로 차단·성공을 판단하지 않는다. 오류 합계에는 단계별 오류가 포함돼 중복 합산하지 않는다. 신규 회원 수는 실제 계정 생성 기록으로 확인한다.

## 콜백 결과 확인

- [독자 전환](READER_ANALYTICS.md)에서 제공자·기기 종류별 서버 복귀 일계를 확인하고 운영 로그에서 `[social-callback]`을 검색한다. Google·카카오·Apple의 콜백을 처리한 뒤 고정된 제공자 이름과 응답 유형만 기록한다. Apple의 중간 POST → GET 전환은 제외한다. 모든 사이트의 요청 단위이며 계정 연결도 포함될 수 있다. 광고 브라우저 수와 직접 나눠 성공률을 계산하지 않는다.
- `consent`는 신규 동의 쿠키 발급, `session`은 세션 쿠키 발급이다. 실제 화면 도달·쿠키 저장과 가입 여부는 각각 동의 화면 이벤트와 회원 생성 기록으로 확인한다. `denied`는 접근 거부, `state`는 인증 상태 오류, `provider_error`는 기타 오류 리다이렉트, `server_error`는 5xx 응답, `other`는 분류 불가다. 응답을 만들지 못한 예외는 서버 오류 로그를 따로 본다.
- 분석 식별자와 연결하지 않는다. 주소·쿠키 값·인가 코드·개인정보·오류 원문은 이 진단 로그에 남기지 않는다. Better Auth의 쿠키 설정을 변경할 때는 세션·가입 동의 판정 테스트도 확인한다.
- Apple 설정이 맞는지는 계정 없이도 확인할 수 있다. `/api/auth/sign-in/social`이 준 주소에서 Apple 로그인 화면이 오류 없이 열리면 Services ID와 콜백 주소가 맞는 것이다. 이어서 그 state와 쿠키에 가짜 `code`를 붙여 콜백을 부르고 운영 로그의 Better Auth 오류를 본다. `invalid_grant`면 키·Team ID·Key ID가 받아들여진 것이고 `invalid_client`면 이 값이 틀린 것이다.

## 검증

`pnpm test`에는 메모리 PGlite와 실제 Better Auth handler를 사용한 간편 로그인 통합 테스트가 포함된다. 제공자의 토큰·프로필 응답만 모의 처리하므로 실제 공식계정 콘솔 승인이나 외부 로그인 성공을 대신하지 않는다.

틱톡 실기기 점검에서는 Android의 Chrome 전환과 iOS의 메뉴 열기, 앱 안에서 다시 열리는 경우의 대체 로그인, 카카오톡 인증 후 같은 브라우저 복귀를 확인한다. 관리자 광고 전환에서 선물상자 A·B의 전환 링크와 실제 가입을 구분하고 과거 공통 링크에 소재를 소급하지 않는다.

운영 활성화 후에는 제공자별로 로그인 화면에서 첫 인증 → 가입 동의 → 원래 페이지 복귀 → 로그아웃 → 재로그인을 확인한다. 가입 동의 취소와 기존 이메일 계정 연결도 실제 브라우저로 확인한다. Apple은 HTTPS의 POST 콜백과 이메일 가리기·재로그인도 확인한다. 운영 검증에서 생긴 실제 회원이나 로그인 연결은 소유자 동의 없이 삭제하지 않는다.

## 공식 문서

- [Better Auth Google](https://www.better-auth.com/docs/authentication/google)
- [Better Auth Kakao](https://www.better-auth.com/docs/authentication/kakao)
- [카카오 로그인 설정](https://developers.kakao.com/docs/ko/kakaologin/prerequisite)
- [카카오톡 간편로그인](https://developers.kakao.com/docs/ko/kakaologin/js)
- [카카오 로그인 REST API](https://developers.kakao.com/docs/ko/kakaologin/rest-api)
- [Better Auth Apple](https://www.better-auth.com/docs/authentication/apple)
- [Better Auth 계정 연결](https://www.better-auth.com/docs/concepts/users-accounts#account-linking)
- [Apple 웹 로그인 구성](https://developer.apple.com/help/account/capabilities/configure-sign-in-with-apple-for-the-web/)
