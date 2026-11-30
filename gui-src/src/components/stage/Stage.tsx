/**
 * Full-window 3D stage: canvas, lighting, table, background and the camera rig.
 * The law scenes render inside it as children.
 */
import { ReactNode, useEffect, useImperativeHandle, useRef, forwardRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { RoomLighting, SCENE, Table, prefersReducedMotion } from "./parts";

/** Values written by App's 50 Hz loop and read by the scene every frame. */
export interface LiveData {
  pos: number; // encoder ticks (simulated or from the device)
  vel: number; // ticks per second
  cmd: number; // motor command, PWM units, signed
  dragging: boolean;
}

export interface CameraApi {
  zoomIn: () => void;
  zoomOut: () => void;
  reset: () => void;
}

const HOME_WIDE = { pos: new THREE.Vector3(1.2, 5.2, 10.5), target: new THREE.Vector3(0, 0.3, 0), fov: 38 };
const HOME_TALL = { pos: new THREE.Vector3(0, 12, 19), target: new THREE.Vector3(0, 0.3, 0), fov: 50 };
const FOLLOW_DISTANCE = 8; // closer than this, the camera follows the object along the track

const CameraRig = forwardRef<CameraApi, { focusX: React.MutableRefObject<number> }>(function CameraRig({ focusX }, ref) {
  const { camera, size } = useThree();
  const controls = useRef<any>(null);
  const glide = useRef<{ t: number; fromPos: THREE.Vector3; fromTarget: THREE.Vector3; toPos: THREE.Vector3; toTarget: THREE.Vector3 } | null>(null);
  const reduce = prefersReducedMotion();

  const home = () => (size.width / size.height < 1 ? HOME_TALL : HOME_WIDE);

  useEffect(() => {
    const h = home();
    const cam = camera as THREE.PerspectiveCamera;
    cam.fov = h.fov; cam.updateProjectionMatrix();
    cam.position.copy(h.pos);
    controls.current?.target.copy(h.target);
    controls.current?.update();
  }, [size.width < size.height]);

  useImperativeHandle(ref, () => ({
    zoomIn: () => dolly(0.8),
    zoomOut: () => dolly(1.25),
    reset: () => {
      const h = home();
      const c = controls.current; if (!c) return;
      if (reduce) { camera.position.copy(h.pos); c.target.copy(h.target); return; }
      glide.current = { t: 0, fromPos: camera.position.clone(), fromTarget: c.target.clone(), toPos: h.pos.clone(), toTarget: h.target.clone() };
    },
  }));

  function dolly(f: number) {
    const c = controls.current; if (!c) return;
    const d = camera.position.clone().sub(c.target).multiplyScalar(f);
    const len = d.length();
    if (len < c.minDistance || len > c.maxDistance) return;
    camera.position.copy(c.target).add(d);
  }

  useFrame((_, dt) => {
    const c = controls.current; if (!c) return;
    if (glide.current) {
      const g = glide.current;
      g.t = Math.min(1, g.t + dt / 0.6);
      const k = g.t < 0.5 ? 4 * g.t ** 3 : 1 - (-2 * g.t + 2) ** 3 / 2; // ease-in-out
      camera.position.lerpVectors(g.fromPos, g.toPos, k);
      c.target.lerpVectors(g.fromTarget, g.toTarget, k);
      if (g.t >= 1) glide.current = null;
    } else if (camera.position.distanceTo(c.target) < FOLLOW_DISTANCE) {
      const k = reduce ? 1 : Math.min(1, dt * 4);
      const shift = (focusX.current - c.target.x) * k;
      c.target.x += shift; camera.position.x += shift;
    }
    c.update();
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping={!reduce}
      minDistance={3.5}
      maxDistance={26}
      maxPolarAngle={Math.PI * 0.47}
    />
  );
});

export const Stage = forwardRef<CameraApi, { children: ReactNode; focusX: React.MutableRefObject<number> }>(function Stage({ children, focusX }, ref) {
  return (
    <Canvas
      shadows="soft"
      dpr={[1, 2]}
      camera={{ fov: HOME_WIDE.fov, position: HOME_WIDE.pos.toArray(), near: 0.1, far: 100 }}
      gl={{ antialias: true, toneMappingExposure: 1.05 }}
      style={{ touchAction: "none" }}
    >
      <color attach="background" args={[SCENE.wall]} />
      <fog attach="fog" args={[SCENE.wall, 18, 34]} />
      <RoomLighting />
      <Table />
      {children}
      <CameraRig ref={ref} focusX={focusX} />
    </Canvas>
  );
});
