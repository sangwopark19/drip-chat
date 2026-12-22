import Link from "next/link";
import { cn } from "@/lib/utils";
import { publicCoverPolicy, PUBLIC_COVER_DATE, PUBLIC_COVER_RULE } from "./policies/public-cover";
import { MOBILE_POLICY_DATE, mobileReminder, mobileSection } from "./policies/mobile";
import { companyRows } from "./company";
import { PendingEffectiveNotice } from "./pending-effective-notice";
import { effectiveDateLabel, findPreviousPolicy, POLICIES, type Policy, type PolicyBlock } from "./policies";

function sectionHeading(policy: Policy, index: number, title: string) {
  return policy.numbering === "article" ? `제${index + 1}조 (${title})` : `${index + 1}. ${title}`;
}

function Block({ block }: { block: PolicyBlock }) {
  if (typeof block === "string") return <p>{block}</p>;
  if (Array.isArray(block)) {
    return (
      <ul className="flex list-disc flex-col gap-1.5 pl-5 marker:text-muted-foreground">
        {block.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    );
  }
  return (
    <div className="-mx-1 overflow-x-auto px-1" tabIndex={0} role="region" aria-label={block.head.join(" · ")}>
      <table className="w-full min-w-[32rem] border-collapse overflow-hidden rounded-xl text-left text-[13px]">
        <thead>
          <tr className="bg-muted/60">
            {block.head.map((h) => (
              <th key={h} scope="col" className="border border-border/70 px-3 py-2 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row, r) => (
            <tr key={r}>
              {row.map((cell, c) => (
                <td key={c} className="border border-border/70 px-3 py-2 align-top text-foreground/85">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * 정책 문서 본문 (정적 데이터만 쓰므로 프리렌더된다).
 * replacedBy를 주면 policy를 개정 전 문서로 보여 준다(replacedBy는 그 문서를 대신하는 지금 문서).
 */
export function PolicyDocument({ policy, replacedBy }: { policy: Policy; replacedBy?: Policy }) {
  const cover = publicCoverPolicy(policy, Boolean(replacedBy));
  const mobile = mobileSection(policy, Boolean(replacedBy));
  const previousHref = !replacedBy && findPreviousPolicy(policy.slug) ? `/policy/${policy.slug}/previous` : undefined;
  return (
    <article className="flex flex-col gap-6">
      <header className="flex flex-col gap-2 border-b border-border/70 pb-5">
        <h1 className="text-2xl font-bold tracking-tight lg:text-3xl">
          {policy.title}
          {replacedBy && " (개정 전)"}
        </h1>
        <p className="text-sm text-muted-foreground">{policy.summary}</p>
        <p className="text-xs text-muted-foreground">
          {mobile || cover ? "본문 시행일" : "시행일"} {effectiveDateLabel(policy.effectiveDate)}
          {previousHref && (
            <>
              {" · "}
              <Link href={previousHref} className="underline underline-offset-2 hover:text-foreground">
                개정 전 내용 보기
              </Link>
            </>
          )}
        </p>
      </header>

      {replacedBy ? (
        <p role="note" className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm leading-relaxed text-foreground/90">
          이 문서는 개정 전 내용이에요. {effectiveDateLabel(replacedBy.effectiveDate)}부터는{" "}
          <Link href={`/policy/${policy.slug}`} className="font-medium underline underline-offset-2">
            개정본
          </Link>
          을 적용해요.
        </p>
      ) : (
        policy.effectiveDate && (
          <PendingEffectiveNotice
            date={policy.effectiveDate}
            label={effectiveDateLabel(policy.effectiveDate)}
            previousHref={previousHref}
          />
        )
      )}

      {cover && (
        <section id="public-covers" className="scroll-mt-20 rounded-xl border p-4 text-sm leading-relaxed">
          <h2 className="font-semibold">웹 공개 표지 기준 · {effectiveDateLabel(PUBLIC_COVER_DATE)}부터 적용</h2>
          <p className="mt-2">{PUBLIC_COVER_RULE}</p>
          <p className="mt-2">작품을 고르기 전에 기본 정보를 볼 수 있도록 공개 범위를 변경했어요. 별도 사전 공지 기간 없이 적용하며, 기존 회원이 변경에 동의한 것으로 간주하지 않아요.</p>
          <details className="mt-2"><summary className="cursor-pointer font-semibold">변경 전 문구 보기</summary><p>{cover.before}</p></details>
        </section>
      )}

      {mobile && (
        <section id="mobile" aria-labelledby="mobile-heading" className="scroll-mt-20 rounded-xl border border-border p-4 sm:p-5">
          <p className="text-xs font-medium text-muted-foreground">앱 추가 안내 · {effectiveDateLabel(MOBILE_POLICY_DATE)}부터 적용</p>
          <h2 id="mobile-heading" className="mt-2 text-base font-semibold">{mobile.title}</h2>
          <div className="mt-3 flex flex-col gap-3 text-[15px] leading-relaxed text-foreground/85">
            <p>
              이 안내는 새로 제공하는 앱 기능과 앱 구매에 적용돼요. 기존 웹 이용 조건과 이미 받은 잔액의 권리는 그대로예요.
              {policy.slug === "terms" && " 앱 구매에 관한 내용은 아래 일반 조항보다 이 구매처별 조건을 먼저 적용해요."}
            </p>
            {mobile.blocks.map((block, i) => <Block key={i} block={block} />)}
            <Link href={policy.slug === "terms" ? "/policy/privacy#mobile" : "/policy/terms#mobile"} className="font-medium underline underline-offset-2">
              {policy.slug === "terms" ? "앱 개인정보 처리 안내" : "앱 구매 조건과 유효기간"}
            </Link>
          </div>
        </section>
      )}

      {policy.intro && <p className="text-[15px] leading-relaxed text-foreground/90">{policy.intro}</p>}

      <nav aria-label="목차" className="border-y py-4">
        <p className="mb-2 text-sm font-semibold text-muted-foreground">목차</p>
        <ol className="grid grid-cols-1 gap-1 text-sm sm:grid-cols-2">
          {policy.sections.map((s, i) => (
            <li key={s.title}>
              <a href={`#s${i + 1}`} className="text-muted-foreground hover:text-foreground hover:underline">
                {sectionHeading(policy, i, s.title)}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <div className="flex flex-col gap-8">
        {policy.sections.map((s, i) => (
          <section key={s.title} id={`s${i + 1}`} className="scroll-mt-20">
            <h2 className="mb-3 text-base font-semibold">{sectionHeading(policy, i, s.title)}</h2>
            <div className="flex flex-col gap-3 text-[15px] leading-relaxed text-foreground/85">
              {mobile && mobileReminder(policy.slug, s.title) && (
                <p role="note" className="rounded-xl bg-muted/50 p-3 text-sm">
                  {mobileReminder(policy.slug, s.title)}{" "}
                  <a href="#mobile" className="font-medium underline underline-offset-2">앱 추가 안내 보기</a>
                </p>
              )}
              {(cover?.sections[i] ?? s).blocks.map((b, j) => (
                <Block key={j} block={b} />
              ))}
            </div>
          </section>
        ))}
      </div>

      <section className="flex flex-col gap-3 border-t border-border/70 pt-6">
        <h2 className="text-base font-semibold">부칙</h2>
        <p className="text-[15px] leading-relaxed text-foreground/85">
          이 {policy.numbering === "article" ? "약관" : "정책"}은 {effectiveDateLabel(policy.effectiveDate)}부터 시행해요.
        </p>
        {policy.addenda?.map((line) => (
          <p key={line} className="text-[15px] leading-relaxed text-foreground/85">
            {line}
          </p>
        ))}
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-xl bg-muted/30 p-4 text-xs">
          {companyRows().map((row) => (
            <div key={row.field} className="contents">
              <dt className="text-muted-foreground">{row.label}</dt>
              <dd className="break-all">{row.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <PolicyNav current={replacedBy ? undefined : policy.slug} />
    </article>
  );
}

/** 다른 정책으로 이동 */
export function PolicyNav({ current }: { current?: string }) {
  return (
    <nav aria-label="운영 정책" className="flex flex-wrap gap-1.5">
      {POLICIES.map((p) => (
        <Link
          key={p.slug}
          href={`/policy/${p.slug}`}
          aria-current={p.slug === current ? "page" : undefined}
          className={cn(
            "rounded-full border px-3 py-1.5 text-xs transition-colors",
            p.slug === current
              ? "border-primary/50 bg-primary/15 font-semibold text-primary"
              : "border-border bg-muted/30 text-muted-foreground hover:text-foreground",
          )}
        >
          {p.title}
        </Link>
      ))}
    </nav>
  );
}
