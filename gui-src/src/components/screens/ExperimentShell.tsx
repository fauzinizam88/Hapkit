/**
 * The full-window 3D experiment with its floating cards, shared by all three laws.
 * All state and device logic stays in App; the shell only shows it and reports
 * what the student does.
 */
import { ReactNode, useCallback, useRef, useState } from "react";
import { ActiveTab, HapticTelemetry } from "../../types";
import { CameraApi, LiveData, Stage } from "../stage/Stage";
import { Dock, DockButton, GraphSheet, Hint, LawSwitcher, LessonCard, LiveCard, ViewControls } from "../ui/Overlay";

const KEY_STEP = 60; // ticks per arrow-key repeat

export interface GraphLine {
  label: string;
  color: string;
  pick: (t: HapticTelemetry) => number;
  min: number;
  max: number;
}

/** What App passes to every law screen. */
export interface CommonProps {
  live: React.MutableRefObject<LiveData>;
  connected: boolean;
  interactive: boolean;     // can students move the object on screen? (no device, simulator on)
  running: boolean;
  fwState: number;
  fwSmoothVelocity: number; // firmware's filtered speed (Law 2), ticks per 10 ms
  speed: number;            // ticks/s
  motorCommand: number;     // signed PWM
  history: HapticTelemetry[];
  onSelectLaw: (t: ActiveTab) => void;
  onTeacher: () => void;
  onStart: () => void;
  onStop: () => void;
  onStartOver: () => void;
  onDrag: (ticks: number) => void;
  onRelease: () => void;
}

interface ShellProps extends CommonProps {
  law: ActiveTab;
  title: string;
  lesson: ReactNode;
  extra?: ReactNode;
  state: string;
  dotClass: string;
  numbers: { value: string; label: string; tone?: string }[];
  graphLines: GraphLine[];
  hint: string;
  sceneLabel: string;
  /** the 3D scene; receives the shell's camera focus ref and first-touch callback */
  scene: (ctx: { focusX: React.MutableRefObject<number>; onFirstTouch: () => void }) => ReactNode;
}

export function ExperimentShell(p: ShellProps) {
  const camera = useRef<CameraApi>(null);
  const focusX = useRef(0);
  const [graphOpen, setGraphOpen] = useState(false);
  const [touched, setTouched] = useState(false);
  const keyHeld = useRef(false);
  // stable, so the memoised 3D scene does not re-render on every telemetry tick
  const markTouched = useCallback(() => setTouched(true), []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!p.interactive || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    e.preventDefault();
    keyHeld.current = true;
    setTouched(true);
    p.onDrag(p.live.current.pos + (e.key === "ArrowRight" ? KEY_STEP : -KEY_STEP));
  };
  const onKeyUp = (e: React.KeyboardEvent) => {
    if (!keyHeld.current) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") { keyHeld.current = false; p.onRelease(); }
  };

  return (
    <main className="fixed inset-0">
      <div
        className="absolute inset-0 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-ink"
        tabIndex={0}
        role="application"
        aria-label={`${p.sceneLabel} Use the left and right arrow keys to push it.`}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
      >
        <Stage ref={camera} focusX={focusX}>
          {p.scene({ focusX, onFirstTouch: markTouched })}
        </Stage>
      </div>

      <LawSwitcher active={p.law} onSelect={p.onSelectLaw} onTeacher={p.onTeacher} connected={p.connected} />
      <LessonCard title={p.title} extra={p.extra}>{p.lesson}</LessonCard>
      <LiveCard state={p.state} stateColor={p.dotClass} numbers={p.numbers} />
      <Hint show={!touched && !graphOpen}>{p.hint}</Hint>
      <GraphSheet open={graphOpen} history={p.history} lines={p.graphLines} />

      <Dock>
        <DockButton aria-expanded={graphOpen} onClick={() => setGraphOpen((o) => !o)}>Graph</DockButton>
        {p.running
          ? <DockButton primary onClick={p.onStop}>Stop</DockButton>
          : <DockButton primary onClick={p.onStart}>Start</DockButton>}
        <DockButton onClick={p.onStartOver}>Start over</DockButton>
      </Dock>

      <ViewControls
        onZoomIn={() => camera.current?.zoomIn()}
        onZoomOut={() => camera.current?.zoomOut()}
        onReset={() => camera.current?.reset()}
      />
    </main>
  );
}
