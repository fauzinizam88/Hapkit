/**
 * The three law screens: lesson text, state in kids' words, live numbers,
 * graph lines and the 3D scene for each law. Built on ExperimentShell.
 */
import { useMemo } from "react";
import { ActiveTab, HapticTelemetry, Newton1Params, Newton2Params, Newton3Params } from "../../types";
import { L2_MAX_FORCE, L3_MAX_FORCE, L1_MAX_SPEED } from "../../utils/physics";
import { CommonProps, ExperimentShell } from "./ExperimentShell";
import { TrackScene } from "../stage/TrackScene";
import { Segmented } from "../ui/Overlay";
import { cssVar, token } from "../../theme";

const signed = (n: number) => `${n > 0 ? "+" : ""}${Math.round(n)}`;
const whole = (n: number) => Math.round(Math.abs(n)).toLocaleString();

function useColors(lawToken: string, fallback: string) {
  return useMemo(() => ({ law: token(lawToken, fallback), hand: token("--color-hand", "#0d7f6f") }), [lawToken, fallback]);
}

// ---------------------------------------------------------------- Law 1

const L1_STATE: Record<number, string> = {
  2: "Waiting for a push",
  3: "Rolling right by itself",
  4: "Pressing on the right wall",
  5: "Rolling left by itself",
  6: "Pressing on the left wall",
};

export function Law1Screen({ params, ...c }: CommonProps & { params: Newton1Params }) {
  const colors = useColors("--color-law1", "#d33a3f");
  const divider = Math.trunc(params.RESOLUTION_DIVIDER) || 1;
  const lo = params.LOWER_WALL * divider, hi = params.UPPER_WALL * divider;
  const pad = (hi - lo) * 0.2;
  const object = useMemo(() => ({ variant: "cart" as const, label: "1 kg" }), []);
  const graphLines = useMemo(() => [
    { label: "Where the cart is", color: cssVar("--color-ink"), pick: (t: HapticTelemetry) => t.unwrappedPos, min: lo - pad, max: hi + pad },
    { label: "Motor push", color: cssVar("--color-law1"), pick: (t: HapticTelemetry) => t.appliedForce, min: -100, max: 100 },
  ], [lo, hi, pad]);

  const state = c.connected
    ? c.motorCommand > 0 ? "Motor pushing right" : c.motorCommand < 0 ? "Motor pushing left" : c.running ? "Waiting for a push" : "Hapkit connected"
    : c.running ? L1_STATE[c.fwState] ?? "Waiting for a push" : "Press Start, then push the cart";

  return (
    <ExperimentShell
      {...c}
      law={ActiveTab.NEWTON_1}
      title="Things keep moving unless something stops them"
      lesson="Give the cart a small push. The motor keeps it rolling at the same speed until it bumps into a wall."
      state={state}
      dotClass="bg-law1"
      numbers={[
        { value: whole(c.speed), label: "Speed" },
        { value: signed(c.motorCommand), label: "Motor push", tone: "text-law1" },
      ]}
      graphLines={graphLines}
      hint={c.connected ? "Turn the Hapkit knob to push the cart" : "Drag the red cart to give it a push"}
      sceneLabel="Experiment: a cart on a track between two bumpers."
      scene={({ focusX, onFirstTouch }) => (
        <TrackScene
          wallLo={lo} wallHi={hi}
          object={object} walls="rubber" arrows="motor" fullScale={L1_MAX_SPEED}
          color={colors.law} handColor={colors.hand}
          live={c.live} focusX={focusX} interactive={c.interactive}
          onDrag={c.onDrag} onRelease={c.onRelease} onFirstTouch={onFirstTouch}
        />
      )}
    />
  );
}

// ---------------------------------------------------------------- Law 2

const LIGHT = 0.035, HEAVY = 6; // HEAVY_MASS_WEIGHT values the firmware is used with

export function Law2Screen({ params, onChangeParams, ...c }: CommonProps & { params: Newton2Params; onChangeParams: (p: Newton2Params) => void }) {
  const colors = useColors("--color-law2", "#e39a1b");
  const heavy = params.K_reaction >= 1;
  const lo = params.LOWER_WALL, hi = params.UPPER_WALL;
  const object = useMemo(() => ({ variant: "crate" as const, label: heavy ? "Heavy" : "Light", size: heavy ? 1.25 : 0.7 }), [heavy]);
  const graphLines = useMemo(() => [
    { label: "Speed", color: cssVar("--color-ink"), pick: (t: HapticTelemetry) => t.velocity, min: -3000, max: 3000 },
    { label: "Push back", color: cssVar("--color-law2"), pick: (t: HapticTelemetry) => t.appliedForce, min: -100, max: 100 },
  ], []);

  const pushingBack = Math.abs(c.motorCommand) >= 3;
  let state: string;
  if (!c.connected && !c.running) state = "Press Start, then push the crate";
  else if (!c.connected && c.fwState === 3) state = "Stuck on the right wall: pull back hard";
  else if (!c.connected && c.fwState === 4) state = "Stuck on the left wall: pull back hard";
  else state = pushingBack ? "The crate is pushing back" : "Waiting for a push";
  const atLimit = Math.abs(c.motorCommand) >= L2_MAX_FORCE;

  return (
    <ExperimentShell
      {...c}
      law={ActiveTab.NEWTON_2}
      title="Heavy things are harder to get moving and to stop"
      lesson="Push the crate and feel the motor push back against you. A heavier crate pushes back harder, and the faster you move it, the harder it resists."
      extra={
        <Segmented
          label="How heavy is the crate?"
          value={heavy ? HEAVY : LIGHT}
          options={[{ value: LIGHT, label: "Light" }, { value: HEAVY, label: "Heavy" }]}
          onChange={(v) => onChangeParams({ ...params, K_reaction: v })}
          onTone="bg-card text-law2-text"
        />
      }
      state={state}
      dotClass="bg-law2"
      numbers={[
        { value: whole(c.speed), label: "Speed" },
        { value: whole(c.motorCommand), label: atLimit ? "Push back (at its limit)" : "Push back", tone: "text-law2-text" },
      ]}
      graphLines={graphLines}
      hint={c.connected ? "Turn the Hapkit knob to push the crate" : "Drag the crate quickly, then slowly"}
      sceneLabel="Experiment: a crate on a trolley between two bumpers."
      scene={({ focusX, onFirstTouch }) => (
        <TrackScene
          wallLo={lo} wallHi={hi}
          object={object} walls="rubber" arrows="motor" fullScale={L2_MAX_FORCE}
          color={colors.law} handColor={colors.hand}
          live={c.live} focusX={focusX} interactive={c.interactive}
          onDrag={c.onDrag} onRelease={c.onRelease} onFirstTouch={onFirstTouch}
        />
      )}
    />
  );
}

// ---------------------------------------------------------------- Law 3

export function Law3Screen({ params, ...c }: CommonProps & { params: Newton3Params }) {
  const colors = useColors("--color-law3", "#2f7d4f");
  const lo = params.LOWER_WALL, hi = params.UPPER_WALL;
  const object = useMemo(() => ({ variant: "cart" as const, label: "1 kg" }), []);
  const graphLines = useMemo(() => [
    { label: "Your push", color: cssVar("--color-hand"), pick: (t: HapticTelemetry) => -t.reactionForce, min: -L3_MAX_FORCE, max: L3_MAX_FORCE },
    { label: "Wall pushes back", color: cssVar("--color-law3"), pick: (t: HapticTelemetry) => t.reactionForce, min: -L3_MAX_FORCE, max: L3_MAX_FORCE },
  ], []);

  const force = Math.abs(c.motorCommand);
  const pos = c.live.current.pos;
  let state: string;
  if (!c.connected && !c.running) state = "Press Start, then push the cart";
  else if (force > 0) state = pos >= hi ? "Pushing into the right wall" : "Pushing into the left wall";
  else state = "Free to move: nothing pushes back";

  return (
    <ExperimentShell
      {...c}
      law={ActiveTab.NEWTON_3}
      title="When you push on something, it pushes back just as hard"
      lesson="Push the cart into a spring wall. The deeper you push, the harder the wall pushes back. The two pushes are always equal and opposite."
      state={state}
      dotClass="bg-law3"
      numbers={[
        { value: whole(force), label: "Your push", tone: "text-hand" },
        { value: whole(force), label: "Wall pushes back", tone: "text-law3" },
      ]}
      graphLines={graphLines}
      hint={c.connected ? "Turn the Hapkit knob into a wall" : "Drag the green cart into a spring wall"}
      sceneLabel="Experiment: a cart between two spring walls."
      scene={({ focusX, onFirstTouch }) => (
        <TrackScene
          wallLo={lo} wallHi={hi}
          object={object} walls="spring" arrows="pair" fullScale={L3_MAX_FORCE}
          color={colors.law} handColor={colors.hand}
          live={c.live} focusX={focusX} interactive={c.interactive}
          onDrag={c.onDrag} onRelease={c.onRelease} onFirstTouch={onFirstTouch}
        />
      )}
    />
  );
}
