/**
 * Floating cards over the 3D scene (DESIGN.md: canvas layout, raised round cards).
 */
import { ReactNode, useMemo } from "react";
import { ActiveTab, HapticTelemetry } from "../../types";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink";
export const card = "bg-card rounded-card shadow-card";

const LAWS: { tab: ActiveTab; n: number; name: string; on: string; dot: string }[] = [
  { tab: ActiveTab.NEWTON_1, n: 1, name: "Keep moving", on: "bg-law1-soft", dot: "bg-law1 text-white" },
  { tab: ActiveTab.NEWTON_2, n: 2, name: "Heavy things", on: "bg-law2-soft", dot: "bg-law2 text-ink" },
  { tab: ActiveTab.NEWTON_3, n: 3, name: "Push back", on: "bg-law3-soft", dot: "bg-law3 text-white" },
];

/** Shown when the Hapkit disappears mid-session (cable pulled, board reset). */
export function DeviceLostCard({ onReconnect, onDismiss }: { onReconnect: () => void; onDismiss: () => void }) {
  return (
    <div role="alert" className={`${card} fixed bottom-24 left-1/2 z-10 flex w-[min(560px,calc(100vw-32px))] -translate-x-1/2 items-center gap-4 px-5 py-4`}>
      <p className="flex-1">
        <span className="block font-display font-semibold text-danger">Hapkit was unplugged</span>
        <span className="text-muted">Plug it back in, then press Reconnect. Until then the simulator runs on screen.</span>
      </p>
      <button onClick={onDismiss} className={`press ${focus} h-11 rounded-[12px] bg-chip px-4 font-display font-semibold hover:bg-chip-hover`}>Dismiss</button>
      <button onClick={onReconnect} className={`press ${focus} h-11 rounded-[12px] bg-accent px-4 font-display font-semibold text-white`}>Reconnect</button>
    </div>
  );
}

/** Shown while the Hapkit reports "Encoder Missing!": its angle sensor does not answer. */
export function SensorMissingCard({ onOpenTeacher }: { onOpenTeacher: () => void }) {
  return (
    <div role="alert" className={`${card} fixed bottom-24 left-1/2 z-10 flex w-[min(560px,calc(100vw-32px))] -translate-x-1/2 items-center gap-4 px-5 py-4`}>
      <p className="flex-1">
        <span className="block font-display font-semibold text-danger">Hapkit can't find its angle sensor</span>
        <span className="text-muted">Unplug the Hapkit, check the sensor's 4 wires (power, ground, SDA, SCL) and the magnet, then plug it back in.</span>
      </p>
      <button onClick={onOpenTeacher} className={`press ${focus} h-11 shrink-0 rounded-[12px] bg-chip px-4 font-display font-semibold hover:bg-chip-hover`}>Details</button>
    </div>
  );
}

export function LawSwitcher({ active, onSelect, onTeacher, connected }: { active: ActiveTab; onSelect: (t: ActiveTab) => void; onTeacher: () => void; connected?: boolean }) {
  return (
    <nav aria-label="Laws" className={`${card} fixed top-4 left-4 flex items-center gap-1 p-1.5`}>
      {LAWS.map((l) => {
        const on = l.tab === active;
        return (
          <button
            key={l.tab}
            onClick={() => onSelect(l.tab)}
            aria-current={on ? "page" : undefined}
            className={`press ${focus} flex items-center gap-2 rounded-chip px-3.5 py-2.5 font-display text-[15px] font-semibold ${on ? `${l.on} text-ink` : "text-muted hover:bg-chip"}`}
          >
            <span className={`grid h-[26px] w-[26px] place-items-center rounded-full text-sm ${on ? l.dot : "bg-chip text-ink"}`}>{l.n}</span>
            <span className="max-[860px]:hidden">{l.name}</span>
          </button>
        );
      })}
      <span className="mx-1 h-6 w-px bg-chip" aria-hidden="true" />
      <button
        onClick={onTeacher}
        aria-label={connected ? "Teacher (Hapkit connected)" : "Teacher (simulator)"}
        className={`press ${focus} flex items-center gap-2 rounded-chip px-3.5 py-2.5 font-display text-[15px] font-semibold text-muted hover:bg-chip`}
      >
        <span className={`h-2 w-2 rounded-full ${connected ? "bg-law3" : "bg-chip-hover"}`} aria-hidden="true" />
        Teacher
      </button>
    </nav>
  );
}

export function LessonCard({ title, children, extra }: { title: string; children: ReactNode; extra?: ReactNode }) {
  return (
    <section className={`${card} fixed top-[92px] left-4 max-w-[380px] px-5 py-[18px] max-[860px]:top-auto max-[860px]:bottom-24 max-[860px]:right-3 max-[860px]:left-3 max-[860px]:max-w-none`}>
      <h1 className="font-display text-[26px] leading-[30px] font-bold tracking-[-0.01em] max-[860px]:text-xl">{title}</h1>
      <p className="mt-2 text-muted">{children}</p>
      {extra && <div className="mt-4">{extra}</div>}
    </section>
  );
}

/** Two or three mutually exclusive choices (e.g. Light / Heavy). */
export function Segmented<T extends string | number>({ label, value, options, onChange, onTone }: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  onTone: string; // classes for the selected option
}) {
  return (
    <div role="group" aria-label={label} className="flex gap-1 rounded-chip bg-chip p-1">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={String(o.value)}
            aria-pressed={on}
            onClick={() => onChange(o.value)}
            className={`press ${focus} h-10 flex-1 rounded-[10px] font-display text-[15px] font-semibold ${on ? `${onTone} shadow-card` : "text-muted hover:bg-chip-hover"}`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function LiveCard({ state, stateColor, numbers }: {
  state: string;
  stateColor: string;
  numbers: { value: string; label: string; tone?: string }[];
}) {
  return (
    <aside className={`${card} fixed top-4 right-4 min-w-[300px] px-5 py-4 max-[860px]:top-[84px] max-[860px]:min-w-0`}>
      <p className="mb-2 flex items-center gap-2.5 font-display text-lg font-semibold" aria-live="polite">
        <span className={`h-2.5 w-2.5 rounded-full ${stateColor}`} aria-hidden="true" />
        {state}
      </p>
      <div className="flex gap-7">
        {numbers.map((n) => (
          <div key={n.label}>
            <div className={`font-display text-[34px] leading-none font-bold tabular-nums max-[860px]:text-2xl ${n.tone ?? ""}`}>{n.value}</div>
            <div className="mt-1 text-sm text-muted">{n.label}</div>
          </div>
        ))}
      </div>
    </aside>
  );
}

export function Dock({ children }: { children: ReactNode }) {
  return <div className={`${card} fixed bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-2.5 p-2.5`}>{children}</div>;
}

export function DockButton({ primary, children, ...rest }: { primary?: boolean; children: ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...rest}
      className={`press ${focus} h-[52px] rounded-control font-display text-[17px] font-semibold ${primary ? "bg-accent px-[34px] text-white" : "bg-chip px-[22px] text-ink hover:bg-chip-hover"}`}
    >
      {children}
    </button>
  );
}

export function ViewControls({ onZoomIn, onZoomOut, onReset }: { onZoomIn: () => void; onZoomOut: () => void; onReset: () => void }) {
  const b = `press ${focus} h-11 w-11 rounded-[10px] font-display text-xl font-semibold text-ink hover:bg-chip`;
  return (
    <div aria-label="Camera" role="group" className={`${card} fixed right-4 bottom-5 flex flex-col gap-1 p-1.5 max-[860px]:hidden`}>
      <button className={b} onClick={onZoomIn} aria-label="Zoom in">+</button>
      <button className={b} onClick={onZoomOut} aria-label="Zoom out">−</button>
      <button className={b} onClick={onReset} aria-label="Reset view">⌂</button>
    </div>
  );
}

export function Hint({ show, children }: { show: boolean; children: ReactNode }) {
  return (
    <div
      aria-hidden={!show}
      className={`fixed bottom-24 left-1/2 -translate-x-1/2 rounded-full bg-card/85 px-3.5 py-2 font-display text-[15px] font-semibold transition-opacity duration-300 max-[860px]:hidden ${show ? "opacity-100" : "opacity-0"}`}
    >
      {children}
    </div>
  );
}

/** Slide-up chart of the last few seconds. Two lines, drawn as plain SVG paths. */
export function GraphSheet({ open, history, lines }: {
  open: boolean;
  history: HapticTelemetry[];
  lines: { label: string; color: string; pick: (t: HapticTelemetry) => number; min: number; max: number }[];
}) {
  const W = 700, H = 150;
  const paths = useMemo(() => {
    if (!open || history.length < 2) return [];
    const n = history.length;
    return lines.map((l) => {
      const range = l.max - l.min || 1;
      let d = "";
      history.forEach((t, i) => {
        const x = (i / (n - 1)) * W;
        const v = Math.max(l.min, Math.min(l.max, l.pick(t)));
        const y = H - ((v - l.min) / range) * H;
        d += `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
      });
      return { d, color: l.color };
    });
  }, [open, history, lines]);
  const seconds = history.length > 1 ? Math.round((history[history.length - 1].timestamp - history[0].timestamp) / 1000) : 0;

  return (
    <section
      aria-label="Graph"
      aria-hidden={!open}
      data-open={open}
      className={`sheet ${card} fixed bottom-24 left-1/2 w-[min(760px,calc(100vw-32px))] px-5 pt-4 pb-3 ${open ? "pointer-events-auto -translate-x-1/2 translate-y-0 opacity-100" : "pointer-events-none -translate-x-1/2 translate-y-6 opacity-0"}`}
    >
      <h2 className="font-display text-[15px] font-semibold text-muted">Last {seconds} seconds</h2>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-2 block h-[150px] w-full" role="img" aria-label="Line chart">
        <line x1="0" y1={H / 2} x2={W} y2={H / 2} style={{ stroke: "var(--color-rule)" }} />
        {paths.map((p, i) => <path key={i} d={p.d} fill="none" style={{ stroke: p.color }} strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
      </svg>
      <div className="flex gap-[18px] text-sm text-muted">
        {lines.map((l) => (
          <span key={l.label} className="flex items-center gap-1.5">
            <i className="inline-block h-[3px] w-3.5 rounded-sm" style={{ background: l.color }} />{l.label}
          </span>
        ))}
      </div>
    </section>
  );
}
