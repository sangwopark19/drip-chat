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
5. 모바일에서 버튼을 누르면 Better Auth가 발급한 일회용 state와 콜백을 JavaScript SDK에 전달한다. PC, JavaScript 키 미설정, SDK 로딩·초기화 실패 시에는 웹으로 로그인한다. 토큰 교환은 두 경로 모두 서버에서 수행한다. SDK 버전을 바꿀 때는 `src/components/auth/kakao-login.ts`의 버전과 SHA-384 무결성 값을 [공식 다운로드](https://developers.kakao.com/docs/ko/javascript/download)와 함께 대조한다.

실기기에서는 iOS Safari와 Android Chrome에서 카카오톡 인증 후 원래 브라우저로 돌아오는지, 앱을 열 수 없을 때 웹으로 이어지는지 확인한다. 카카오톡 인앱에서도 취소 후 재시도와 설정 → 계정 연결을 확인한다. `KOE006`은 사용한 플랫폼 키의 리다이렉트 URI를, `KOE205`는 동의항목 설정과 권한을 확인한다.

## Apple

1. 아른 공식 Apple Developer 계정에 유효한 개발자 멤버십이 있어야 한다. 결제·멤버십 가입·약관 동의는 소유자가 진행한다.
2. 아른 전용 App ID에 Sign in with Apple을 활성화하고, 별도 Services ID를 만들어 웹 로그인을 연결한다. Services ID가 `APPLE_CLIENT_ID`다. 도메인은 `areun.ai`, Return URL은 위 값이다. Apple은 HTTP·localhost 콜백을 허용하지 않는다.
3. 같은 App ID용 Sign in with Apple 키를 만들고 `.p8`을 안전하게 보관한다. 사용자만 `APPLE_PRIVATE_KEY`에 파일 전체를 입력하고, Team ID·Key ID도 맞춘다. 실제 줄바꿈과 리터럴 `\n` 형식을 모두 지원한다.
4. 서버 인스턴스를 초기화할 때 `.p8`로 180일짜리 ES256 client secret JWT를 만든다. 만료되는 JWT 자체를 환경 변수에 저장하지 않는다. `https://appleid.apple.com`의 `form_post` 콜백만 추가 trusted origin으로 허용한다.
5. 재로그인에서 이메일·이름이 빠지면 이미 연결된 Apple `sub`로 회원 정보를 찾는다. 처음부터 이메일이 없는 미등록 계정에는 임의 이메일을 만들지 않는다. 이메일 가리기 가입도 지원한다.
6. 메일 발송을 활성화할 때는 사용하는 발신 도메인·주소를 Apple Private Email Relay에 등록해야 가리기 이메일로 인증·재설정 메일을 전달할 수 있다.

## 가입·기존 계정 연결

- 로그인·회원가입 화면 모두 같은 간편 로그인 버튼을 사용한다. 제공자를 선택하면 기존 회원은 인증 직후 원래 페이지로 돌아간다. 처음 이용하는 계정은 인증한 이메일과 가입 동의를 확인한 뒤 같은 인증으로 가입과 로그인을 마친다.
- 두 경로 모두 만 14세 이상·이용약관·개인정보 수집·이용의 필수 동의를 받는다. 마케팅과 야간 수신은 선택 항목이며 마케팅 미동의 시 야간 수신도 미동의로 기록한다.
- 인증 시작 시 유입 코드를 OAuth state에 보관한다. 신규 가입으로 이어질 때에는 서버가 확인한 계정 정보와 원래 경로를 기존 `verification` 저장소에 암호화해 둔다. 요청은 10분간 유효하며, 동의 화면을 연 브라우저의 서명 쿠키로 한 번 사용할 수 있다. 동의 전에는 회원·세션·가입 보상을 만들지 않으며, 취소하거나 시간이 지나면 다시 간편로그인을 시작할 수 있다.
- 신규 소셜 이름은 20자 제한에 맞추고, Apple 등에서 이름을 주지 않으면 `아른친구`로 시작한다. 기존 회원의 닉네임은 덮어쓰지 않는다.
- 기존 이메일 계정과 제공자 이메일이 모두 인증된 경우에만 같은 이메일로 자동 연결할 수 있다. 미인증 기존 계정은 기존 방식으로 로그인한 뒤 설정 → 계정에서 명시적으로 연결한다. 다른 이메일 연결은 허용하지 않는다. Apple 연결은 '나의 이메일 공유'를 선택해야 기존 이메일과 맞출 수 있다.
- 가입 축하 보상은 기존 계정당 1회 규칙을 유지한다. 이용정지·탈퇴 후 재가입 제한도 그대로 적용된다.
- 운영 메일 발송이 설정되지 않은 동안에는 소셜 회원의 '비밀번호 만들기'를 표시하지 않는다. 소셜 로그인 자체는 메일 발송에 의존하지 않는다. 기존 비밀번호가 있는 회원의 비밀번호 변경은 그대로 제공한다.
- 취소·state 만료·이메일 미제공·계정 미연결 오류는 한국어로 안내하며 시작 화면의 `next`를 유지한다. 서버 메시지를 담은 `error_description`은 화면에 그대로 출력하지 않는다.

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
