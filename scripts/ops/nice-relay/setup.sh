#!/usr/bin/env bash
# NICE 통합인증 API 고정 IP 중계 서버 설치(Ubuntu 22.04·24.04). 여러 번 실행해도 된다.
#
# 쓰는 법(서버에서 root로, 이 파일과 nice-relay.conf.template을 같은 폴더에 두고):
#   bash setup.sh <중계 도메인> <인증서 알림 메일>
#   예) bash setup.sh nice-relay.areun.ai admin@areun.ai
#
# 전제: 도메인 A 레코드가 이 서버의 공인 IP를 가리키고(Cloudflare 프록시 끔), 서버 방화벽(ACG)에서 80·443이 열려 있다.
# Let's Encrypt 가입 약관(Subscriber Agreement)에 동의하고 인증서를 받는다.
#
# 결과
# - nginx가 https://<도메인>/<비밀 경로>/ido/intc/v1.0/auth/{token,url,result} POST만 auth.niceid.co.kr로 넘긴다.
# - 앱에 넣을 NICE_API_URL 값을 /etc/nice-relay/api-url(root만 읽음)에 둔다. 비밀 경로는 화면에 출력하지 않는다.
# - 자동 보안 업데이트, 방화벽(22·80·443), SSH 키 로그인만 허용(키가 등록돼 있을 때), 인증서 자동 갱신.
set -euo pipefail

DOMAIN="${1:-}"
EMAIL="${2:-}"
HERE="$(cd "$(dirname "$0")" && pwd)"
TEMPLATE="$HERE/nice-relay.conf.template"
STATE_DIR=/etc/nice-relay
WEBROOT=/var/www/letsencrypt
SITE=/etc/nginx/sites-available/nice-relay

die() { echo "오류: $*" >&2; exit 1; }
step() { echo; echo "== $*"; }

[[ $EUID -eq 0 ]] || die "root로 실행해 주세요"
[[ $DOMAIN =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] || die "도메인을 첫 인자로 주세요(예: nice-relay.areun.ai)"
[[ $EMAIL =~ ^[^@[:space:]]+@[^@[:space:]]+$ ]] || die "인증서 알림 메일을 둘째 인자로 주세요"
[[ -f $TEMPLATE ]] || die "$TEMPLATE 이 없어요. setup.sh와 같은 폴더에 두세요"
# shellcheck disable=SC1091
. /etc/os-release
[[ ${ID:-} == ubuntu ]] || die "Ubuntu에서만 확인했어요(지금: ${PRETTY_NAME:-알 수 없음})"

step "패키지 설치"
export DEBIAN_FRONTEND=noninteractive
# nginx 기본 사이트는 [::]:80도 듣는다. IPv6를 끈 이미지(네이버클라우드 Ubuntu 등)에서는 설치 직후 시작이 실패해
# dpkg가 멈추므로, 설치하는 동안 서비스를 띄우지 않고 기본 사이트를 지운 뒤 아래에서 직접 띄운다.
HOLD_SERVICES=0
if [[ ! -e /usr/sbin/policy-rc.d ]]; then
  printf '#!/bin/sh\nexit 101\n' >/usr/sbin/policy-rc.d
  chmod 755 /usr/sbin/policy-rc.d
  HOLD_SERVICES=1
  trap 'rm -f /usr/sbin/policy-rc.d' EXIT
fi
apt-get update -q
apt-get install -yq nginx certbot unattended-upgrades ufw curl openssl ca-certificates
rm -f /etc/nginx/sites-enabled/default
dpkg --configure -a
if [[ $HOLD_SERVICES == 1 ]]; then
  rm -f /usr/sbin/policy-rc.d
  trap - EXIT
fi

step "자동 보안 업데이트"
cat >/etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF

step "공인 IP와 DNS 확인"
PUBLIC_IP="$(curl -4 -fsS --max-time 10 https://api.ipify.org)"
DNS_IP="$(getent ahostsv4 "$DOMAIN" | awk 'NR==1 {print $1}')"
echo "이 서버가 밖으로 나갈 때 쓰는 IP: $PUBLIC_IP"
echo "$DOMAIN 의 A 레코드: ${DNS_IP:-없음}"
[[ $DNS_IP == "$PUBLIC_IP" ]] || die "$DOMAIN 이 이 서버($PUBLIC_IP)를 가리키지 않아요. DNS(프록시 끔)를 먼저 고치고 다시 실행해 주세요"

step "비밀 경로"
install -d -m 700 "$STATE_DIR"
if [[ ! -s $STATE_DIR/secret ]]; then
  (umask 077 && openssl rand -hex 24 >"$STATE_DIR/secret")
  echo "새로 만들었어요"
else
  echo "있던 값을 그대로 써요"
fi
SECRET="$(tr -d '[:space:]' <"$STATE_DIR/secret")"
[[ $SECRET =~ ^[0-9a-f]{48}$ ]] || die "$STATE_DIR/secret 형식이 이상해요"

if systemctl is-active --quiet systemd-resolved; then
  RESOLVER=127.0.0.53
else
  RESOLVER="$(awk '$1 == "nameserver" && $2 ~ /^[0-9.]+$/ {print $2; exit}' /etc/resolv.conf)"
fi
[[ -n $RESOLVER ]] || die "DNS 서버를 찾지 못했어요"

step "nginx 기본 사이트 끄기"
rm -f /etc/nginx/sites-enabled/default
install -d -m 755 "$WEBROOT"

step "인증서"
if [[ ! -s /etc/letsencrypt/live/$DOMAIN/fullchain.pem ]]; then
  # 인증서가 없을 때는 80번(발급 확인)만 먼저 연다
  cat >"$SITE" <<EOF
server {
    listen 80;
    server_name $DOMAIN;
    access_log off;
    location /.well-known/acme-challenge/ { root $WEBROOT; }
    location / { return 404; }
}
EOF
  ln -sf "$SITE" /etc/nginx/sites-enabled/nice-relay
  nginx -t
  systemctl reload nginx || systemctl restart nginx
  certbot certonly --webroot -w "$WEBROOT" -d "$DOMAIN" -m "$EMAIL" --agree-tos --no-eff-email -n
else
  echo "이미 있어요(자동 갱신은 certbot 타이머)"
fi
install -d -m 755 /etc/letsencrypt/renewal-hooks/deploy
cat >/etc/letsencrypt/renewal-hooks/deploy/reload-nginx <<'EOF'
#!/bin/sh
systemctl reload nginx
EOF
chmod 755 /etc/letsencrypt/renewal-hooks/deploy/reload-nginx

step "중계 설정"
(umask 077 && sed -e "s/__DOMAIN__/$DOMAIN/g" -e "s/__SECRET__/$SECRET/g" -e "s/__RESOLVER__/$RESOLVER/g" "$TEMPLATE" >"$SITE.new")
mv "$SITE.new" "$SITE"
ln -sf "$SITE" /etc/nginx/sites-enabled/nice-relay
nginx -t
systemctl enable --quiet nginx
systemctl reload nginx
(umask 077 && printf 'https://%s/%s' "$DOMAIN" "$SECRET" >"$STATE_DIR/api-url")

step "방화벽(22·80·443)"
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null
ufw status | sed -n '1,12p'

step "SSH"
if [[ -s /root/.ssh/authorized_keys ]]; then
  # sshd는 먼저 읽은 값을 쓰므로 00-로 시작해 cloud-init 등 다른 설정보다 앞에 둔다
  cat >/etc/ssh/sshd_config.d/00-nice-relay.conf <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
EOF
  sshd -t
  systemctl reload ssh 2>/dev/null || systemctl reload sshd
  echo "비밀번호 로그인을 껐어요(등록된 SSH 키로만 접속)"
else
  echo "root에 SSH 키가 없어 비밀번호 로그인을 그대로 둬요. 키를 넣은 뒤 다시 실행하면 꺼요"
fi

step "NICE까지 닿는지 확인(가짜 키, 과금 없음)"
BODY='{"grant_type":"client_credentials","request_no":"areunrelaycheck00000000001"}'
RESULT="$(curl -sS --max-time 15 --resolve "$DOMAIN:443:127.0.0.1" -X POST "https://$DOMAIN/$SECRET/ido/intc/v1.0/auth/token" \
  -H 'Content-Type: application/json' -H 'Authorization: Basic ZmFrZTpmYWtl' -H 'X-Intc-DevLang: Linux/curl' -d "$BODY" || true)"
CODE="$(printf '%s' "$RESULT" | sed -n 's/.*"result_code":"\([0-9]*\)".*/\1/p')"
if [[ -n $CODE ]]; then
  echo "NICE 응답 코드 $CODE — 중계가 NICE까지 닿아요(가짜 키라 실패가 정상)"
else
  die "NICE 응답을 받지 못했어요: $(printf '%s' "$RESULT" | head -c 200)"
fi

cat <<EOF

== 끝
1. NICE 포털(b2b.niceid.co.kr) '이용기관 서버 IP 주소 등록'에 이 IP를 넣어 주세요: $PUBLIC_IP
2. 앱의 NICE_API_URL 값은 $STATE_DIR/api-url 에 있어요(비밀). 화면에 띄우지 말고 바로 넣어 주세요:
   ssh root@$DOMAIN 'cat $STATE_DIR/api-url' | vercel env add NICE_API_URL production --force --sensitive --yes
EOF
