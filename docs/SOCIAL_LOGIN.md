# 간편 로그인 운영

아른은 Better Auth의 Google·카카오·Apple 제공자를 사용한다. Supabase Auth 설정은 사용하지 않으며 DB 스키마 변경도 없다. **제공자 앱과 인증키는 아른 공식계정으로만 만든다.** 개인 계정·아이콘스·그랩잇 앱의 키나 OAuth 동의 화면을 재사용하지 않는다.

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
5. 일반 모바일 브라우저에서는 Better Auth가 발급한 일회용 state와 콜백을 JavaScript SDK에 전달한다. [카카오 웹뷰 연동 문서](https://developers.kakao.com/docs/ko/javascript/hybrid)에 따르면 앱 실행에 호스트 앱의 처리가 필요할 수 있다. TikTok·Pangle 등 감지된 인앱 브라우저에서는 SDK를 불러오지 않고 [카카오계정 웹 인가](https://developers.kakao.com/docs/ko/kakaologin/rest-api)로 바로 이동한다. PC, JavaScript 키 미설정, SDK 로딩·초기화 실패 시에도 웹으로 로그인한다. 토큰 교환은 두 경로 모두 서버에서 수행한다. SDK 버전을 바꿀 때는 `src/components/auth/kakao-login.ts`의 버전과 SHA-384 무결성 값을 [공식 다운로드](https://developers.kakao.com/docs/ko/javascript/download)와 함께 대조한다.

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
- [AetherWave](https://aetherwavestudio.com/kb/troubleshooting/sign-in-from-facebook-instagram.html), [한컴독스](https://support.hancomdocs.com/df0964f8-f827-48ed-96ed-b2f4b79c6053), [Bevy](https://help.bevy.com/hc/en-us/articles/27325430022039-Open-Bevy-in-a-browser-when-Google-shows-403-disallowed-useragent)의 안내처럼 같은 페이지를 지원 브라우저에서 연다. Android에서는 직접 누를 때만 [Chrome 인텐트](https://developer.chrome.com/docs/android/intents)를 요청한다. iPhone과 외부 앱 이동을 막는 웹뷰에서는 메뉴로 열도록 안내한다. 현재 주소가 정리한 주소와 일치할 때만 메뉴를 안내한다. 메뉴를 쓸 수 없거나 주소 변경이 반영되지 않으면 정리한 주소만 복사한다. 이메일과 설정된 카카오는 앱에서 바로 선택할 수 있다.
- 인증 도메인의 주소를 재구성한다. 공개 쿠폰 `AREUNXMAS`는 코드까지 유지하고 다른 쿠폰은 리워드 탭으로 보낸다. 비로그인 접근을 허용하는 전체 이용가 공개 공식 작품만 ID와 선택한 장면 순번을 보낸다. 새 브라우저에서 노출 조건과 장면을 재확인하고 로그인 전이면 새 대화 시작 표를 발급한다. 이미 로그인된 브라우저는 작품 상세로 이동한다. 원본 대화 시작 표, 이메일, 인증 코드, 임의 쿼리, 방문자·클릭 식별자를 전환 링크에 넣지 않는다.
- Google 전환 링크의 `open=google`은 안내용이다. 일반 브라우저에서 Google 버튼을 맨 위에 놓고 사용자가 누르면 그 브라우저에서 새 인증을 시작한다. 웹뷰에서 다시 열린 경우에는 외부 브라우저 안내를 유지한다. 인증과 동의, 가입, 작품 또는 쿠폰 이용은 열린 브라우저에서 마친다. 웹뷰에 로그인 세션을 전송하지 않는다.
- 모든 제공자에서 Better Auth로 인가 주소를 발급받은 뒤 제공자별 HTTPS 주소, 현재 출처의 콜백, 하나의 state를 검사하고 이동한다. 앱이 웹 이동을 무시하거나 카카오톡이 열리지 않으면 취소할 수 있다. 카카오톡 호출 이후에는 웹으로 계속할 수 있으며, 선택 시 새 state를 발급받는다. SDK 거절·무응답을 이유로 같은 인가 주소를 자동으로 다시 호출하지 않는다.
- 요청은 20초, SDK 로드 대기는 3초, 제공자 이동 시도 후 원 화면이 계속 보일 때의 대기는 12초로 제한한다. 앱 전환 시 숨겨진 시간은 세지 않는다. 화면이 다시 보이면 콜백이 이동할 수 있도록 2초 기다리고 뒤로 가기 캐시로 돌아오면 즉시 진행 표시를 해제한다. 이전 시도의 늦은 응답은 새 시도의 화면을 바꾸지 않는다.
- 쿠폰 화면으로 돌아가는 경로에서는 상점에서 등록하는 단계와 가입 선물을 구분한다. 메일 발송 설정이 켜져 있으면 쿠폰 등록에 이메일 인증이 필요하다. 신규 가입 선물은 지급 설정이 켜진 경우에만 표시한다. 크리스마스 쿠폰은 공개 행사와 버튼이 유효할 때만 충전 조건을 안내한다.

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
| `auth_social_cancel` / `auth_social_return` | 아른 화면에서 명시적 취소 / 이전 화면 복구·앱 전환 후 원 화면 대기 해제 |
| `auth_kakao_web_retry` | 카카오톡 시도 후 웹 재시도 선택. 새 인증 요청도 집계 |
| `auth_google_resume` | 일반 브라우저에서 전환 링크의 Google 우선 버튼 표시 |
| `auth_social_error` | 간편 인증 요청·이동 실패, 취소 등 오류 화면 표시, 가입 처리 실패 |
| `auth_social_consent` / `auth_social_complete` | 신규 간편 가입 동의 화면 표시 / 동의 후 완료 응답 수신 |
| `auth_browser_guide` / `auth_chrome_open` | 앱에서 Google 안내 선택 / Android Chrome 열기 시도 |
| `auth_browser_copy` | 주소 쓰기 성공 |

기존 이메일 가입 완료 `sign_up`과 로그인 `login` 이벤트는 그대로 둔다. 이동 시도는 제공자 화면 도착을 보증하지 않는다. 뒤로 가기나 복사로 차단·성공을 판단하지 않는다. 오류 합계에는 단계별 오류가 포함돼 중복 합산하지 않는다. 신규 회원 수는 실제 계정 생성 기록으로 확인한다.

## 콜백 결과 확인

- 운영 로그에서 `[social-callback]`을 검색한다. Google·카카오·Apple의 콜백을 처리한 뒤 고정된 제공자 이름과 응답 유형만 기록한다. Apple의 중간 POST → GET 전환은 제외한다. 모든 사이트의 요청 단위이며 계정 연결도 포함될 수 있다. 광고 브라우저 수와 직접 나눠 성공률을 계산하지 않는다.
- `consent`는 신규 동의 쿠키 발급, `session`은 세션 쿠키 발급이다. 실제 화면 도달·쿠키 저장과 가입 여부는 각각 동의 화면 이벤트와 회원 생성 기록으로 확인한다. `denied`는 접근 거부, `state`는 인증 상태 오류, `provider_error`는 기타 오류 리다이렉트, `server_error`는 5xx 응답, `other`는 분류 불가다. 응답을 만들지 못한 예외는 서버 오류 로그를 따로 본다.
- 분석 식별자와 연결하지 않는다. 주소·쿠키 값·인가 코드·개인정보·오류 원문은 이 진단 로그에 남기지 않는다. Better Auth의 쿠키 설정을 변경할 때는 세션·가입 동의 판정 테스트도 확인한다.

## 검증

`pnpm test`에는 메모리 PGlite와 실제 Better Auth handler를 사용한 간편 로그인 통합 테스트가 포함된다. 제공자의 토큰·프로필 응답만 모의 처리하므로 실제 공식계정 콘솔 승인이나 외부 로그인 성공을 대신하지 않는다.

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
