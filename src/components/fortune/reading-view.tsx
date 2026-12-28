import type { ReactNode } from "react";
import { FORTUNE_CHARACTERS } from "@/lib/fortune/characters";
import type { ChartCell, Paragraph, Reading, SajuChart, TarotCard } from "@/lib/fortune/shared";
import { cn } from "@/lib/utils";
import { barRatio, ELEMENT_COLORS, TAROT_ICONS } from "./palette";
import { Speaker, Speech } from "./speech";

const CARD = "rounded-2xl border border-border bg-card p-4";
const BODY = "whitespace-pre-line break-keep text-[15px] leading-relaxed";

function PillarCell({ cell, me }: { cell: ChartCell | null; me?: boolean }) {
  if (!cell) return <td className="rounded-lg bg-background py-3 text-xs text-muted-foreground">모름</td>;
  return (
    <td className={cn("rounded-lg bg-background py-1.5", me && "outline outline-primary")}>
      <div className="text-2xl font-bold leading-tight" style={{ color: ELEMENT_COLORS[cell.el] }}>{cell.char}</div>
      <div className="text-[11px] text-muted-foreground">{cell.god ?? "나"}</div>
    </td>
  );
}

function Chart({ chart }: { chart: SajuChart }) {
  const counts = chart.elements.map((e) => e.count);
  return (
    <section className={cn(CARD, "flex flex-col gap-4")}>
      <h2 className="text-base font-semibold">내 사주</h2>
      <table className="w-full table-fixed border-separate border-spacing-1 text-center">
        <thead><tr>{chart.pillars.map((p) => <th key={p.label} scope="col" className="text-xs font-normal text-muted-foreground">{p.label}</th>)}</tr></thead>
        <tbody>
          <tr>{chart.pillars.map((p) => <PillarCell key={p.label} cell={p.stem} me={p.me} />)}</tr>
          <tr>{chart.pillars.map((p) => <PillarCell key={p.label} cell={p.branch} />)}</tr>
        </tbody>
      </table>
      <ul className="flex h-28 items-end gap-2" aria-label="오행 수">
        {chart.elements.map((e, i) => (
          <li key={e.name} className="flex h-full flex-1 flex-col justify-end gap-1 text-center text-xs">
            <span aria-hidden className="block min-h-1 rounded-t-md" style={{ height: `${barRatio(e.count, counts) * 80}%`, background: ELEMENT_COLORS[i] }} />
            {e.name} {e.count}
          </li>
        ))}
      </ul>
      <div>
        <div aria-hidden className="relative h-2 rounded-full bg-[linear-gradient(90deg,#6d9fe5,#d9b36c,#e5786d)]">
          <span className="absolute -top-1 h-4 w-1 -translate-x-1/2 rounded-full bg-white" style={{ left: `${chart.help}%` }} />
        </div>
        <p className="mt-3 text-sm text-muted-foreground">{chart.summary}</p>
      </div>
      {chart.notes.map((note) => <p key={note} className={BODY}>{note}</p>)}
    </section>
  );
}

export function TarotFace({ card }: { card: TarotCard }) {
  return (
    <div className="flex flex-col gap-1.5 text-center">
      <div className="flex aspect-[2/3] flex-col items-center justify-center gap-1 rounded-xl border-2 border-primary bg-[linear-gradient(180deg,#24204a,#141630)] p-1.5">
        <span className="text-[11px] text-primary">{card.no}</span>
        <span aria-hidden className="text-3xl text-accent-foreground">{TAROT_ICONS[card.no]}</span>
        <span className="break-keep text-sm font-bold text-accent-foreground">{card.name}</span>
      </div>
      <span className="text-xs text-muted-foreground">{card.position}</span>
    </div>
  );
}

function Voiced({ reading, title, note, children }: { reading: Reading; title: string; note?: string; children: ReactNode }) {
  return (
    <section className={cn(CARD, "flex flex-col gap-2.5 rounded-tl-sm")}>
      <Speaker character={FORTUNE_CHARACTERS[reading.kind]} />
      <h2 className="text-sm font-medium text-muted-foreground">{title}</h2>
      {note && <p className="break-keep text-sm text-primary">{note}</p>}
      {children}
    </section>
  );
}

const Paragraphs = ({ body }: { body: Paragraph[] }) => body.map((p, i) => (
  <div key={i}>
    {p.label && <h3 className="mb-0.5 text-sm font-semibold text-primary">{p.label}</h3>}
    <p className={BODY}>{p.text}</p>
  </div>
));

/** 결과 본문. 계산과 문장은 모두 서버에서 정해져 온다. */
export function ReadingView({ reading }: { reading: Reading }) {
  const character = FORTUNE_CHARACTERS[reading.kind];
  return (
    <div data-track-mask className="flex flex-col gap-4">
      <Speech character={character}>{reading.greeting}</Speech>
      {reading.chart && <Chart chart={reading.chart} />}
      {reading.sign && (
        <section className={cn(CARD, "flex flex-col gap-2 text-center")}>
          <h2 className="text-sm text-muted-foreground">내 별자리</h2>
          <p className="font-serif text-4xl text-accent-foreground">{reading.sign.name}</p>
          <p className="break-keep text-sm text-muted-foreground">{reading.sign.detail}</p>
          {reading.sign.notes.map((note) => <p key={note} className={BODY}>{note}</p>)}
        </section>
      )}
      {reading.cards && <section aria-label="뽑은 카드" className={cn(CARD, "grid grid-cols-3 gap-2.5")}>{reading.cards.map((card) => <TarotFace key={card.no} card={card} />)}</section>}
      {reading.line && <p className={cn(CARD, "break-keep py-6 text-center font-serif text-xl leading-relaxed text-accent-foreground")}>“{reading.line}”</p>}
      {reading.sections.map((s) => <Voiced key={s.title} reading={reading} title={s.title} note={s.note}><Paragraphs body={s.body} /></Voiced>)}
      {reading.months && (
        <Voiced reading={reading} title="달마다">
          <dl className="flex flex-col gap-3">
            {reading.months.map((m) => (
              <div key={m.label} className="text-sm">
                {m.label && <dt className="font-semibold text-primary">{m.label}</dt>}
                <dd className="break-keep leading-relaxed">{m.text}</dd>
              </div>
            ))}
          </dl>
        </Voiced>
      )}
      <Speech character={character}>{reading.closing}</Speech>
    </div>
  );
}

export function ReadingHelp({ help }: { help: Reading["help"] }) {
  return help.map((h) => (
    <details key={h.title} className="rounded-xl border border-border px-4 py-3">
      <summary className="cursor-pointer text-sm text-accent-foreground">{h.title}</summary>
      <ul className="mt-2 flex flex-col gap-2 text-sm text-muted-foreground">{h.lines.map((text) => <li key={text} className="break-keep">{text}</li>)}</ul>
    </details>
  ));
}
