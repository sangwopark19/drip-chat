# Mac 내부 배포 리허설

> **2026-12-18 변경** · 이번 출시는 자체 비공개 베타와 실물 기기 시험을 생략한다. 아래 명령은 기존 개발·리허설 도구의 동작을 기록한다. 직접 제출용 증빙 검사와 실제 업로드 구현은 [정식 출시 핸드오프](../../docs/MOBILE_RELEASE_HANDOFF.md)를 따른다.

이 실행기는 로컬 Git 이력과 합성 자료로 내부 배포 절차를 시험한다. 서명, 스토어 연결, 외부 업로드, 심사, 웹 배포는 실행하지 않는다. 개발 키나 운영 자격 증명이 필요 없다.

## 계획 확인

저장소 루트에서 원격 추적 브랜치의 전체 SHA를 지정한다.

```sh
sha=$(git rev-parse refs/remotes/origin/main)
pnpm mobile:internal --sha "$sha" --profile beta --platform both --version 1.0.0 --dry-run
```

- 프로필은 `beta` 또는 `rc`, 플랫폼은 `ios`, `android`, `both` 중에서 선택한다. 서버와 서명 정보는 리허설 전용이다. `rc`도 실제 서버에 접속하지 않는다.
- `--dry-run`은 로컬 `origin/main` 이력, 선택한 커밋의 잠금 파일 해시와 필수 파일 목록을 점검해 표시한다. 커밋에 모바일 소스가 없으면 `missingAtCommit`에 표시된다. 작업 폴더의 파일로 대신하지 않는다.
- `--simulate`는 선택한 SHA와 합성 자료로 상태 전이만 연습한다. 실제 CI 결과, 배포 파일, 인증서, 콘솔에서 확인한 빌드 번호를 대신하지 않는다. 해시, 빌드 번호, 성공 상태도 명시적으로 모의 기록이다.

## 중단과 재개

```sh
pnpm mobile:internal --sha "$sha" --profile beta --platform both --version 1.0.0 --simulate --fault android:lost
pnpm mobile:internal --resume <출력의-plan.id> --platform android --simulate --upload-only
```

- 첫 명령은 iOS를 완료하고 Android의 응답만 유실한다. 종료 코드 2는 미완료된 플랫폼이 있다는 뜻이다. `--fault`는 선택한 플랫폼에서만 지정한다.
- `lost`는 이미 접수된 건을 조회하고 `processing`은 처리 완료만 확인한다. `absent`는 미접수를 확인해 원래 해시와 빌드 번호로 한 번 더 시도한다. 접수 여부가 계속 불명확하면 시도를 늘리지 않는다.
- 리허설 기록은 `.data/mobile-rehearsals/<id>.json`에 보관한다. 동시에 한 실행만 허용한다. 성공한 플랫폼은 다시 실행되지 않는다. 목적지·서명 지문·SHA·설정 해시가 바뀐 기록은 거부한다.
- 유효하지 않은 입력이나 잠금 오류는 종료 코드 1이다. `--simulate`와 `--dry-run`을 모두 생략해도 실제 배포로 넘어가지 않는다.

## Fastlane 실행

Ruby 4.0.6, Bundler 4.0.16에서 잠금 파일로 확인했다. 저장소 루트에서 실행한다.

```sh
sha=$(git rev-parse refs/remotes/origin/main)
cd apps/mobile
export BUNDLE_PATH="$PWD/vendor/bundle" BUNDLE_FROZEN=true
bundle install
FASTLANE_SKIP_UPDATE_CHECK=true FASTLANE_OPT_OUT_USAGE=true FASTLANE_SKIP_DOCS=true \
  bundle exec fastlane rehearse mode:dry-run os:ios sha:"$sha" profile:beta version:1.0.0
```

`rehearse`는 동일한 로컬 실행기를 호출한다. 직접 제출 경로와 독립적으로 동작한다.

## 개발용 앱 빌드

Mac에서 개발용 앱 ID `ai.areun.mobile.dev`로만 빌드한다. 이 명령은 내부 배포 리허설과 별개다. 실제 기기 서명이나 설치, 스토어 업로드, 웹 배포를 하지 않는다. 루트의 `pnpm install --frozen-lockfile`과 위의 `bundle install`을 먼저 실행한다. Xcode, iOS Simulator SDK, JDK 17과 Android SDK가 필요하다.

```sh
pnpm mobile:development --platform both --dry-run
pnpm mobile:development --platform ios --build
pnpm mobile:development --platform android --build
```

- `--dry-run`은 생성 폴더의 식별자만 검사하고 실제 명령 목록을 출력한다. `--build`에서만 실행한다. 두 플랫폼을 함께 선택하려면 `--platform both`를 사용한다.
- 없는 플랫폼 폴더만 `EXPO_OFFLINE=1 pnpm exec expo prebuild --no-install --platform <플랫폼>`으로 만든다. 기존 네이티브 폴더가 있으면 재사용하고, 일부만 생성됐거나 앱 ID가 다르면 중단한다. 플러그인이나 네이티브 설정이 바뀌면 생성 폴더가 없는 별도 작업 공간에서 다시 검증한다.
- iOS는 `bundle exec pod install --project-directory=ios` 후 `ios/app.xcworkspace`의 `app` 스킴을 Debug와 `CODE_SIGN_IDENTITY=-`로 시뮬레이터용으로 빌드한다. 결과는 `.data/mobile-simulator/Build/Products/Debug-iphonesimulator/app.app`이다.
- Android는 Mac 아키텍처에 맞춰 `:app:assembleDebug`를 실행한다. 개발 클라이언트는 `apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk`에 생성된다. Android SDK는 `ANDROID_HOME`, `ANDROID_SDK_ROOT`, `~/Library/Android/sdk` 순으로 찾는다.
- Expo의 오프라인 설정과 별개로 CocoaPods와 Gradle은 캐시에 없는 의존성을 내려받을 수 있다. 앱 서버와 Metro 시작은 별도 절차다.

## 외부 베타와 출시 후보 증빙 대조

`pnpm --silent mobile:readiness --template beta ios`로 빈 양식을 출력한다. 첫 인수는 `beta` 또는 `rc`, 둘째는 `ios` 또는 `android`다. 검토할 빌드별로 별도 폴더에 `review.json`으로 보관한다. 다음 예는 빈 양식을 만들어 필수 기록이 없어 보류되는 것을 확인한다.

```sh
mkdir -p .data
review=$(mktemp -d .data/mobile-review.XXXXXX)
pnpm --silent mobile:readiness --template beta ios > "$review/review.json"
pnpm mobile:readiness "$review"
```

- `internal`에는 내부 실기기에서 시험한 원본을, `selected`에는 직접 선택한 대상의 정보를 적는다. 플랫폼·앱 ID·빌드 번호·버전·커밋·산출물 SHA-256이 일치해야 한다. 개발 빌드와 모의 내부 배포 기록은 사용할 수 없다.
- 베타는 격리된 시험 데이터, 목표 인원 10~20명, 모의 결제, 실제 구매창과 운영 변경이 없음을 확인한다. 출시 후보는 한국 판매, 등급·가격·동의문과 여섯 실기기 경로를 확인한다. 베타 파일의 재사용, 개별 또는 공통 중대 결함이 있으면 보류한다.
- 같은 폴더에 V01~V25와 베타 V26 또는 출시 후보 V27의 검토 기록을 `V01.txt` 식으로 둔다. 파일마다 환경·빌드·기기·계약 버전, 합성 자료, 재현 방법과 판정을 담고 개인정보와 비밀값은 제외한다. `reports`에는 각 파일의 SHA-256 소문자 64자리를 적는다. 1 MiB 이하의 일반 파일만 읽는다.
- 종료 코드 0은 입력과 해시가 일치한다는 뜻이다. 파일의 내용·진위, 서명과 콘솔 기록은 담당자가 확인한다. 누락·불일치 시 코드 1로 종료한다. 이 명령은 스토어에 접속하거나 제출·공개하지 않는다.

## 직접 제출용 빌드

`pnpm mobile:check`는 앱·웹뷰 소스와 정식 Expo 설정에서 웹 전용 제작자 기능과 앱 링크 범위를 검사한다. iOS 연결 도메인은 `m.areun.ai`, Android 인증 복귀 주소는 `https://m.areun.ai/return`이다. [제출용 번들 검사](bundle-checks.mjs)는 네이티브 빌드에 포함한 Hermes 번들에서 개발 경로와 수익·후원·정산 진입점을 함께 검사한다. 빌드 5의 탈퇴 화면에서만 현재 플로린 잔액을 한 줄 표시하며, 다른 화면의 플로린 문구는 검사를 통과하지 못한다. 탈퇴 권리 고지와 인증용 `/auth/exchange`는 유지한다. 문자열 검사는 서버 접근 제어와 [합성 회귀 시험](../../docs/MOBILE_COMMERCE.md#로컬-검사)을 보완한다.

`pnpm mobile:direct --sha <40자리 SHA> --platform android --build <번호> --inspect`는 별도 `.data/direct` 하위 폴더에 해당 커밋만 내보내 의존성 잠금과 Expo 설정을 확인하고 Release AAB를 만든다. `--platform ios --simulator`는 Release 시뮬레이터 빌드다. 개발용 네이티브 폴더는 재생성하지 않는다. 공식 [bundletool 1.18.3](https://github.com/google/bundletool/releases/tag/1.18.3)의 전체 JAR을 `BUNDLETOOL_JAR` 절대경로로 제공하면 지문과 manifest까지 검사한다.

배포본은 두 모드 대신 `--sign`을 쓴다. 원격 main과 GitHub Actions 세 검사 성공을 확인한다. 번호는 콘솔과 보관 기록 중 최댓값보다 높게 정한다. Android는 `AREUN_GOOGLE_SERVICES`의 프로젝트·패키지와 `AREUN_UPLOAD_KEYSTORE`, `AREUN_UPLOAD_ALIAS`, `AREUN_UPLOAD_SHA256` 및 비밀 저장소에서만 읽은 `AREUN_STORE_PASS`가 필요하다. Google 설정 미제공 시 서명 검사까지만 가능하고 업로드를 거부한다. 업로드 키와 Play 배포 지문을 혼동하지 않는다. iOS는 멤버십 활성화, 정확한 팀의 Apple Distribution 인증서·프로파일, `MOBILE_APPLE_TEAM_ID`가 필요하다. IPA와 xcarchive의 dSYM 또는 AAB와 mapping을 함께 보존한다. 심사용 개인 계정이나 회사 업무 데이터를 복사하지 않는다.

수동 서명이 필요한 Mac은 Xcode의 사용자 프로파일 폴더에 현재 App Store용 프로파일을 설치한 후 `AREUN_APP_STORE_PROFILE`에 해당 UUID를 지정한다. 실행기는 팀·앱 ID·배포 인증서·만료일·알림 환경과 프로파일 유형을 확인한다. 내보낸 소스의 Release 앱 타깃에만 이 프로파일을 적용한다. IPA에 포함된 프로파일의 해시까지 일치해야 완료된다. App ID의 기능이나 로그인 알림 구성을 바꾼 뒤에는 Apple Developer에서 프로파일 상태를 확인한다. 무효화된 경우 다시 발급하고 새 UUID로 서명한다. 이 변수 없이 실행하면 기존 Xcode 자동 서명 경로를 사용한다.

`apps/mobile`에서 `bundle exec fastlane upload_direct artifact:<artifact.json 절대경로>`를 별도로 호출한다. iOS는 `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_PATH`, Android는 `PLAY_PUBLISHER_PATH`가 필요하다. Apple은 처리 완료만 기다리며 테스터에게 배포하지 않는다. Play는 production 초안에만 올리고 심사 보류 설정을 해제하는 자동 재시도를 금지한다. 첫 업로드는 Play Console의 프로덕션 초안에서 진행한다. 응답 유실 시 같은 번호의 업로드와 처리 상태를 콘솔에서 대조하기 전에는 잠금을 해제하지 않는다. Apple은 직접 출시를 선택한다. Play 첫 게시처럼 심사 승인 직후 공개 가능성이 있으면 공개 결정 전에는 심사로 보내지 않는다.

`pnpm --silent mobile:readiness --template direct android` 또는 `ios`로 직접 제출 양식을 생성한다. V01~25는 같은 빌드의 날짜·환경·시험 방법·결과와 재현 파일을 연결한다. V26의 자체 베타와 V27의 실물 시험은 사용자 지시로 생략하고, V27의 실제 검증은 로그인·대화·결제·제작·신고·복구별로 `V27-login.txt` 등 별도 파일에 기록한다. 운영 의무 미확인, 심사 접수 전 처리 ID 부재, 실패·증거 누락은 보류한다. 검사는 업로드나 공개를 실행하지 않는다.
