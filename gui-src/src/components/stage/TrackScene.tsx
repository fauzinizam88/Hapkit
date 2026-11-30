/**
 * One object on a track between two walls: the scene for all three laws.
 * The object is drawn wherever App says the knob is (simulator or real device);
 * dragging it is the same as moving the knob by hand.
 *
 * - Law 1: red cart, rubber bumpers, motor arrow.
 * - Law 2: amber crate (light or heavy), rubber bumpers, motor arrow (it pushes against your move).
 * - Law 3: green cart, spring walls, an equal-and-opposite arrow pair at the contact.
 */
import { memo, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { LiveData } from "./Stage";
import {
  ArrowHandle, BUMPER_DEPTH, BumperHandle, CART_HALF, Cart, ForceArrow, SPRING_LENGTH, SpringWall, Track, WHEEL_R, Wall,
  prefersReducedMotion,
} from "./parts";

const WALL_SPAN = 7.1;     // world units between the two walls, whatever the settings
const IMPACT_SPEED = 600;  // ticks/s needed for a visible bumper bounce

export interface TrackSceneProps {
  wallLo: number; // wall positions in encoder ticks
  wallHi: number;
  object: { variant: "cart" | "crate"; label: string; size?: number };
  walls: "rubber" | "spring";
  arrows: "motor" | "pair";
  fullScale: number; // motor command (PWM) drawn as a full-length arrow
  color: string;     // the law's colour
  handColor: string; // your push
  live: React.MutableRefObject<LiveData>;
  focusX: React.MutableRefObject<number>;
  interactive: boolean; // false with a device connected: the real knob moves the object
  onDrag: (ticks: number) => void;
  onRelease: () => void;
  onFirstTouch: () => void;
}

export const TrackScene = memo(function TrackScene(p: TrackSceneProps) {
  const { camera, gl, controls } = useThree() as any;
  const spring = p.walls === "spring";
  const wallDepth = spring ? SPRING_LENGTH : BUMPER_DEPTH;
  const maxPress = spring ? 0.7 : 0.6; // fraction of the wall's depth that can be pressed in

  const geo = useMemo(() => {
    const span = Math.max(1, p.wallHi - p.wallLo);
    const k = WALL_SPAN / span;
    const centre = (p.wallHi + p.wallLo) / 2;
    const X = (t: number) => (t - centre) * k;
    const toTicks = (x: number) => x / k + centre;
    const faceHi = X(p.wallHi) + CART_HALF; // the object touches the wall when the firmware reaches it
    const faceLo = X(p.wallLo) - CART_HALF;
    const length = faceHi - faceLo + 2 * (wallDepth + 0.45);
    const ticks = Array.from({ length: 11 }, (_, i) => ({ x: X(p.wallLo) + (i / 10) * (X(p.wallHi) - X(p.wallLo)), major: false }))
      .filter((t) => Math.abs(t.x - X(0)) > 0.25);
    ticks.push({ x: X(0), major: true }); // where the object starts (position 0)
    return { X, toTicks, faceHi, faceLo, length, ticks };
  }, [p.wallHi, p.wallLo, wallDepth]);

  const obj = useRef<THREE.Group>(null);
  const wheels = useRef<THREE.Object3D[]>([]);
  const wallHiRef = useRef<BumperHandle>(null);
  const wallLoRef = useRef<BumperHandle>(null);
  const arrowA = useRef<ArrowHandle>(null); // motor push, or the wall's push in Law 3
  const arrowB = useRef<ArrowHandle>(null); // your push
  const shown = useRef({ x: geo.X(p.live.current.pos), pressHi: 0, pressLo: 0, impactHi: { amp: 0, t: 0 }, impactLo: { amp: 0, t: 0 } });
  const reduce = prefersReducedMotion();

  // ---- dragging (same as moving the knob by hand) ----
  const drag = useRef({ active: false, offset: 0 });
  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.48), []);
  const ray = useMemo(() => new THREE.Raycaster(), []);
  const ticksAtPointer = (clientX: number, clientY: number) => {
    const r = gl.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), camera);
    const hit = new THREE.Vector3();
    return ray.ray.intersectPlane(plane, hit) ? geo.toTicks(hit.x) : null;
  };
  const onPointerDown = (e: any) => {
    if (!p.interactive) return;
    e.stopPropagation();
    const t = ticksAtPointer(e.clientX, e.clientY);
    drag.current = { active: true, offset: t === null ? 0 : t - p.live.current.pos };
    p.onFirstTouch();
    p.onDrag(p.live.current.pos);
    if (controls) controls.enabled = false;
    document.body.style.cursor = "grabbing";
    const move = (ev: PointerEvent) => {
      const tt = ticksAtPointer(ev.clientX, ev.clientY);
      if (tt !== null) p.onDrag(tt - drag.current.offset);
    };
    const up = () => {
      drag.current.active = false;
      p.onRelease();
      if (controls) controls.enabled = true;
      document.body.style.cursor = "";
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  useFrame((_, dt) => {
    const s = shown.current;
    const d = p.live.current;
    const target = geo.X(d.pos);

    // follow the knob smoothly (device telemetry arrives only every 100 ms)
    const prevX = s.x;
    s.x += (target - s.x) * (1 - Math.exp(-dt * 30));

    // the object presses into a wall past the wall position
    const front = s.x + CART_HALF, back = s.x - CART_HALF;
    const pressHi = Math.min(maxPress, Math.max(0, (front - geo.faceHi) / wallDepth));
    const pressLo = Math.min(maxPress, Math.max(0, (geo.faceLo - back) / wallDepth));
    const speed = Math.abs(d.vel);
    if (!spring && !reduce) {
      if (pressHi > 0 && s.pressHi === 0 && speed > IMPACT_SPEED) s.impactHi = { amp: Math.min(1, speed / 2000), t: 0 };
      if (pressLo > 0 && s.pressLo === 0 && speed > IMPACT_SPEED) s.impactLo = { amp: Math.min(1, speed / 2000), t: 0 };
    }
    s.pressHi = pressHi; s.pressLo = pressLo;
    // signature: rubber bumpers bounce on impact (damped spring, ~0.8 s)
    const bounce = (imp: { amp: number; t: number }) => {
      if (imp.amp === 0) return 0;
      imp.t += dt;
      if (imp.t > 0.8) { imp.amp = 0; return 0; }
      return imp.amp * 0.4 * Math.exp(-imp.t * 9) * Math.cos(imp.t * 38);
    };
    wallHiRef.current?.setSquash(pressHi + bounce(s.impactHi));
    wallLoRef.current?.setSquash(pressLo + bounce(s.impactLo));

    // the object cannot go further than the pressed-in wall
    const x = Math.min(geo.faceHi + maxPress * wallDepth - CART_HALF, Math.max(geo.faceLo - maxPress * wallDepth + CART_HALF, s.x));
    if (obj.current) obj.current.position.x = x;
    const roll = (s.x - prevX) / WHEEL_R;
    for (const w of wheels.current) w.rotation.z -= roll;
    p.focusX.current = x;

    if (p.arrows === "motor") {
      // above the object: the motor's push (law colour) and your hand (teal, while dragging)
      arrowA.current?.set(x, (d.cmd / p.fullScale) * 0.9);
      arrowB.current?.set(x, d.dragging ? Math.max(-1.1, Math.min(1.1, d.vel / 2500)) : 0);
    } else {
      // Law 3: at the contact point, the wall's push on the object and the object's
      // push on the wall: equal length, opposite direction
      // Both arrows sit on the cart's side of the contact so neither runs over the wall post:
      // your push ends at the contact, pointing into the wall; the wall's push starts there, pointing back.
      const len = Math.min(0.95, (Math.abs(d.cmd) / p.fullScale) * 0.95);
      const touching = pressHi > 0 || pressLo > 0;
      const dir = pressHi > 0 ? 1 : -1; // which wall
      const contact = x + dir * CART_HALF;
      arrowA.current?.set(contact, touching ? -dir * len : 0);
      arrowB.current?.set(contact - dir * (len + 0.27), touching ? dir * len : 0);
    }
  });

  const WallKind = spring ? SpringWall : Wall;
  return (
    <group>
      <Track length={geo.length} ticks={geo.ticks} />
      <WallKind ref={wallHiRef} face={geo.faceHi} side={1} color={p.color} />
      <WallKind ref={wallLoRef} face={geo.faceLo} side={-1} color={p.color} />
      <Cart
        ref={obj}
        color={p.color}
        label={p.object.label}
        variant={p.object.variant}
        size={p.object.size}
        wheelsRef={wheels}
        onPointerDown={onPointerDown}
        onPointerOver={() => { if (p.interactive && !drag.current.active) document.body.style.cursor = "grab"; }}
        onPointerOut={() => { if (!drag.current.active) document.body.style.cursor = ""; }}
      />
      <ForceArrow ref={arrowA} color={p.color} y={p.arrows === "pair" ? 1.25 : 1.5} />
      <ForceArrow ref={arrowB} color={p.handColor} y={p.arrows === "pair" ? 1.6 : 1.85} />
    </group>
  );
});
