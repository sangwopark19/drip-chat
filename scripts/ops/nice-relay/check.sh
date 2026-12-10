#!/usr/bin/env bash
# NICE 고정 IP 중계를 밖에서 확인한다(가짜 키라 과금 없음). 비밀 경로는 출력하지 않는다.
#
# 쓰는 법: NICE_API_URL 값을 표준 입력으로 준다.
#   ssh root@nice-relay.areun.ai 'cat /etc/nice-relay/api-url' | bash scripts/ops/nice-relay/check.sh
# 확인하는 것
#   1. token POST가 NICE까지 닿는다(가짜 키라 NICE의 실패 코드가 오면 정상)
#   2. 같은 주소 GET은 405
#   3. 비밀 경로가 틀리면 404
#   4. 세 API 밖의 경로는 404
# 허용 IP 등록 여부는 가짜 키로는 알 수 없다. 실제 키로 표준창을 띄웠다가 닫아(과금 없음) 1007이 없는지 본다.
# 추가 인자는 curl 옵션으로 넘긴다(로컬 시험용, 예: --resolve nice-relay.test:8443:127.0.0.1 --cacert cert.pem).
set -euo pipefail

read -r API_URL || true
API_URL="${API_URL%/}"
[[ $API_URL =~ ^https://[^/]+/[0-9a-f]{48}$ ]] || { echo "오류: 표준 입력으로 https://<도메인>/<비밀 경로> 를 주세요" >&2; exit 1; }
BASE="${API_URL%/*}"
PATH_API="/ido/intc/v1.0/auth"
BODY='{"grant_type":"client_credentials","request_no":"areunrelaycheck00000000001"}'
FAIL=0

status() { curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$@"; }
ok() { echo "통과: $*"; }
ng() { echo "실패: $*"; FAIL=1; }
# expect <기대 상태> <설명> <실제 상태>
expect() { if [[ $3 == "$1" ]]; then ok "$2 → $1"; else ng "$2 → $3(기대 $1)"; fi; }

RESULT="$(curl -sS --max-time 15 ${@+"$@"} -X POST "$API_URL$PATH_API/token" -H 'Content-Type: application/json' \
  -H 'Authorization: Basic ZmFrZTpmYWtl' -H 'X-Intc-DevLang: macOS/curl' -d "$BODY" || true)"
CODE="$(printf '%s' "$RESULT" | sed -n 's/.*"result_code":"\([0-9]*\)".*/\1/p')"
if [[ -n $CODE ]]; then ok "token POST가 NICE까지 닿음(응답 코드 $CODE)"; else ng "token POST 응답이 NICE 형식이 아님: $(printf '%s' "$RESULT" | head -c 200)"; fi

S="$(status ${@+"$@"} "$API_URL$PATH_API/token")"
expect 405 "GET" "$S"

S="$(status ${@+"$@"} -X POST "$BASE/$(printf '0%.0s' {1..48})$PATH_API/token" -H 'Content-Type: application/json' -d "$BODY")"
expect 404 "틀린 비밀 경로" "$S"

S="$(status ${@+"$@"} -X POST "$API_URL$PATH_API/other" -H 'Content-Type: application/json' -d "$BODY")"
expect 404 "세 API 밖 경로" "$S"

S="$(status ${@+"$@"} -X POST "$BASE/ido/intc/v1.0/auth/token" -H 'Content-Type: application/json' -d "$BODY")"
expect 404 "비밀 경로 없는 요청" "$S"

exit "$FAIL"
