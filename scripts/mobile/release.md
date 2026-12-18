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

`rehearse`는 동일한 로컬 실행기를 호출한다. 전송 작업은 등록하지 않았다. 실제 배포를 지원하려면 별도의 승인과 함께 선택한 SHA의 필수 CI 세 건, 서명과 만료, 콘솔 빌드 번호, 고정된 내부 그룹과 트랙, 실제 파일의 식별자 및 해시를 검증하고 복구 조회를 연결해야 한다.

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
