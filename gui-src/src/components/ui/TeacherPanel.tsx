/**
 * Teacher panel: device connection, the current law's firmware settings,
 * live readings, the serial log and reference notes.
 * Slides in from the right over the experiment (DESIGN.md: "Teacher" in the switcher row).
 */
import { useEffect, useRef, useState } from "react";
import { ActiveTab, Newton1Params, Newton2Params, Newton3Params } from "../../types";
import { NEWTON1_DEFAULTS, NEWTON2_DEFAULTS, NEWTON3_DEFAULTS } from "../../defaults";
import {
  L1_MAX_CRUISE, L1_MAX_SPEED, L2_MAX_FORCE, L3_MAX_FORCE,
  MAX_JITTER_FILTER, MAX_MASS_WEIGHT, MAX_RESOLUTION_DIVIDER, MAX_STIFFNESS, MAX_THRESHOLD,
} from "../../utils/physics";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink";
const INT32 = 2_000_000_000; // firmware stores walls in int32

type Log = { type: "in" | "out" | "sys"; text: string; time: string };

interface Field {
  key: string;
  label: string;
  firmware: string; // firmware variable name, for teachers who read the .ino
  kind: "int" | "float";
  min?: number;
  max?: number;
  note?: string;
}

const FIELDS: Record<1 | 2 | 3, Field[]> = {
  1: [
    { key: "FIXED_CRUISE_SPEED", label: "Cruise speed", firmware: "FIXED_CRUISE_SPEED", kind: "int", min: 0, max: L1_MAX_CRUISE, note: `Motor power while cruising (0–${L1_MAX_CRUISE}, the firmware's safety limit).` },
    { key: "UPPER_WALL", label: "Right wall", firmware: "L1_UPPER_WALL", kind: "int", min: -INT32, max: INT32, note: "In divided units (ticks ÷ resolution divider)." },
    { key: "LOWER_WALL", label: "Left wall", firmware: "L1_LOWER_WALL", kind: "int", min: -INT32, max: INT32 },
    { key: "RESOLUTION_DIVIDER", label: "Resolution divider", firmware: "RESOLUTION_DIVIDER", kind: "int", min: 1, max: MAX_RESOLUTION_DIVIDER },
    { key: "DISTANCE_THRESHOLD", label: "Push needed to start", firmware: "DISTANCE_THRESHOLD", kind: "int", min: 0, max: MAX_THRESHOLD },
    { key: "DEADBAND_THRESHOLD", label: "Deadband", firmware: "DEADBAND_THRESHOLD", kind: "int", min: 0, max: MAX_THRESHOLD },
    { key: "UNLOCK_FORCE_THRESHOLD", label: "Pull needed to leave a wall", firmware: "L1_UNLOCK_FORCE_THRESHOLD", kind: "int", min: 0, max: MAX_THRESHOLD },
  ],
  2: [
    { key: "K_reaction", label: "Mass weight", firmware: "HEAVY_MASS_WEIGHT", kind: "float", min: 0, max: MAX_MASS_WEIGHT, note: "Light is 0.035, Heavy is 6." },
    { key: "JITTER_KILL_FILTER", label: "Speed smoothing", firmware: "JITTER_KILL_FILTER", kind: "float", min: 0, max: MAX_JITTER_FILTER, note: "Closer to 1 is smoother but slower to react." },
    { key: "UPPER_WALL", label: "Right wall", firmware: "L2_UPPER_WALL", kind: "int", min: -INT32, max: INT32, note: "In encoder ticks." },
    { key: "LOWER_WALL", label: "Left wall", firmware: "L2_LOWER_WALL", kind: "int", min: -INT32, max: INT32 },
    { key: "UNLOCK_FORCE_THRESHOLD", label: "Pull needed to leave a wall", firmware: "L2_UNLOCK_FORCE_THRESHOLD", kind: "int", min: 0, max: MAX_THRESHOLD },
  ],
  3: [
    { key: "K_STIFF_WALL", label: "Wall stiffness", firmware: "K_STIFF_WALL", kind: "float", min: 0, max: MAX_STIFFNESS, note: "Extra push per tick pressed into the wall." },
    { key: "UPPER_WALL", label: "Right wall", firmware: "L3_UPPER_WALL", kind: "int", min: -INT32, max: INT32, note: "In encoder ticks." },
    { key: "LOWER_WALL", label: "Left wall", firmware: "L3_LOWER_WALL", kind: "int", min: -INT32, max: INT32 },
    // L3_UNLOCK_FORCE_THRESHOLD is still sent in the W3 line, but a spring wall has nothing to unlock: not shown
  ],
};

const LIMITS: Record<1 | 2 | 3, string> = {
  1: `Holds at a wall with ±${L1_MAX_SPEED}; cruising uses the cruise speed.`,
  2: `Push back is capped at ±${L2_MAX_FORCE}; holding at a wall uses ±35.`,
  3: `Wall push starts at 45 and is capped at ±${L3_MAX_FORCE}.`,
};

function SettingField({ field, value, onCommit, error }: {
  field: Field;
  value: number;
  onCommit: (v: number) => string | null; // returns an error message, or null when accepted
  error?: string | null;
}) {
  const [text, setText] = useState(String(value));
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setText(String(value)); setErr(null); }, [value]);
  const id = `set-${field.key}`;

  const commit = () => {
    const t = text.trim();
    const n = field.kind === "int" ? Number(t) : Number(t.replace(",", "."));
    if (t === "" || !Number.isFinite(n)) return setErr("Enter a number.");
    if (field.kind === "int" && !Number.isInteger(n)) return setErr("Enter a whole number.");
    if (field.min !== undefined && n < field.min) return setErr(`Use ${field.min} or more.`);
    if (field.max !== undefined && n > field.max) return setErr(`Use ${field.max} or less.`);
    if (n === value) return setErr(null);
    setErr(onCommit(n));
  };
  const shown = err ?? error ?? null;

  return (
    <div className="py-2.5">
      <label htmlFor={id} className="flex items-baseline justify-between gap-3">
        <span className="font-display text-[15px] font-semibold">{field.label}</span>
        <span className="font-mono text-[13px] text-muted">{field.firmware}</span>
      </label>
      <input
        id={id}
        inputMode={field.kind === "int" ? "numeric" : "decimal"}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
        aria-invalid={!!shown}
        aria-describedby={`${id}-help`}
        className={`mt-1.5 h-11 w-full rounded-[10px] border bg-card px-3 font-display text-base tabular-nums ${focus} ${shown ? "border-danger" : "border-chip-hover"}`}
      />
      <p id={`${id}-help`} className={`mt-1 text-sm ${shown ? "text-danger" : "text-muted"}`}>
        {shown ?? field.note ?? ""}
      </p>
    </div>
  );
}

interface Props {
  open: boolean;
  onClose: () => void;
  law: ActiveTab;
  connected: boolean;
  sensorMissing: boolean; // the Hapkit reports "Encoder Missing!"
  simulatorOn: boolean;
  onToggleSimulator: (on: boolean) => void;
  onConnect: () => void;
  onDisconnect: () => void;
  newton1: Newton1Params; setNewton1: (p: Newton1Params) => void;
  newton2: Newton2Params; setNewton2: (p: Newton2Params) => void;
  newton3: Newton3Params; setNewton3: (p: Newton3Params) => void;
  position: number;
  rawEncoder: number;
  motorCommand: number;
  hwActiveLaw: number | null;
  logs: Log[];
  onClearLogs: () => void;
}

export function TeacherPanel(p: Props) {
  const panel = useRef<HTMLElement>(null);
  const logBox = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  const lawN: 1 | 2 | 3 = p.law === ActiveTab.NEWTON_2 ? 2 : p.law === ActiveTab.NEWTON_3 ? 3 : 1;

  // focus in on open, back to the opener on close; Esc closes
  useEffect(() => {
    if (p.open) {
      opener.current = document.activeElement;
      panel.current?.focus();
    } else if (opener.current instanceof HTMLElement) {
      opener.current.focus();
    }
  }, [p.open]);
  useEffect(() => {
    if (!p.open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") p.onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [p.open, p.onClose]);

  // keep the newest log line in view
  useEffect(() => {
    const el = logBox.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [p.logs, p.open]);

  const params: Record<string, number> =
    lawN === 1 ? { ...p.newton1 } : lawN === 2 ? { ...p.newton2 } : { ...p.newton3 };
  const apply = (next: Record<string, number>) => {
    if (lawN === 1) p.setNewton1(next as unknown as Newton1Params);
    else if (lawN === 2) p.setNewton2(next as unknown as Newton2Params);
    else p.setNewton3(next as unknown as Newton3Params);
  };
  const commit = (key: string, v: number): string | null => {
    const next = { ...params, [key]: v };
    if (next.UPPER_WALL <= next.LOWER_WALL) return "The right wall must be greater than the left wall.";
    apply(next);
    return null;
  };
  const resetDefaults = () => apply({ ...(lawN === 1 ? NEWTON1_DEFAULTS : lawN === 2 ? NEWTON2_DEFAULTS : NEWTON3_DEFAULTS) } as unknown as Record<string, number>);

  const degrees = ((p.rawEncoder / 4096) * 360).toFixed(1);
  const status = p.connected
    ? p.sensorMissing ? "Hapkit connected, angle sensor not found" : "Hapkit connected"
    : p.simulatorOn ? "Using the simulator" : "No device, simulator off";
  const statusDot = p.connected && !p.sensorMissing ? "bg-law3" : p.connected || !p.simulatorOn ? "bg-danger" : "bg-law2";

  const btn = `press ${focus} h-11 rounded-[12px] px-4 font-display text-[15px] font-semibold`;
  const h2 = "font-display text-lg font-semibold";

  return (
    <aside
      ref={panel}
      tabIndex={-1}
      aria-label="Teacher panel"
      aria-hidden={!p.open}
      data-open={p.open}
      className={`drawer fixed top-0 right-0 z-20 flex h-full w-[min(440px,100vw)] flex-col bg-card shadow-card outline-none ${p.open ? "pointer-events-auto translate-x-0 opacity-100" : "pointer-events-none translate-x-8 opacity-0"}`}
      inert={!p.open}
    >
      <header className="flex items-center justify-between border-b border-rule px-6 py-4">
        <h1 className="font-display text-xl font-bold">Teacher</h1>
        <button onClick={p.onClose} className={`${btn} bg-chip hover:bg-chip-hover`}>Close</button>
      </header>

      <div className="flex-1 overflow-y-auto px-6 pb-8">
        {/* ---- Device ---- */}
        <section className="border-b border-rule py-5" aria-labelledby="t-device">
          <h2 id="t-device" className={h2}>Device</h2>
          <p className="mt-2 flex items-center gap-2.5">
            <span className={`h-2.5 w-2.5 rounded-full ${statusDot}`} aria-hidden="true" />
            <span className="font-semibold">{status}</span>
            {p.connected && <span className="text-sm text-muted">115200 baud</span>}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {p.connected
              ? <button onClick={p.onDisconnect} className={`${btn} bg-chip text-danger hover:bg-chip-hover`}>Disconnect</button>
              : <button onClick={p.onConnect} className={`${btn} bg-accent text-white`}>Connect Hapkit</button>}
            <button
              onClick={() => p.onToggleSimulator(!p.simulatorOn)}
              disabled={p.connected}
              aria-pressed={p.simulatorOn}
              className={`${btn} bg-chip hover:bg-chip-hover disabled:cursor-not-allowed disabled:opacity-50`}
            >
              {p.simulatorOn ? "Turn simulator off" : "Turn simulator on"}
            </button>
          </div>
          {p.connected && p.sensorMissing && (
            <p className="mt-2 text-sm text-danger">
              The firmware says "Encoder Missing!": the AS5600 does not answer on I²C, so no position is sent.
              Unplug the Hapkit, check the sensor's VCC, GND, SDA and SCL wires and the magnet, then reconnect.
            </p>
          )}
          {!p.connected && !p.simulatorOn && (
            <p className="mt-2 text-sm text-muted">With the simulator off, students cannot drag the object on screen.</p>
          )}
        </section>

        {/* ---- Settings ---- */}
        <section className="border-b border-rule py-5" aria-labelledby="t-settings">
          <div className="flex items-baseline justify-between">
            <h2 id="t-settings" className={h2}>Law {lawN} settings</h2>
            <button onClick={resetDefaults} className={`press ${focus} rounded-md text-sm font-semibold text-muted underline-offset-2 hover:underline`}>
              Reset to firmware defaults
            </button>
          </div>
          <p className="mt-1 text-sm text-muted">
            While an experiment runs, changes go to the Hapkit straight away and reset its position to 0; otherwise they are sent when you press Start. {LIMITS[lawN]}
          </p>
          <div className="mt-2 divide-y divide-rule">
            {FIELDS[lawN].map((f) => (
              <SettingField key={`${lawN}-${f.key}`} field={f} value={params[f.key]} onCommit={(v) => commit(f.key, v)} />
            ))}
          </div>
        </section>

        {/* ---- Live readings ---- */}
        <section className="border-b border-rule py-5" aria-labelledby="t-live">
          <h2 id="t-live" className={h2}>Live readings</h2>
          <div className="mt-3 flex items-center gap-5">
            <svg viewBox="0 0 100 100" className="h-24 w-24 shrink-0" role="img" aria-label={`Encoder angle ${degrees} degrees`}>
              <circle cx="50" cy="50" r="44" fill="none" style={{ stroke: "var(--color-rule)" }} strokeWidth="6" />
              <line x1="50" y1="50" x2="50" y2="12" style={{ stroke: "var(--color-ink)" }} strokeWidth="4" strokeLinecap="round" transform={`rotate(${degrees} 50 50)`} />
              <circle cx="50" cy="50" r="5" style={{ fill: "var(--color-ink)" }} />
            </svg>
            <dl className="grid flex-1 grid-cols-2 gap-x-4 gap-y-2">
              <div><dt className="text-sm text-muted">Position</dt><dd className="font-display text-lg font-semibold tabular-nums">{Math.round(p.position).toLocaleString()}</dd></div>
              <div><dt className="text-sm text-muted">Encoder</dt><dd className="font-display text-lg font-semibold tabular-nums">{p.rawEncoder} <span className="text-sm font-normal text-muted">({degrees}°)</span></dd></div>
              <div><dt className="text-sm text-muted">Motor PWM</dt><dd className="font-display text-lg font-semibold tabular-nums">{Math.abs(Math.round(p.motorCommand))} <span className="text-sm font-normal text-muted">{p.motorCommand >= 0 ? "forward" : "reverse"}</span></dd></div>
              <div><dt className="text-sm text-muted">Law on device</dt><dd className="font-display text-lg font-semibold">{p.connected ? p.hwActiveLaw ?? "Waiting" : "Simulator"}</dd></div>
            </dl>
          </div>
        </section>

        {/* ---- Serial log ---- */}
        <section className="border-b border-rule py-5" aria-labelledby="t-log">
          <div className="flex items-baseline justify-between">
            <h2 id="t-log" className={h2}>Serial log</h2>
            <button onClick={p.onClearLogs} className={`press ${focus} rounded-md text-sm font-semibold text-muted underline-offset-2 hover:underline`}>Clear</button>
          </div>
          <div ref={logBox} className="mt-3 h-64 overflow-y-auto rounded-[10px] border border-rule p-3 font-mono text-[13px] leading-[18px]" role="log" aria-live="off">
            {p.logs.length === 0 ? (
              <p className="font-sans text-muted">Messages between the app and the Hapkit will appear here once you connect or press Start.</p>
            ) : (
              p.logs.map((l, i) => (
                <div key={i} className="flex gap-2 py-0.5">
                  <span className="shrink-0 text-muted">{l.time}</span>
                  <span className={`w-[72px] shrink-0 ${l.type === "in" ? "text-law3" : l.type === "out" ? "text-hand" : "text-muted"}`}>
                    {l.type === "in" ? "← Hapkit" : l.type === "out" ? "→ App" : "· Note"}
                  </span>
                  <span className="break-all">{l.text}</span>
                </div>
              ))
            )}
          </div>
        </section>

        {/* ---- Reference ---- */}
        <details className="border-b border-rule py-4">
          <summary className={`cursor-pointer rounded-md ${focus} font-display text-[15px] font-semibold`}>Protocol</summary>
          <div className="mt-2 space-y-2 text-sm text-muted">
            <p>The Hapkit sends one line every 100 ms: position, the law it is running, the motor command it applies and its own clock (used to compute speed; older firmware leaves it out).</p>
            <p className="rounded-md bg-chip px-2 py-1 font-mono text-ink">Position:1234,ActiveLaw:3,MotorPWM:-45,Millis:51200</p>
            <p>The app sends one line to choose a law, load its settings and reset the position to 0.</p>
            <p className="rounded-md bg-chip px-2 py-1 font-mono text-ink">W1,…  W2,…  W3,0.55,500,-500,8</p>
            <p>Connecting, Stop and switching laws send <span className="font-mono text-ink">W3,0,2000000000,-2000000000,8</span>: Law 3 with no stiffness and walls out of reach, so the motor gives no force until Start.</p>
          </div>
        </details>
        <details className="border-b border-rule py-4">
          <summary className={`cursor-pointer rounded-md ${focus} font-display text-[15px] font-semibold`}>About the hardware</summary>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted">Controller</dt><dd>Arduino Uno R4 Minima</dd>
            <dt className="text-muted">Angle sensor</dt><dd>AS5600, 12-bit, I²C</dd>
            <dt className="text-muted">Motor driver</dt><dd>Cytron MDD3A</dd>
            <dt className="text-muted">Motor limits</dt><dd>Set in the firmware: ±{L1_MAX_SPEED} (Law 1 walls), ±{L2_MAX_FORCE} (Law 2), ±{L3_MAX_FORCE} (Law 3), out of 255</dd>
          </dl>
        </details>
        <details className="py-4">
          <summary className={`cursor-pointer rounded-md ${focus} font-display text-[15px] font-semibold`}>Contact</summary>
          <div className="mt-2 space-y-3 text-sm">
            <div>
              <p className="font-semibold">Ir. Dr. Muhammad Iftishah Bin Ramdan</p>
              <p className="select-text font-mono text-muted">shahramdan@usm.my</p>
            </div>
            <div>
              <p className="font-semibold">School of Mechanical Engineering</p>
              <p className="text-muted">Tuanku Syed Sirajuddin Engineering Campus, 14300, Nibong Tebal, Pulau Pinang</p>
            </div>
          </div>
        </details>
      </div>
    </aside>
  );
}
