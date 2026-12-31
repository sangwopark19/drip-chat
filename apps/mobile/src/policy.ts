export function needsUnlock(enabled: boolean, left: number | null, now: number) {
  return enabled && (left === null || now < left || now - left >= 60000);
}
// 장면 선택권은 게스트 설치에 귀속된다. 로그인 응답이 새 설치 증명을 발급하면 재사용할 수 없다.
export function sceneAfterLogin(pending: string | undefined, auth: { scope: string; installProof?: string }) {
  return auth.scope === "member" && auth.installProof === undefined ? pending : undefined;
}

/**
 * 가입·로그인 화면의 약관 동의로 켜는 AI 기능. 아직 고르지 않은 것만 켜고 회원이 끈 기능은 그대로 둔다.
 * Android는 서버가 처음부터 허용으로 내려줘 켤 것이 없고, 광고 알림은 약관 동의와 따로 받는다.
 */
export function coveredByTerms<T extends { topic: string; action: string | null }>(options: T[]) {
  return options.filter((o) => o.action === null && ["chat_memory", "image", "voice"].includes(o.topic));
}

export function uuid7(bytes: Uint8Array, now = Date.now()) {
  for (let i = 5; i >= 0; i--) {
    bytes[i] = now % 256;
    now = Math.floor(now / 256);
  }
  bytes[6] = 0x70 | (bytes[6] & 15);
  bytes[8] = 0x80 | (bytes[8] & 63);
  return Array.from(bytes, (b, i) => ([4, 6, 8, 10].includes(i) ? "-" : "") + b.toString(16).padStart(2, "0")).join("");
}

/** 인증창의 inactive 이벤트나 취소 후 돌아와도 성공하기 전에는 잠금이 풀리지 않는다. */
export class AppLock {
  private required = true;
  private left: number | null = null;
  leave(now: number) {
    this.left ??= now;
  }
  check(enabled: boolean, now: number) {
    this.required = enabled && (this.required || needsUnlock(true, this.left, now));
    return this.required;
  }
  unlocked() {
    this.required = false;
    this.left = null;
  }
}

/** 갱신·로그인을 한 세대에서 공유한다. 로그아웃 뒤에는 폐기 정보 기록이 끝나야 새 갱신이 시작된다. */
export class SessionQueue<T> {
  version = 0;
  private refreshing?: Promise<T>;
  private barrier: Promise<void> = Promise.resolve();
  check(epoch: number) {
    if (epoch !== this.version) throw Error("expired");
  }
  refresh(start: (epoch: number) => Promise<T>) {
    if (this.refreshing) return this.refreshing;
    const epoch = this.version;
    const run = this.barrier
      .then(() => {
        this.check(epoch);
        return start(epoch);
      })
      .then((session) => {
        this.check(epoch);
        return session;
      })
      .finally(() => {
        if (this.refreshing === run) this.refreshing = undefined;
      });
    this.refreshing = run;
    return run;
  }
  transition(start: (epoch: number) => Promise<T>) {
    const previous = this.refreshing;
    this.refreshing = undefined;
    return this.refresh(async (epoch) => {
      await previous;
      this.check(epoch);
      return start(epoch);
    });
  }
  clear(cancel: (epoch: number) => Promise<void>) {
    const epoch = ++this.version;
    this.refreshing = undefined;
    this.barrier = this.barrier.catch(() => {}).then(() => cancel(epoch));
    return this.barrier;
  }
}

// Android WebMessageListener는 sourceOrigin만 제공한다. 검증한 최상위 문서의 수명 동안만 보완한다.
export function bridgeDocument(platform: string, origin: string, loaded: string | null, source: string) {
  const expected = origin + "/m/bootstrap";
  if (loaded !== expected) return null;
  if (platform === "android" && (source === origin || source === origin + "/")) return expected;
  return source === expected ? expected : null;
}

// 앱 식별자가 검증된 HTTPS 링크와 정확히 일치해야 한다. 쿼리·포트·경로 별칭은 허용하지 않는다.
export function browserCode(value: string, origin: string, state: string) {
  const prefix = origin + "/return#code=";
  if (!origin.startsWith("https://") || !value.startsWith(prefix) || value.length > 256) return null;
  const match = /^([a-zA-Z0-9_-]{43})&state=([a-zA-Z0-9_-]{16,128})$/.exec(value.slice(prefix.length));
  return match?.[2] === state ? match[1] : null;
}
