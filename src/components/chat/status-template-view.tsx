"use client";

import { createElement, useCallback, useId, useMemo, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import {
  fillTemplateNumber,
  fillTemplateText,
  styleKey,
  type StatusTemplateElement,
  type StatusTemplateLookup,
  type StatusTemplateNode,
} from "@/lib/status-template";
import { cn } from "@/lib/utils";

/*
 * 고정 상태창 HTML 디자인 그리기 (lib/status-template.ts가 정리한 트리를 React 요소로 다시 그린다).
 * - 제작자 HTML을 innerHTML로 넣지 않는다. 트리의 태그·속성은 이미 허용 목록으로 걸렀고, 글은 React가 글자로만 넣는다.
 * - 디자인은 contain·overflow로 이 상자 안에 가둔다. 절대 위치·큰 그림자·변형도 상자 밖(대화 화면)으로 그리지 못한다.
 *   폭을 고정한 디자인이 상자보다 넓으면(휴대폰·제작 화면 채팅 테스트) 자르지 않고 가로로 밀어 보게 한다.
 * - 서버에서는 그리지 않는다. 제작자가 쓴 잘못된 중첩(표 밖 tr …)을 브라우저 파서가 고쳐 하이드레이션이 어긋나지 않게,
 *   처음부터 브라우저에서만 만든다.
 * - 단축어 버튼(data-command)은 그 이름이 이 작품 단축어나 기본 단축어일 때만 누를 수 있고, 누르면 입력창에 명령을 넣는다(onCommand).
 *   메시지를 바로 보내지 않는다(보낼 때마다 차감되므로 잘못 누른 것을 보내지 않고, 뒤에 말을 덧붙일 수 있게).
 */

const noop = () => () => {};

type ViewProps = {
  nodes: readonly StatusTemplateNode[];
  /** {{이름}} → 지금 값 */
  lookup: StatusTemplateLookup;
  /** 단축어 이름 → 입력창에 넣을 명령 (/기록확인). 이 작품·기본 단축어가 아니면 null */
  resolveCommand: (name: string) => string | null;
  /** 단축어 버튼을 누르면 (없으면 버튼은 눌리지 않는다: 제작 화면 미리보기·읽기 전용 방) */
  onCommand?: (command: string) => void;
  className?: string;
  stopped: boolean;
  onStopChange: (stopped: boolean) => void;
};

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)");
function listenMotion(callback: () => void) {
  const query = reducedMotion();
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

function hasMotion(nodes: readonly StatusTemplateNode[]): boolean {
  return nodes.some((node) => typeof node !== "string" && (!!node.a?.motion || (!!node.c && hasMotion(node.c))));
}

export function StatusTemplateView({ className, stopped, onStopChange, ...props }: ViewProps) {
  const reduce = useSyncExternalStore(listenMotion, () => reducedMotion().matches, () => true);
  const animated = useMemo(() => hasMotion(props.nodes), [props.nodes]);
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  if (!mounted) return null;
  return (
    <>
      {animated && !reduce && (
        <button
          type="button"
          className="inline-flex min-h-8 items-center self-start rounded-lg px-2 text-xs text-muted-foreground hover:bg-muted focus-visible:outline-2"
          onClick={() => onStopChange(!stopped)}
        >
          {stopped ? "움직임 재생" : "움직임 끄기"}
        </button>
      )}
      <div
        className={cn("relative w-full min-w-0 text-sm leading-normal [overflow-wrap:anywhere]", className)}
        // 디자인을 이 상자 안에 가둔다: 그리기·배치 격리, 가로로 넘치는 몫은 밀어 보고 세로로 삐져나온 몫은 자른다,
        // z-index는 이 안에서만 겹친다.
        style={{ contain: "content", overflowX: "auto", overflowY: "hidden", isolation: "isolate" }}
      >
        <Nodes list={props.nodes} ctx={{ ...props, play: !reduce && !stopped }} />
      </div>
    </>
  );
}

type Ctx = Omit<ViewProps, "className" | "stopped" | "onStopChange"> & { play: boolean };

/** 자식 목록. 이어 붙은 data-tab 요소(사이의 공백 글은 건너뛴다)는 탭 하나로 묶는다 */
function Nodes({ list, ctx }: { list: readonly StatusTemplateNode[]; ctx: Ctx }) {
  const out: ReactNode[] = [];
  for (let i = 0; i < list.length; i++) {
    const node = list[i];
    if (typeof node !== "string" && node.a?.tab) {
      const tabs: StatusTemplateElement[] = [node];
      let j = i + 1;
      for (; j < list.length; j++) {
        const next = list[j];
        if (typeof next === "string") {
          if (next.trim()) break;
          continue;
        }
        if (!next.a?.tab) break;
        tabs.push(next);
      }
      // 뒤따른 공백 글은 탭 묶음에 흡수한다 (탭 뒤의 글은 그대로 그린다).
      while (j > i + 1 && typeof list[j - 1] === "string") j--;
      out.push(<Tabs key={i} tabs={tabs} ctx={ctx} />);
      i = j - 1;
      continue;
    }
    out.push(<Node key={i} node={node} ctx={ctx} />);
  }
  return <>{out}</>;
}

function Tabs({ tabs, ctx }: { tabs: StatusTemplateElement[]; ctx: Ctx }) {
  const [active, setActive] = useState(0);
  const id = useId();
  const index = Math.min(active, tabs.length - 1);
  return (
    <div>
      <div role="tablist" className="flex flex-wrap gap-0.5">
        {tabs.map((tab, i) => (
          <button
            key={i}
            type="button"
            role="tab"
            id={`${id}-tab-${i}`}
            aria-selected={i === index}
            aria-controls={`${id}-panel`}
            onClick={() => setActive(i)}
            className={cn(
              "border-b-2 px-2.5 py-1 text-[11px] font-semibold tracking-wide transition-opacity focus-visible:outline-2 focus-visible:outline-offset-1",
              i === index ? "border-current opacity-100" : "border-transparent opacity-55 hover:opacity-80",
            )}
          >
            {fillTemplateText(tab.a?.tab ?? "", ctx.lookup)}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${index}`}>
        <Node node={tabs[index]} ctx={ctx} />
      </div>
    </div>
  );
}

function styleOf(element: StatusTemplateElement, lookup: StatusTemplateLookup): CSSProperties | undefined {
  const decls = element.a?.style;
  if (!decls?.length) return undefined;
  const style: Record<string, string> = {};
  for (const [name, value] of decls) style[styleKey(name)] = fillTemplateNumber(value, lookup);
  return style as CSSProperties;
}

function Node({ node, ctx }: { node: StatusTemplateNode; ctx: Ctx }) {
  // CSS 이름이나 제작자 원문을 DOM에 넣지 않는다. 탭 전환·정지·동작 줄이기 때는 원래 모습으로 되돌린다.
  const motion = ctx.play && typeof node !== "string" ? node.a?.motion : undefined;
  const animate = useCallback((el: HTMLElement | null) => {
    if (!el?.animate || !motion) return;
    const { frames, iterations, ...timing } = motion;
    const animation = el.animate(frames, { ...timing, iterations: iterations === "infinite" ? Infinity : iterations });
    return () => animation.cancel();
  }, [motion]);
  if (typeof node === "string") return <>{fillTemplateText(node, ctx.lookup)}</>;
  const { t: tag, a = {} } = node;
  const children = node.c?.length ? <Nodes list={node.c} ctx={ctx} /> : null;
  const props: Record<string, unknown> = {
    ref: motion ? animate : undefined,
    style: styleOf(node, ctx.lookup),
    title: a.title ? fillTemplateText(a.title, ctx.lookup) : undefined,
    "aria-label": a.label ? fillTemplateText(a.label, ctx.lookup) : undefined,
  };

  if (tag === "button") {
    const command = a.command ? ctx.resolveCommand(a.command) : null;
    const usable = Boolean(command && ctx.onCommand);
    const hint = command ? `${command} 단축어를 입력창에 넣어요` : a.command ? `/${a.command} 단축어가 이 작품에 없어요` : undefined;
    return (
      <button
        type="button"
        {...props}
        title={(props.title as string | undefined) ?? hint}
        disabled={!usable}
        onClick={usable ? () => ctx.onCommand?.(command!) : undefined}
        className={cn(
          "focus-visible:outline-2 focus-visible:outline-offset-2",
          usable ? "cursor-pointer active:opacity-80" : "cursor-default",
          !command && "opacity-60",
        )}
      >
        {children}
      </button>
    );
  }
  if (tag === "details" && a.open) props.open = true;
  if (tag === "td" || tag === "th") {
    if (a.colSpan) props.colSpan = a.colSpan;
    if (a.rowSpan) props.rowSpan = a.rowSpan;
  }
  if (tag === "meter" || tag === "progress") {
    for (const key of ["value", "min", "max", "low", "high", "optimum"] as const) {
      const raw = a[key];
      if (raw !== undefined) props[key] = Number(fillTemplateNumber(raw, ctx.lookup));
    }
  }
  if (tag === "br" || tag === "hr") return createElement(tag, props);
  return createElement(tag, props, children);
}
