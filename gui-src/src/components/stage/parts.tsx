/**
 * Reusable pieces of the 3D tabletop kit (DESIGN.md: "wooden tabletop science kit").
 * Everything is generated in code; there are no texture or model files to load,
 * so the app works offline.
 */
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import { useThree } from "@react-three/fiber";
import { RoundedBox } from "@react-three/drei";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

export const SCENE = {
  wall: "#dfe9ef",
  table: "#b98a5e",
  tableGrain: "#6e4a2b",
  board: "#d9b98c",
  boardGrain: "#a07a4e",
  post: "#8a5a34",
  postGrain: "#4b2f19",
  bumper: "#f2c230",
  steel: "#c9cfd4",
  tyre: "#1f2326",
};

export const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Small deterministic random so the wood grain looks the same every launch. */
function seeded(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

export function useWoodTexture(base: string, grain: string, opts: { w?: number; h?: number; rings?: number; repeat?: number; seed?: number } = {}) {
  const { w = 1024, h = 256, rings = 70, repeat = 1, seed = 7 } = opts;
  const tex = useMemo(() => {
    const rnd = seeded(seed);
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const g = c.getContext("2d")!;
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < rings; i++) {
      g.strokeStyle = grain;
      g.globalAlpha = 0.08 + rnd() * 0.12;
      g.lineWidth = 1 + rnd() * 3;
      const y = rnd() * h;
      g.beginPath(); g.moveTo(0, y);
      for (let x = 0; x <= w; x += 32) g.lineTo(x, y + Math.sin(x / (60 + i)) * 4 + (rnd() - 0.5) * 2);
      g.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
    return t;
  }, [base, grain, w, h, rings, repeat, seed]);
  useEffect(() => () => tex.dispose(), [tex]);
  return tex;
}

/** Soft studio reflections for the steel and paint, built locally (no HDR download). */
export function RoomLighting() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.45; // three r16x+ renders RoomEnvironment brighter; keep paint saturated
    return () => { scene.environment = null; env.dispose(); pmrem.dispose(); };
  }, [gl, scene]);
  return (
    <>
      <hemisphereLight args={["#f4f8fb", "#7a5c40", 0.55]} />
      <directionalLight
        position={[4, 9, 5]}
        intensity={2.2}
        color="#fff6ea"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-8}
        shadow-camera-right={8}
        shadow-camera-top={6}
        shadow-camera-bottom={-6}
        shadow-camera-near={1}
        shadow-camera-far={30}
        shadow-radius={4}
        shadow-bias={-0.0004}
      />
    </>
  );
}

export function Table() {
  const map = useWoodTexture(SCENE.table, SCENE.tableGrain, { repeat: 3, seed: 3 });
  return (
    <mesh position={[0, -0.2, 0]} receiveShadow>
      <boxGeometry args={[26, 0.4, 12]} />
      <meshStandardMaterial map={map} roughness={0.65} />
    </mesh>
  );
}

/** Wooden track board with two steel rails and tick marks. */
export function Track({ length, ticks }: { length: number; ticks: { x: number; major: boolean }[] }) {
  const map = useWoodTexture(SCENE.board, SCENE.boardGrain, { seed: 11 });
  return (
    <group>
      <RoundedBox args={[length, 0.16, 1.3]} radius={0.04} smoothness={4} position={[0, 0.08, 0]} castShadow receiveShadow>
        <meshStandardMaterial map={map} roughness={0.55} />
      </RoundedBox>
      {[-0.36, 0.36].map((z) => (
        <mesh key={z} position={[0, 0.2, z]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.035, 0.035, length - 0.2, 16]} />
          <meshStandardMaterial color={SCENE.steel} metalness={0.9} roughness={0.28} />
        </mesh>
      ))}
      {ticks.map((t, i) => (
        <mesh key={i} position={[t.x, 0.163, 0.55]}>
          <boxGeometry args={[0.02, 0.005, t.major ? 0.5 : 0.22]} />
          <meshStandardMaterial color="#5a4128" roughness={0.8} />
        </mesh>
      ))}
    </group>
  );
}

export const BUMPER_DEPTH = 0.18;

export interface BumperHandle {
  /** squash 0..1 (fraction of the bumper's depth that is pressed in) */
  setSquash: (s: number) => void;
}

/**
 * Wall post with a yellow rubber bumper. `face` is where the bumper's free face
 * sits when not pressed; `side` is +1 for a wall on the right, -1 on the left.
 */
export const Wall = forwardRef<BumperHandle, { face: number; side: 1 | -1; color?: string }>(function Wall({ face, side }, ref) {
  const postMap = useWoodTexture(SCENE.post, SCENE.postGrain, { w: 256, h: 512, rings: 40, seed: side > 0 ? 5 : 9 });
  const bumper = useRef<THREE.Group>(null);
  useImperativeHandle(ref, () => ({
    setSquash(s: number) {
      const b = bumper.current; if (!b) return;
      const k = Math.max(-0.3, Math.min(0.6, s));
      b.scale.x = 1 - k;
      const bulge = 1 + 0.25 * Math.max(0, k);
      b.scale.y = bulge; b.scale.z = bulge;
    },
  }), []);
  const anchor = face + side * BUMPER_DEPTH; // bumper is fixed to the post at this x
  return (
    <group>
      <RoundedBox args={[0.3, 1.1, 1.3]} radius={0.05} smoothness={4} position={[anchor + side * 0.15, 0.71, 0]} castShadow receiveShadow>
        <meshStandardMaterial map={postMap} roughness={0.6} />
      </RoundedBox>
      {/* the group's origin is on the post side, so scaling x squashes toward the post */}
      <group ref={bumper} position={[anchor, 0.48, 0]}>
        <RoundedBox args={[BUMPER_DEPTH, 0.5, 0.9]} radius={0.07} smoothness={6} position={[-side * BUMPER_DEPTH / 2, 0, 0]} castShadow>
          <meshStandardMaterial color={SCENE.bumper} roughness={0.85} />
        </RoundedBox>
      </group>
    </group>
  );
});

function useLabelTexture(text: string, ink = "#ffffff") {
  const tex = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 256; c.height = 128;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    const draw = () => {
      const g = c.getContext("2d")!;
      g.clearRect(0, 0, 256, 128);
      g.fillStyle = ink;
      g.font = "700 64px Lexend, sans-serif";
      g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(text, 128, 68);
      t.needsUpdate = true;
    };
    draw();
    document.fonts?.ready.then(draw);
    return t;
  }, [text, ink]);
  useEffect(() => () => tex.dispose(), [tex]);
  return tex;
}

export const CART_HALF = 0.5;
export const WHEEL_R = 0.15;

/**
 * The object on the track. "cart": painted metal cart. "crate": a wooden crate
 * on a low steel trolley; `size` scales the crate (light vs heavy).
 * Wheels are exposed so the scene can spin them.
 */
export const Cart = forwardRef<THREE.Group, {
  color: string;
  label: string;
  variant?: "cart" | "crate";
  size?: number;
  wheelsRef: React.MutableRefObject<THREE.Object3D[]>;
  onPointerDown?: (e: any) => void;
  onPointerOver?: () => void;
  onPointerOut?: () => void;
}>(function Cart({ color, label, variant = "cart", size = 1, wheelsRef, onPointerDown, onPointerOver, onPointerOut }, ref) {
  // white on painted metal; dark ink on the crate's light-coloured band
  const labelTex = useLabelTexture(label, variant === "crate" ? "#1d2a33" : "#ffffff");
  const crateMap = useWoodTexture("#c99a62", "#7a5230", { w: 512, h: 512, rings: 50, seed: 21 });
  wheelsRef.current = [];
  const crateH = 0.62 * size;
  return (
    <group ref={ref} onPointerDown={onPointerDown} onPointerOver={onPointerOver} onPointerOut={onPointerOut}>
      {variant === "cart" ? (
        <>
          <RoundedBox args={[CART_HALF * 2, 0.42, 0.78]} radius={0.08} smoothness={6} position={[0, 0.48, 0]} castShadow>
            <meshPhysicalMaterial color={color} metalness={0.25} roughness={0.32} clearcoat={0.8} clearcoatRoughness={0.2} />
          </RoundedBox>
          <mesh position={[0, 0.48, 0.392]}>
            <planeGeometry args={[0.62, 0.31]} />
            <meshStandardMaterial map={labelTex} transparent roughness={0.4} />
          </mesh>
        </>
      ) : (
        <>
          {/* steel trolley deck */}
          <RoundedBox args={[CART_HALF * 2, 0.08, 0.86]} radius={0.02} smoothness={3} position={[0, 0.33, 0]} castShadow>
            <meshStandardMaterial color={SCENE.steel} metalness={0.8} roughness={0.35} />
          </RoundedBox>
          {/* wooden crate, painted band in the law colour */}
          <group position={[0, 0.37 + crateH / 2, 0]} scale={[Math.min(1, 0.8 + 0.2 * size), 1, Math.min(1.1, 0.8 + 0.25 * size)]}>
            <RoundedBox args={[0.96, crateH, 0.8]} radius={0.03} smoothness={3} castShadow>
              <meshStandardMaterial map={crateMap} roughness={0.75} />
            </RoundedBox>
            <mesh position={[0, 0, 0.402]}>
              <planeGeometry args={[0.96, Math.min(0.3, crateH * 0.45)]} />
              <meshStandardMaterial color={color} roughness={0.6} />
            </mesh>
            <mesh position={[0, 0, 0.404]}>
              <planeGeometry args={[0.62, 0.31]} />
              <meshStandardMaterial map={labelTex} transparent roughness={0.4} />
            </mesh>
          </group>
        </>
      )}
      {[-0.32, 0.32].flatMap((x) => [-0.4, 0.4].map((z) => (
        <group key={`${x}${z}`} position={[x, 0.25, z]} ref={(o) => { if (o) wheelsRef.current.push(o); }}>
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[WHEEL_R, WHEEL_R, 0.09, 28]} />
            <meshStandardMaterial color={SCENE.tyre} roughness={0.9} />
          </mesh>
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.06, 0.06, 0.1, 16]} />
            <meshStandardMaterial color="#d9dde0" metalness={0.85} roughness={0.25} />
          </mesh>
          <mesh>
            <boxGeometry args={[0.2, 0.025, 0.1]} />
            <meshStandardMaterial color="#d9dde0" metalness={0.85} roughness={0.25} />
          </mesh>
        </group>
      )))}
    </group>
  );
});

/** Spring wall: post, steel coil and a push plate. `face` is the plate's rest position. */
export const SPRING_LENGTH = 0.6;
export const SpringWall = forwardRef<BumperHandle, { face: number; side: 1 | -1; color: string }>(function SpringWall({ face, side, color }, ref) {
  const postMap = useWoodTexture(SCENE.post, SCENE.postGrain, { w: 256, h: 512, rings: 40, seed: side > 0 ? 6 : 10 });
  const spring = useRef<THREE.Group>(null);
  const plate = useRef<THREE.Group>(null);
  const anchor = face + side * (SPRING_LENGTH + 0.06); // post face
  const coil = useMemo(() => {
    const turns = 7, r = 0.17, pts: THREE.Vector3[] = [];
    for (let i = 0; i <= turns * 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      pts.push(new THREE.Vector3(i / (turns * 32), Math.sin(a) * r, Math.cos(a) * r)); // unit length along x
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), turns * 64, 0.025, 8, false);
  }, []);
  useEffect(() => () => coil.dispose(), [coil]);
  useImperativeHandle(ref, () => ({
    // s: compression as a fraction of the spring length (0..0.7)
    setSquash(s: number) {
      const c = Math.max(0, Math.min(0.7, s)) * SPRING_LENGTH;
      if (plate.current) plate.current.position.x = face + side * c;
      if (spring.current) spring.current.scale.x = SPRING_LENGTH - c;
    },
  }), [face, side]);
  return (
    <group>
      <RoundedBox args={[0.3, 1.1, 1.3]} radius={0.05} smoothness={4} position={[anchor + side * 0.15, 0.71, 0]} castShadow receiveShadow>
        <meshStandardMaterial map={postMap} roughness={0.6} />
      </RoundedBox>
      {/* coil runs from the post toward the plate; scale.x is its current length */}
      <group ref={spring} position={[anchor, 0.48, 0]} rotation={[0, side > 0 ? Math.PI : 0, 0]} scale={[SPRING_LENGTH, 1, 1]}>
        <mesh geometry={coil} castShadow>
          <meshStandardMaterial color={SCENE.steel} metalness={0.9} roughness={0.3} />
        </mesh>
      </group>
      <group ref={plate} position={[face, 0.48, 0]}>
        <RoundedBox args={[0.06, 0.56, 0.86]} radius={0.02} smoothness={3} position={[side * 0.03, 0, 0]} castShadow>
          <meshStandardMaterial color={color} roughness={0.45} metalness={0.2} />
        </RoundedBox>
      </group>
    </group>
  );
});

export interface ArrowHandle {
  /** place the arrow: starts at x, points along +x for positive length */
  set: (x: number, length: number) => void;
}

/** A solid 3D force arrow floating above the object. */
export const ForceArrow = forwardRef<ArrowHandle, { color: string; y: number }>(function ForceArrow({ color, y }, ref) {
  const group = useRef<THREE.Group>(null);
  const shaft = useRef<THREE.Mesh>(null);
  const head = useRef<THREE.Mesh>(null);
  useImperativeHandle(ref, () => ({
    set(x: number, length: number) {
      const g = group.current, s = shaft.current, h = head.current;
      if (!g || !s || !h) return;
      const L = Math.abs(length);
      g.visible = L > 0.05;
      if (!g.visible) return;
      const dir = Math.sign(length);
      g.position.set(x, y, 0);
      s.scale.y = L;
      s.position.x = dir * L / 2;
      h.position.x = dir * (L + 0.12);
      h.rotation.z = -dir * Math.PI / 2;
    },
  }), [y]);
  return (
    <group ref={group} visible={false}>
      <mesh ref={shaft} rotation={[0, 0, -Math.PI / 2]}>
        <cylinderGeometry args={[0.06, 0.06, 1, 16]} />
        <meshStandardMaterial color={color} roughness={0.4} emissive={color} emissiveIntensity={0.15} />
      </mesh>
      <mesh ref={head} rotation={[0, 0, -Math.PI / 2]}>
        <coneGeometry args={[0.15, 0.3, 24]} />
        <meshStandardMaterial color={color} roughness={0.4} emissive={color} emissiveIntensity={0.15} />
      </mesh>
    </group>
  );
});
