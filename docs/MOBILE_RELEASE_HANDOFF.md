# 아른 앱 정식 출시 핸드오프

2026-12-18 · 한국 단독 · Apple App Store와 Google Play 병행 · 준비된 플랫폼부터 공개

**목표는 미완성 기능을 마치고 운영 서버와 서명된 앱을 배포해 스토어 심사를 거쳐 한국에서 실제로 내려받을 수 있게 하는 것이다.** 지금은 합성 계정으로 동작하는 개발 빌드 단계다. 운영 서버 반영, 상품 등록, 서명본 업로드, 심사 접수, 승인, 공개를 각각 별도로 확인한다.

| 지금 할 일 | 완료를 확인할 자료 |
|---|---|
| 즉시 병행 | 판매자별 콘솔 자격과 제출 제약 확인, 개발 전용 코드 교체, 심사 자료 초안 |
| 후보 확정 | 상품 가격·정책 승인, 자동 검사와 양 OS 가상 기기 결과, 남은 위험, PR과 main SHA |
| 운영 반영과 등록 | 운영 배포 ID·이행 결과, 심사 계정, 정식 앱 레코드·상품·서명본과 처리 ID |
| 심사와 공개 | 제출 접수 기록, 반려와 수정 이력, 승인 상태, 한국 스토어 공개 URL |

**12월 18일 정산 범위 변경** — 후원과 제작자 수익 조회·교환·정산 신청은 웹에서만 제공한다. iOS·Android의 일반 제작·대화·독자 구매와 복구·탈퇴는 유지한다. 이전 기획서와 개발 빌드의 정산 시나리오는 [현행 결제·정산 범위 및 배포 전 결정](MOBILE_COMMERCE.md#배포-전-결정과-전환)을 따른다. 스토어 등급·심사 결과는 미확정이다.

## 1. 다음 세션에서 바로 시작하기

아래 문단을 새 세션에 붙여 넣고 이 문서의 경로를 함께 전달한다. 원본 저장소에서 새 작업을 시작하면 미커밋 모바일 구현이 빠진다.

> 아른 앱을 한국에 정식 출시할 수 있게 남은 구현과 검증을 직접 진행해 줘. 기존 작업 폴더 `/Users/sangwopark19/.codex/worktrees/areun-mobile/drip-chat`의 `docs/MOBILE_RELEASE_HANDOFF.md`를 먼저 읽고, 현재 변경을 보존하면서 이어서 작업해 줘. 자체 비공개 베타 모집과 실물 기기 시험은 생략하고 자동 검사·시뮬레이터·에뮬레이터·서명본 검사를 진행해 줘. 스토어의 필수 조건은 계정별로 확인하고, 미실시한 검증은 사실대로 남겨 줘. 출시 계정과 운영 연결 준비를 구현과 병행하고, 승인받은 범위에서 실제 서버 배포, 스토어 등록, 업로드, 심사 제출, 반려 대응과 공개 확인까지 이어가 줘. 한쪽이 막히면 다른 쪽과 독립적인 작업을 계속해 줘. 외부 작업에 필요한 권한과 미결정 사항은 묶어서 알려 줘.

### 먼저 확인할 상태

```sh
cd /Users/sangwopark19/.codex/worktrees/areun-mobile/drip-chat
git status --short --branch --untracked-files=all
git rev-parse HEAD
git ls-remote origin refs/heads/main
git diff --check
```

- 12월 18일 문서 작성 직전 브랜치는 `ps/feat/areun-mobile`이고 HEAD와 원격 main은 모두 `32be37042c6763807b0494f08862778c5a880bda`였다. 기존 수정 76개와 미추적 128개 파일은 작업본에만 있었다. 이 SHA만 가져오면 앱이 없다. 변경 목록과 미추적 파일을 모두 확인한다. 원본 폴더의 브랜치 전환·초기화, `git clean`, 기존 작업 폴더의 네이티브 재생성은 피한다.
- [구현 현황과 M01~M22·V01~V27](MOBILE_IMPLEMENTATION.md), [작품·신고](MOBILE_CONTENT.md), [결제·정산](MOBILE_COMMERCE.md), [Mac 빌드](../scripts/mobile/release.md), [배포 절차](DEPLOYMENT.md#배포-절차)를 읽는다. 현재 컴퓨터의 `.data/mobile-verification/README.md`에 이전 시험 화면이 있다.
- 원본 `/Users/sangwopark19/icons/drip-chat`에만 있는 `docs/mobile/README.md`, `01-structure.md`부터 `07-verification.md`까지와 `docs/research/reports/아른 모바일 앱 출시 방식과 심사 검토 2026-12-16.md`를 참고한다. 기술안보다 결정문 본문의 최종 결정을 우선하며 시험 범위는 아래 12월 18일 지시가 최신이다. Q47·48은 철회됐다.
- 저장소 `AGENTS.md`, 지정된 프로젝트 메모리 색인, Git 작업 전 `~/.codex/guides/git-workflow.md`, 코드 작성 전 설치된 Next.js 가이드를 읽는다. 새 환경으로 넘기려면 작업본과 원본의 미추적 설계 문서도 별도로 보존한다. 비밀값·로컬 DB·개인 자료·서명 키·빌드 캐시는 제외한다.

### 이번에 바뀐 출시 순서

| 항목 | 적용할 결정 |
|---|---|
| Q46·Q50·V26 | 자체 10~20명 비공개 베타, 모집·초대·외부 TestFlight 심사·외부 베타 빌드 이관은 생략한다. 의무가 없는 트랙을 추가하지 않는다. |
| Q51·V27 | 자체 실물 기기 시험을 생략한다. 결함 해소와 로그인·대화·결제·제작·신고·복구 확인은 유지한다. 기기에서만 볼 수 있는 사실은 미확인으로 기록한다. |
| Q42·Q43·Q52 | Mac에서 검사·서명·업로드를 자동화한다. 스토어 업로드와 사용자 대상 배포를 구분한다. 직접 제출 경로는 외부 테스터나 테스트 그룹 배포에 의존하지 않는다. |
| Q49·Q58 | 격리된 합성 자료, 심사 계정, 시험 거래 분리와 비용 상한을 유지한다. 운영 자료를 시험 영역에 복제하지 않는다. |

**스토어별로 첫날 확인한다.** 자체 시험을 생략해도 스토어 조건은 남는다.

- **Apple**은 [심사 지침 2.1(a)](https://developer.apple.com/app-store/review/guidelines/#app-completeness)에서 제출 전에 기기에서 결함과 안정성을 시험하도록 명시한다. 현재 증거는 시뮬레이터뿐이다. 이 차이를 제출 판단자에게 알리고 기존에 해당 출시본으로 축적된 증거 또는 Apple의 안내를 확인한다. 자체 실물 시험을 새로 예약하지 않는다. 충족 여부를 허위로 확인하거나 심사 통과를 보장하지 않는다. 콘솔 등록·개발·서명·제출 자료 준비는 병행한다.
- **Google Play**는 2023-11-13 이후 만든 개인 개발자 계정에 [최소 12명, 연속 14일 비공개 테스트 후 프로덕션 액세스 신청](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en)을 요구한다. 신규 개인 계정의 [실제 Android 기기 접근 확인](https://support.google.com/googleplay/android-developer/answer/14316361?hl=en)도 별도 절차다. 실제 판매자 계정과 해당 패키지의 콘솔을 확인한다. 요건이 적용되고 미충족이면 Android 공개만 보류한다. 계정을 임의 변경하거나 테스터를 모집하지 않는다. iOS 준비는 계속한다.

## 2. 착수 즉시 병행할 세 가지

1. **권한과 판매자 확인** — 운영 법인 소유의 기존 Apple Developer·App Store Connect, Play Console 계정부터 찾는다. 명의·계약 권한자·팀·역할, 조직 확인과 D‑U‑N‑S, 유료 계약, 세금·은행·판매자 정보, 한국 사업자 표시, 기존 앱과 상품 중복을 확인한다. 개인 계정으로 대신 등록하지 않는다. 약관 수락·비용 결제·본인 인증은 권한자가 진행한다. [Apple 계약](https://developer.apple.com/help/app-store-connect/manage-agreements/sign-and-update-agreements/)과 [Google 개발자 정보](https://support.google.com/googleplay/android-developer/answer/13628312?hl=en)를 대조한다.
2. **식별자와 공개 범위 확정** — 정식 ID 후보는 `ai.areun.mobile`, 앱 호스트 예시는 `m.areun.ai`다. 콘솔에 등록된 값은 미확인이다. 실제 Bundle ID·패키지·SKU·팀과 앱 이름 ‘아른’의 사용 가능 여부를 확인한 뒤 등록한다. 한국만 선택한다. 앱은 일반 작품 전용이고 연애 역할극은 유지한다. 등급 설문은 실제 기능대로 답한다. [Apple 한국 등급표](https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions/)에서 가상 동반자와의 연애가 Dating and Relationships에 해당하면 19+ 가능성이 있다. 최종 상위 제한을 적용하고 15+를 확약하지 않는다.
3. **구현과 출시 기록 시작** — 아래 표를 순서대로 처리하되 인증·결제·콘텐츠·심사 자료는 병행한다. [상품 6종의 한국 가격과 구매 자격](MOBILE_COMMERCE.md#한국-첫-출시의-앱-내-구매)은 확정됐다. 기존 상품을 중복 생성하지 않는다. 공유 재화 사용 승인과 기존 제작자 약정 보전 방법, 실제 AI 수신업체·발신업체와 표시 문안을 정리한다. 지원·개인정보처리방침·계정 삭제 URL은 실제 공개 페이지가 있는지 확인한다.

**승인 범위** — 이 문서는 인수인계용이다. 이후 실행 지시로 승인된 부분은 다시 묻지 않는다. 커밋·푸시·PR·병합, 운영 조회·DB 이행·설정·배포, 계정과 상품 등록, 유료 호출·실결제·외부 발송, 서명본 업로드, 심사 제출과 공개의 범위를 구분한다. 필요한 승인이 없으면 대상·영향·복구 방안을 묶어 요청하고 독립 작업은 계속한다. 정책·약관 문구는 병합 전 변경안을 보여 준다. 인증키·비밀번호·심사 계정은 허가된 비밀 저장소와 해당 콘솔에만 입력한다. 다른 업무 DB에 연결된 Supabase 도구는 사용하지 않는다.

### 다음 세션에서 승인 범위를 묶어 보고할 때

- **코드와 서버** — PR 및 병합할 커밋, 운영 변경과 이행할 파일, 예상 영향 및 복구 대상, 추가 SQL 유무를 제시한다.
- **스토어 등록과 제출** — 판매자·앱 ID·대상 국가·빌드·가격표·심사 자료·개인정보 문안·실물 미검증 위험을 제시한다. 이미 승인된 범위는 반복 확인하지 않는다.
- **공개** — Apple은 승인 뒤 수동 출시 시점, Google은 첫 심사 승인 즉시 공개 가능 여부를 구분한다. 심사 제출만 승인받은 상태에서 첫 공개까지 자동으로 이어지는 작업을 시작하지 않는다.

## 3. 정식 빌드 전 구현할 항목

현재 `pnpm mobile:development`는 Debug용이고 `pnpm mobile:internal`은 `--dry-run` 또는 `--simulate`만 지원한다. `rc`를 선택해도 주소는 `mobile.rc.invalid`이며 실제 업로드가 발생하지 않는다. 개발 APK와 시뮬레이터용 .app은 제출할 수 없다.

| 순서 | 작업 위치 | 완료 기준 |
|---|---|---|
| 1 · 환경과 배포 검사 | [환경](../src/lib/mobile/environment.ts), [호스트 제한](../src/proxy.ts), [API](../src/lib/mobile/http.ts), [전용 웹뷰](../src/app/m/bootstrap/route.ts), [앱 설정](../apps/mobile/app.config.ts), [클라이언트](../apps/mobile/src/client.ts), [번들 검사](../scripts/mobile/boundary.mjs) | 개발용 `127.0.0.1:3817`, `.dev`, 빌드 1 고정을 분리한다. 정식 HTTPS 호스트·앱 ID·빌드·DB 표식·버킷·발급자·서명·공급자를 대조한다. 운영 거부문만 지우거나 개발용 `MOBILE_CONFIG`를 운영에 복사하지 않는다. 계정별 시험 영역은 서버가 선택한다. 교차 요청은 읽기 전부터 거절하고 개발 경로·시험 키·전환 메뉴는 배포본에서 제외한다. |
| 2 · 인증·동의·탈퇴 | [인증 코드](../src/lib/mobile/auth/), [계정 화면](../apps/mobile/src/Account.tsx), [간편 로그인](SOCIAL_LOGIN.md) | 이메일 재설정, 카카오·Google·Apple 시스템 인증과 검증된 콜백, 계정 연결·취소·재인증, NICE, 토큰 철회와 재설치 처리를 연결한다. 앱 대화·댓글·제작·충전은 만 15세 또는 더 높은 제한을 적용하고 웹 가입은 만 14세를 유지한다. 프로필 생일을 인증에 쓰지 않는다. 게스트가 고른 장면 복귀, 1분 잠금과 즉시 가림을 확인한다. 탈퇴는 잔액과 무관하게 허용하고 30일 철회·양쪽 계정 삭제·환불·수익·법정 보존과 늦은 결제를 대조한다. |
| 3 · 일반 작품·제작·신고 | [접근 판정과 제작](../src/lib/access/), [웹뷰 화면](../public/m/), [운영 도구](../src/app/%28main%29/admin/mobile/) | 미판정·성인 이력은 숨기고 관리자·성인 인증자도 예외를 두지 않는다. 기존 작품·방·기억·파일 판정을 이행하고 승인본만 앱에 제공한다. 공개작 수정, 사진 선택·검사, 초안 충돌, 세계관 변경·역순 심사, 성인 전환 즉시 차단을 완성한다. 양쪽의 방·댓글·링크·캐시·추천·알림에서 차단을 적용한다. 답변·작품·댓글·사용자 신고와 운영 처리를 연결한다. 선택 맥락만 보관하고 버전별 중복 방지·열람 감사·키 회전·종결 파기를 검증한다. |
| 4 · AI·대화·미디어 | [생성](../src/lib/mobile/turns.ts), [검사](../src/lib/mobile/safety.ts), [예산](../src/lib/mobile/budget.ts), [웹 대화](../src/app/api/chat/route.ts), [미디어](../src/lib/access/media.ts) | 모의 답변·정규식 표본·PNG·WAV 견본을 실제 공급자와 승인 절차로 교체한다. 대화·기억, 이미지, 음성별 수신업체·목적·전송 범위에 앱에서 명시 동의를 받고 철회를 송신 직전 재확인한다. 프로필은 자동으로 전달하지 않고 호칭 기본값은 ‘나’다. 애매한 답변은 정밀 검사 최대 한 번, 실패·한도 초과 시 보류 내용 미노출과 전액 복구를 보장한다. 웹·앱의 같은 방·기억·위치·답변 ID, 중단·재시도·330초 복구와 순차감 1회를 확인한다. |
| 5 · 결제와 수익 | [네이티브 모듈](../apps/mobile/modules/areun-store/), [지갑](../apps/mobile/src/Wallet.tsx), [서버](../src/lib/store/), [원장](../src/lib/points.ts) | 정식 네이티브 모듈과 검증 서버가 합성 시험에서 확인한 대로 연동되는지 실제 제출 환경에서 점검한다. 과거 원장과 웹 유효기간을 보존하고 앱 사용이 웹 자동충전을 일으키지 않게 한다. |
| 6 · 알림과 운영 | [발송](../src/lib/mobile/push.ts), [캠페인](../src/lib/mobile/campaign.ts), [작업 경로](../src/app/api/cron/mobile/route.ts), [예약 설정](../vercel.json) | 모의 수신함과 설치 ID 해시를 APNs·FCM 등록·교체·폐기, 알림 복귀와 원계정 해지로 확장한다. 현재 예약은 daily만 있고 모바일 경로는 시험용이다. 발송·결제 대사·복구 작업의 실행 주기, 권한, 중복 선점, 실패 경보를 구현한다. 관리자별 접근과 사유를 기록하고 플랫폼별 생성·구매·발송 정지 및 복구를 시험한다. |
| 7 · 서명과 제출 도구 | [빌드](../scripts/mobile/development.ts), [배포 계획](../scripts/mobile/release.ts), [실행기](../scripts/mobile/internal.ts), [Fastfile](../apps/mobile/fastlane/Fastfile), [증빙 검사](../scripts/mobile/readiness.ts) | 개발 리허설을 보존하고 선택한 main 커밋으로 Release 빌드·실제 서명·검증·업로드·처리 조회가 가능한 경로를 구현한다. 심사 제출과 공개를 자동으로 연쇄 실행하지 않는다. 아래 직접 제출 증빙 검사를 추가한다. |

### 결제와 정산에서 빠뜨리면 안 되는 것

- 크라운 1,000·5,000·10,000·30,000·50,000개와 **자동 갱신 없는 메모리+ 30일**을 양쪽에 매핑한다. Apple은 [비갱신 구독](https://developer.apple.com/help/app-store-connect/manage-subscriptions/create-non-renewing-subscriptions/)을 검토한다. Play는 30일과 재구매·연장·기존 잔여 기간 보전이 가능한 상품 유형을 콘솔과 API에서 확인한다. 한 달을 임의로 30일로 처리하지 않는다.
- 웹 가격의 1.3배는 개발용 가정이다. 스토어별 세금·수수료·혜택 원가와 실제 수취액을 승인 가격 기준으로 대조한다. 유료 수량·기본 보너스·사용 단가·제작자 배분율은 유지한다. 클럽·페이백 실결제 기준은 유지한다. 웹·앱 최초 실결제부터 6개월간 제작자 추천 보상 5%를 적립한다. 이전 주문의 지급 조건, 환불과 반전은 원주문을 따른다. 실제 앱 내 신규 구매 시 본인확인으로 만 19세 이상인지 검사한다. 연령대 자기신고만으로는 주문할 수 없다.
- 앱에서 스토어의 실제 가격을 표시하고 구매 전에 계정과 주문을 묶는다. [Apple 서버 통지](https://developer.apple.com/documentation/appstoreservernotifications)와 서명 거래, [Google Play 구매 검증](https://developer.android.com/google/play/billing/security)과 [실시간 통지](https://developer.android.com/google/play/billing/lifecycle)를 연결한다. 원거래·패키지·환경·계정·상품·상태를 서버에서 검증하고 권리 지급 커밋 후에만 완료·소비·승인한다. 보류·응답 유실·재시작·재전송·계정 교체·환불 선착·취소 반전·미귀속 사건을 대사한다. 심사 거래와 운영 매출은 분리한다.
- 일반 대화에는 통합 잔액을 유지하고 [구매처와 주문 조건](MOBILE_COMMERCE.md)에 따라 유효기간·사용·연장·환불을 추적한다. 신규 Google Play 유료분은 웹처럼 1년이며 최대 5년까지 연장할 수 있다. Apple과 종전 무기한 지급분은 만료시키지 않는다. 웹 후원은 앱 구매분을 조회·차감에서 제외한다. 앱에서 웹 충전을 유도하지 않는다. 앱의 타인 유료 대화는 기존 등급·가산 조건으로 일일 창작 수익에 한 번만 적립하고 웹 월별 명세·정산 배정과 대조한다.
- **전환 전** 후원 사용처 고지, 기존 앱 잔액 권리와 통합 사용 승인을 확정한다. 양쪽 DB의 `store_orders.legacy_fan_award` 이행 순서와 카탈로그 `sharedBalanceApproved`·`creatorPayments` 설정을 [결제 문서](MOBILE_COMMERCE.md)와 대조한다. 이행 중 구버전 주문 처리와 신규 구매를 섞지 않는다. 기존 대기 주문·지급 기록과 반전까지 확인한다.

### 동의·광고·비용 기준

- 답변 완료 알림에는 대화·작품명·광고를 넣지 않는다. 제작자 신작은 별도 선택이다. 광고와 야간 광고는 기본 미선택이며 웹 마케팅 동의와 OS 권한으로 대체할 수 없다. 추천작은 운영자가 고른 일반 작품만 사용한다.
- 한국 시간으로 계정당 하루 1회, 최근 168시간 2회, 최근 유효 기기 1대다. 만료 임박 쿠폰·이벤트 → 복귀 혜택 → 일반 추천 → 신기능 순이다. 미접속 14일을 초과한 구간당 복귀 안내는 메일과 푸시 합산 1회다. 21시~다음 날 8시 전에는 두 동의를 받은 지정 이벤트만 허용한다. 주간 대상 이월은 오전 9시에 한 번만 재판정한다. 지연 수신·수신 거부·계정 교체와 링크 접근권을 재검사한다.
- 운영 정밀 검사 한도는 월 10,000원, 경보는 8,000원이다. 별도 승인을 받아 실제 시험 AI를 쓸 경우 시험 전체 한도는 월 30,000원, 경보는 24,000원이다. 상한은 지출 승인을 뜻하지 않는다. 반복 자동 시험은 모의 공급자를 쓴다.

## 4. 베타 없이 확인할 항목

[기존 증빙 검사](../scripts/mobile/readiness.ts)는 두 프로필에 `physicalInstall: true`를 요구하며 `rc`에는 `betaSha256`도 필요하다. 지금 실행하면 이번 출시 방식의 증거를 표현할 수 없다. 기존 리허설과 기록을 유지한 채 직접 제출용 형식과 [회귀 시험](../src/lib/mobile/readiness.test.ts)을 추가하고 [실행서](../scripts/mobile/release.md)를 함께 갱신한다.

- 직접 제출 기록에는 플랫폼·정식 ID·버전·빌드 번호·main SHA·서명 지문·파일 SHA-256·스토어 처리 ID·한국 판매 설정을 넣는다. V26은 **사용자 지시로 생략**, V27은 **실시한 범위와 미실시 범위 분리**로 기록한다. 가짜 베타 해시나 설치 성공 값을 넣지 않는다.
- V01~V25의 각 시나리오를 자동·시뮬레이터·에뮬레이터·서명본 정적 검사·외부 확인으로 나눠 날짜, 환경, 빌드, 결과, 재현 자료를 남긴다. 실물 시험 생략은 다른 실패나 증거 누락을 덮지 않는다. 스토어별 의무 미충족과 중대 오류는 별도로 표시한다. 검사 도구 자체에서 업로드나 공개를 실행하지 않는다.
- 실제 APNs 도달·지연, 생체인증과 전환 화면 노출, 한국어 키보드 조합, 시스템 로그인 복귀, 카메라·사진 권한, 실결제창·구매 복원, 저사양 기기 메모리·통신 전환은 실물 미검증으로 남긴다. 시뮬레이터에서 실행한 결과에는 실행 환경을 명시한다.

### 실행 가능한 기존 검사

Node 24와 pnpm 10.28.1 기준이다. 루트에 운영 환경 파일을 가져오지 않는다. PostgreSQL 시험에는 로컬 Docker의 `postgres:17` 이미지가 필요하다.

```sh
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm exec drizzle-kit check
pnpm mobile:postgres
pnpm mobile:check
pnpm mobile:bundle
BETTER_AUTH_SECRET=ci-placeholder-secret-not-used-in-any-environment BETTER_AUTH_URL=http://localhost:3000 pnpm build
```

별도 터미널에서 `pnpm mobile:dev`를 실행한 뒤 `pnpm mobile:continuity`로 합성 웹·앱 대화를 대조한다. 한 번에 합성 잔액 120크라운을 사용한다. [Mac 준비](../scripts/mobile/release.md)를 마치면 `pnpm mobile:development --platform both --build`로 개발 빌드를 확인한다. 정식 제출용 산출물은 6절에서 따로 만든다.

12월 16일 기준선은 루트 1,601건, 공유 계약·앱 20건, PG17 6건 통과다. 이행 파일 0042~0047을 적용해 0041의 합성 대화와 잔액을 보존했다. iOS에서 강제 종료 후 복귀와 60크라운 단일 차감, Android에서 재실행 후 같은 기억 조회를 확인했다. 이 기록을 출시본 통과 증거로 재사용하지 않는다.

**출시 후보 회귀** — 두 OS에서 웹 질문 → 앱 이어 쓰기 → 생성 직후 종료 → 최근 목록 또는 모의 알림 → 동일 방·메시지 ID·기억·읽던 위치·단일 차감까지 재현한다. Android 전송 경로를 포함한다. 두 계정 전환과 오래된 딥링크, 동의 철회 직후 송신, 숨김 작품·이미지 주소, 신고 후 원문 수정, 구매 직후 종료와 재수신, 광고 해지, 삭제 기한 경합을 확인한다. Release 설정의 시뮬레이터용 빌드와 실제 제출 서명본의 차이도 기록한다.

## 5. 심사 제출 전 웹과 앱 서버를 운영에 반영하기

**아래 명령은 해당 단계가 승인된 뒤에만 실행한다.** [배포 문서](DEPLOYMENT.md#배포-절차)와 [운영 워크플로](../.github/workflows/deploy.yml)의 최신 내용을 다시 읽고 변수에 실제 검증값을 넣는다.

1. 미추적 구현 파일과 마이그레이션·스냅숏·잠금 파일을 누락 없이 검토한다. 승인된 파일만 커밋하고 작업 브랜치를 푸시해 PR을 만든다. 최신 main을 포함한 PR의 `린트·타입·테스트·빌드`, `마이그레이션 리허설 (Postgres 17)`, `모바일 계약·검사` 결과와 검토한 HEAD가 일치해야 한다. 현재 운영 워크플로는 앞의 두 검사만 자동 확인한다.
2. 운영용 도메인·TLS·앱 연결 파일·OAuth 리디렉션·결제 통지 주소와 비밀값을 준비한다. 설정은 추가 후 전환하며 기존 키를 먼저 제거하지 않는다. DB는 앱용 공유 풀러 6543, 워크플로용 5432를 확인한다. 변경 전 백업·복구 시점, 이전 코드 호환, 이행 대상과 예상 건수, 원장 보존식과 보정 SQL을 검토한다. 스키마 이행과 기존 자료 판정·잔액 보정의 승인을 구분한다.
3. 승인된 PR을 merge commit으로 병합한다. 병합된 main SHA의 세 검사와 Vercel Git 빌드 대기 상태를 확인한다. 같은 저장소에서 다른 배포가 진행 중이면 선후관계를 확인하고 더 최신인 운영 버전을 덮지 않는다.

```sh
gh pr merge "$PR" --merge --match-head-commit "$PR_HEAD"
MAIN_SHA=$(gh pr view "$PR" --json mergeCommit --jq '.mergeCommit.oid')
vercel api /v4/aliases/drip-chat.vercel.app
gh workflow run deploy.yml --ref main -f sha="$MAIN_SHA" -f dry_run=true
```

4. 방금 요청한 실행 ID와 대상 커밋을 대조한다. 실행 ID가 바로 표시되지 않으면 `gh run list --workflow deploy.yml --event workflow_dispatch --limit 10`에서 요청 시각과 실행자를 확인하고 해당 실행의 대상 SHA를 로그에서 대조한다. `gh run watch "$DRY_RUN_ID" --exit-status`로 이행 목록과 승격 대상을 확인한다. 이 확인도 운영 정보를 읽는다. 실제 이행과 승격을 진행할 때 운영 별칭을 한 번 더 확인한다.

```sh
vercel api /v4/aliases/drip-chat.vercel.app
gh workflow run deploy.yml --ref main -f sha="$MAIN_SHA"
gh run watch "$DEPLOY_RUN_ID" --exit-status
vercel logs --no-branch --deployment "$DEPLOYMENT_ID" --level error
```

5. 워크플로의 웹 5개 경로 200, `areun.ai`와 기존 별칭, 정식 앱 호스트의 TLS·bootstrap·웹뷰 쿠키·인증·기존 클라이언트·결제 통지·예약 작업을 확인한다. 승인된 운영 값 SQL만 반영하고 전후 행 수·잔액·미확정 예약·정산 합계를 대조한다. 격리된 심사 계정으로 실제 서버 동선을 확인한다. **개발 계정 시드와 `pnpm mobile:continuity`는 운영에서 실행하지 않는다.**

## 6. 스토어 계정과 서명본 준비

콘솔에 앱 레코드와 상품 초안을 먼저 만들어 발급된 식별자를 코드와 대조한다. 다음 작업은 판매자 권한이 있는 계정에서 진행한다.

| 항목 | Apple App Store | Google Play |
|---|---|---|
| 앱 레코드 | Certificates, Identifiers & Profiles에서 명시적 App ID와 기능을 확인한다. [App Store Connect의 앱 추가](https://developer.apple.com/help/app-store-connect/create-an-app-record/add-a-new-app)에서 iOS·이름·한국어·Bundle ID·SKU·접근 권한을 지정한다. | [Play Console 앱 만들기](https://support.google.com/googleplay/android-developer/answer/9859152?hl=en)에서 언어·앱명·앱 유형·무료 설치 여부·연락처를 확인한다. 첫 업로드 전에 패키지 이름·서명 계정과 배포 권한을 재확인한다. |
| 로그인·알림 | Sign in with Apple, 기존 웹 Services ID 그룹, Associated Domains, APNs와 서버 통지를 연결한다. 한국 소재 개발자의 새 Services ID 등록·갱신에는 [서버 통지 주소 요건](https://developer.apple.com/news/?id=j9zukcr6)을 확인한다. | Play App Signing과 업로드 키를 구분한다. Play 배포 서명에 맞는 Google·카카오 지문, App Links, FCM과 결제 API 권한을 확인한다. |
| Mac 빌드 | 선택한 SHA의 격리된 소스에서 Release archive → App Store 배포용 IPA와 dSYM을 만든다. 배포 인증서·프로파일·entitlement·APNs 환경을 확인한다. [제출 SDK](https://developer.apple.com/support/upcoming-requirements/)는 확인 당시 Xcode 26 및 iOS 26 SDK 이상이다. | Release용 `:app:bundleRelease`로 업로드 키 서명 AAB와 mapping 파일을 만든다. [제출 대상](https://developer.android.com/google/play/requirements/target-sdk)은 확인 당시 모바일 API 36 이상이다. 실제 지원 하한과 구분한다. |
| 산출물 확인 | Xcode Organizer에서 Validate App을 실행한 뒤 [App Store Connect에 업로드](https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds/)하고 처리 결과를 확인한다. TestFlight Internal Only 전용 빌드는 선택하지 않는다. | AAB 유효성·서명·권한·패키지·versionCode를 검사한다. Play Console에서 프로덕션 액세스를 확인하고 [출시 버전 초안](https://support.google.com/googleplay/android-developer/answer/9859348?hl=en)에 올린다. |

- 배포용 앱명·아이콘·시작 화면·버전·빌드 번호·서버 주소·권한 설명을 최종 확인한다. 디버그 메뉴·Metro 의존·루프백·개발 인증서·모의 구매·시험 동의문·비밀값·원격 코드 업데이트를 제외한다. 소스와 네이티브 프로젝트뿐 아니라 IPA·AAB 자체를 확인한다.
- 빌드 번호는 콘솔과 로컬 이력의 최댓값을 확인해 정한다. 파일 해시·서명 지문·심볼 경로·업로드 ID를 플랫폼별로 남긴다. 응답이 끊기면 동일 ID와 빌드의 처리 상태를 먼저 조회한다. 한쪽 성공을 보존하고 미접수일 때만 해당 플랫폼을 재시도한다.

## 7. 등록 자료와 심사 제출

### 공통 제출 꾸러미

- [ ] 한국 판매 지역, 실제 판매자와 고객지원 연락처, 지원·개인정보처리방침·탈퇴 페이지, 앱 이름·소개·카테고리·검색어·권리·연령 설문을 확정한다. 앱 개발사와 심사 연락 담당자를 구분한다.
- [ ] 정식 디자인과 합성 콘텐츠로 탐색 → 일반 작품 → 대화 → 최근 복귀 → 제작 → 알림 설정을 촬영한다. 개발 배지·실사용자 대화·성인 작품·미제공 기능은 넣지 않는다. [Apple 스크린샷 규격](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/)과 Play의 아이콘·피처 그래픽·화면 요구값을 각 콘솔에서 확인한다.
- [ ] 네이티브 SDK와 WebView가 처리하는 계정·대화·사진·음성·본인확인·거래·푸시 토큰·진단·분석 데이터를 실제 수집·목적·공유·추적·보유·삭제와 대조한다. [Apple 앱 개인정보](https://developer.apple.com/help/app-store-connect/manage-app-information/manage-app-privacy/), 개인정보 매니페스트·필수 사유 API·암호화 수출 규정, [Play 데이터 보안](https://support.google.com/googleplay/android-developer/answer/10787469?hl=en)과 [앱 밖 삭제 경로](https://support.google.com/googleplay/android-developer/answer/13327111?hl=en)를 작성한다.
- [ ] AI 정보 전송 동의(iOS 가입·로그인 화면의 약관 링크)와 기능 끄기·신고·차단·삭제·광고 수신 거부를 실제 화면과 대조한다. [Apple 심사 지침](https://developer.apple.com/app-store/review/guidelines/)의 1.2·2.1·3.1·4.2·4.7·4.8·5.1, [Play의 AI 생성물](https://support.google.com/googleplay/android-developer/answer/13985936?hl=en)과 [사용자 제작 콘텐츠](https://support.google.com/googleplay/android-developer/answer/9876937?hl=en) 기준을 확인한다. 작품 데이터와 실행 코드의 구분, 네이티브 로그인·복귀·잠금·결제 기능을 설명한다.
- [ ] 한국 휴대전화 없이 심사 가능한 독자·제작자 예시 계정을 격리된 영역에 준비한다. 일반 작품과 승인 대기 초안, 대화와 시험 잔액을 제공한다. 로그인 정보는 콘솔의 심사자 전용 필드에만 넣는다. 권한을 우회하는 비밀 메뉴는 만들지 않는다. 심사 기간 중 서버와 계정의 유효성을 유지하고 탈퇴 검증용 계정은 별도로 마련한다.

### 심사 메모에 넣을 재현 순서

출시본의 실제 버튼명과 계정 상태를 확인한 뒤 각 스토어 심사 메모에 반영한다.

1. 게스트로 일반 작품과 시작 장면을 선택한 뒤 독자 계정으로 로그인한다. 연령대를 고르면 같은 장면이 열린다. AI 정보 전송 동의(iOS만)는 가입·로그인 화면의 약관 동의에 들어 있다.
2. 질문을 보내고 최근 대화로 돌아와 마지막 답변과 지갑 내역을 확인한다. 알림을 거절해도 최근 목록을 사용할 수 있다.
3. 답변 신고에서 직접 고른 맥락을 미리 본다. 작품 또는 제작자를 차단하고 목록에서 사라지는지 확인한다. 웹에서 성인 인증을 마친 계정도 앱에서는 일반 작품만 볼 수 있다.
4. 제작자 계정으로 초안 저장과 검토 요청을 확인한다. 앱 안에는 후원·수익 조회·교환·정산 신청 및 이동 경로가 없다. 다른 독자의 유료 대화는 서버에서 작품 이용 실적으로 집계되어 웹 정산에 포함된다고 설명한다.
5. 지갑에서 충전·유효기간·내역, 구매처별 유료 잔액, 상품 6종, 자동 갱신 여부와 구매 복구를 확인한다. 스토어 구매분은 웹 후원에 쓸 수 없고 추천받은 회원의 신규 앱 실결제도 조건에 따라 제작자에게 5%를 적립하며 정산은 웹에서만 가능함을 명시한다. 심사용 거래의 격리 방식을 설명한다.
6. 마이에서 AI 동의·광고·야간 광고 철회, 잠금, 차단 해제, 계정 삭제와 30일 철회 안내를 찾는 경로를 적는다. 탈퇴 전 소멸·환불·미지급 수익·이의 제기 고지와 고객센터 연락처를 확인한다.

### 제출 버튼부터 실제 공개까지

**iOS** — App Store Connect → 나의 앱 → 아른 → iOS 버전에서 처리 완료된 빌드를 선택한다. 한국만 판매하도록 설정하고 [직접 출시](https://developer.apple.com/help/app-store-connect/manage-your-apps-availability/select-an-app-store-version-release-option/)를 선택한다. 상품별 가격·현지화·심사 이미지·계약 상태를 확인하고 [유형별 최초 인앱 상품과 앱 버전](https://developer.apple.com/help/app-store-connect/manage-submissions-to-app-review/submit-an-in-app-purchase/)을 같은 제출 초안에 담는다. `Add for Review`까지만 누르면 초안이다. 제출 범위를 확인하고 [Submit for Review](https://developer.apple.com/help/app-store-connect/manage-submissions-to-app-review/submit-an-app/) 후 접수 상태와 제출 ID를 기록한다. 승인 후 `Pending Developer Release`에서는 아직 비공개다. 공개 승인 범위에서 `Release This Version`을 실행하고 한국 App Store의 실제 상품 페이지를 확인한다.

**Android** — Play Console → 앱 콘텐츠에서 [심사 접근 정보](https://support.google.com/googleplay/android-developer/answer/9859455?hl=en), 광고 포함 여부, 연령·대상·콘텐츠 등급과 개인정보 항목을 작성한다. 자체 광고 푸시와 광고 SDK 사용 여부는 실제 구성과 설문 정의로 판정한다. 프로덕션 버전·AAB·출시 노트·상품·한국 배포 지역을 확인한다. [첫 게시에는 관리형 게시를 사용할 수 없다](https://support.google.com/googleplay/android-developer/answer/9859654?hl=en). **최초 심사 승인이 곧바로 공개로 이어져도 되는 시점에만** 출시 전송을 진행한다. 게시 개요에서 심사로 보내지 않은 변경이 없는지와 실제 상태를 확인한다.

### 공개 후 첫날

한국 스토어에서 외부 사용자가 볼 수 있는 앱명·버전·판매 지역·가격·지원 링크를 확인한다. 출시 기록에는 스토어 공개 확인과 실물 기기 설치 여부를 별도 기재한다. 첫날은 로그인·첫 답변 성공률, 대화 복귀 실패, 중복 차감·원장 차이, 광고 해지와 신고 적체를 플랫폼별로 확인한다. 이후 7일 재대화, 첫 실충전, 첫 작품 공개 비율을 모의 거래와 운영자 시험을 제외해 집계한다.

## 8. 반려·장애·완료 기록

- 반려 시 플랫폼·버전·조항·재현 화면·요청 원문을 기록한다. 설명·계정·메타데이터 문제와 코드 결함을 구분한다. 수정 후 해당 시나리오와 공통 회귀를 실행한다. 바이너리가 바뀌면 새 빌드 번호와 해시로 다시 제출한다. 외부 답신은 승인된 문안으로만 보낸다.
- 타인 대화·성인 작품 노출, 무단 AI 전송, 중복 차감, 오정산, 오발송이 한 건이라도 있으면 해당 기능을 중지한다. 공통 경로면 두 OS의 공개를 보류한다. 결제 수신·대사, 동의 철회·탈퇴·신고 처리는 유지한다. 웹은 실행 요약의 이전 배포로 코드만 복귀하고 DB를 역이행하지 않는다. 이미 설치된 앱은 서버 측 보호와 수정 버전으로 대응한다.
- 제출 직후, 승인 직후, 한국 공개 확인 후 각각 아래 기록을 갱신한다. 심사 대기나 승인만으로 출시 완료라고 보고하지 않는다. 공개 후 로그인·대화 오류, 차감과 환불 차이, 신고 대기, 발신 오류와 검사 비용을 확인한다. 운영 실결제나 실제 광고 발송을 검증 수단으로 사용하지 않는다.

아래 표는 이번 작업에서 처리한 범위를 표시한다. 기존 법인 계정이나 콘솔에 과거 등록 기록이 있는지는 별도 확인한다.

| 기록 | iOS | Android |
|---|---|---|
| 계정·권한·의무 조건 | 미확인 | 미확인 |
| 정식 ID·앱 레코드·상품 6종 | 미확인 | 미확인 |
| 버전·빌드·커밋·파일 해시·서명 | 개발 빌드만 확인 | 개발 빌드만 확인 |
| 자체 베타·실물 시험 | 사용자 지시로 생략 | 사용자 지시로 생략 |
| 운영 배포 ID·워크플로·이행·복구 대상 | 미실행 | 미실행 |
| 스토어 업로드·처리 ID | 미실행 | 미실행 |
| 심사 제출 ID·일시·현재 상태·반려 대응 | 미제출 | 미제출 |
| 한국 공개 URL·확인 시각·남은 위험 | 미공개 | 미공개 |

작성 시점에는 로컬 작업본과 원격 main, 공식 문서만 대조했다. 운영 환경·스토어 콘솔·실제 거래는 조회하거나 변경하지 않았다. 제출 시점의 공식 지침과 해당 계정에 표시되는 요건을 다시 확인한다.
