/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef, useMemo, useCallback, useTransition } from "react";
import { 
  ActiveTab, 
  Newton1Params, 
  Newton2Params, 
  Newton3Params, 
  HapticTelemetry, 
  SerialPortWrapper 
} from "./types";
import { Law1Screen, Law2Screen, Law3Screen } from "./components/screens/LawScreens";
import { CommonProps } from "./components/screens/ExperimentShell";
import { TeacherPanel } from "./components/ui/TeacherPanel";
import { DeviceLostCard, SensorMissingCard } from "./components/ui/Overlay";
import { NEWTON1_DEFAULTS, NEWTON2_DEFAULTS, NEWTON3_DEFAULTS } from "./defaults";
import { LiveData } from "./components/stage/Stage";
import {
  FirmwareState,
  LawNumber,
  SAMPLING_TIME_MS,
  L2_MAX_FORCE,
  L3_MAX_FORCE,
  firmwareReset,
  stepFirmware,
  stepPlant,
  simTravelRange,
} from "./utils/physics";

const lawForTab = (tab: ActiveTab): LawNumber | null =>
  tab === ActiveTab.NEWTON_1 ? 1 : tab === ActiveTab.NEWTON_2 ? 2 : tab === ActiveTab.NEWTON_3 ? 3 : null;

// USB vendor IDs of Arduino boards (Arduino LLC, Arduino SRL)
const ARDUINO_USB_VENDOR_IDS = [0x2341, 0x2a03];

// Device speed: average over this many telemetry lines (~0.5 s at the firmware's 100 ms rate)
const HW_SPEED_WINDOW = 6;
// Bigger position jumps between two telemetry lines are the firmware re-zeroing, not motion
const HW_MAX_STEP = 4000; // ticks

// Fastest hand speed carried into the simulated knob when the handle is let go
const MAX_RELEASE_SPEED = 5000; // ticks/s

// The firmware has no stop command. To let go of the motor on a real device,
// send Law 3 with zero stiffness and walls far beyond any reachable position:
// the firmware then commands 0 everywhere. Uses only the existing W3 line.
const RELEASE_PACKET = "W3,0,2000000000,-2000000000,8\n";

/**
 * Parse one line of firmware telemetry.
 * Firmware format (every 100 ms): "Position:1234,ActiveLaw:3,MotorPWM:-45,Millis:51200"
 * (Millis, the firmware's clock, was added later; older firmware omits it.)
 * A bare integer line is also accepted as a position, for older firmware.
 * Returns null for non-telemetry lines such as "[SYSTEM ARMED] ..." or "Encoder Missing!".
 */
type TelemetryFields = { position: number; activeLaw?: number; motorPWM?: number; millis?: number };

function parseTelemetryLine(line: string): TelemetryFields | null {
  if (/^-?\d+$/.test(line)) {
    return { position: parseInt(line, 10) };
  }
  let position: number | undefined;
  let activeLaw: number | undefined;
  let motorPWM: number | undefined;
  let millis: number | undefined;
  for (const part of line.split(",")) {
    const sep = part.indexOf(":");
    if (sep === -1) continue;
    const key = part.slice(0, sep).trim().toLowerCase();
    const val = parseInt(part.slice(sep + 1).trim(), 10);
    if (isNaN(val)) continue;
    if (key === "position") position = val;
    else if (key === "activelaw") activeLaw = val;
    else if (key === "motorpwm") motorPWM = val;
    else if (key === "millis") millis = val;
  }
  if (position === undefined) return null;
  return { position, activeLaw, motorPWM, millis };
}

export default function App() {
  // Navigation & View active tab
  const [activeTab, setActiveTabPrivate] = useState<ActiveTab>(ActiveTab.NEWTON_1);
  const [, startTransitionHook] = useTransition();

  // Web Serial Port Connection wrapper
  const [serialState, setSerialState] = useState<SerialPortWrapper>({
    port: null,
    reader: null,
    writer: null,
    connected: false,
    portInfo: "Not connected",
  });

  // Simulator Fallback state
  const [isSimulating, setIsSimulating] = useState<boolean>(true);

  // Teacher panel and "Hapkit was unplugged" card
  const [teacherOpen, setTeacherOpen] = useState<boolean>(false);
  const closeTeacher = useCallback(() => setTeacherOpen(false), []);
  const [deviceLost, setDeviceLost] = useState<boolean>(false);
  const [encoderMissing, setEncoderMissing] = useState<boolean>(false);

  // Serial Console Stream Logs
  const [serialLogs, setSerialLogs] = useState<{ type: "in" | "out" | "sys"; text: string; time: string }[]>([]);

  // Haptic Physics settings. Defaults equal the firmware's MASTER TUNING PANEL.
  const [newton1, setNewton1] = useState<Newton1Params>(NEWTON1_DEFAULTS);
  const [newton2, setNewton2] = useState<Newton2Params>(NEWTON2_DEFAULTS);
  const [newton3, setNewton3] = useState<Newton3Params>(NEWTON3_DEFAULTS);

  // Synced status flags for strict isolation model
  const [isNewton1Synced, setIsNewton1Synced] = useState<boolean>(true);
  const [isNewton2Synced, setIsNewton2Synced] = useState<boolean>(true);
  const [isNewton3Synced, setIsNewton3Synced] = useState<boolean>(true);

  // Master telemetry coordinates (firmware cumulative encoder position, reset to 0 on W1/W2/W3)
  const [rawEncoder, setRawEncoder] = useState<number>(0);
  const [unwrappedPos, setUnwrappedPos] = useState<number>(0);
  const [velocity, setVelocity] = useState<number>(0);
  const [acceleration, setAcceleration] = useState<number>(0);

  // Active motor command state
  const [appliedForce, setAppliedForce] = useState<number>(0); // |motor command| in PWM units
  const [motorCommandDir, setMotorCommandDir] = useState<number>(1); // direction 0 or 1
  const [isClamped, setIsClamped] = useState<boolean>(false);
  const [signedMotorCommand, setSignedMotorCommand] = useState<number>(0);

  // Firmware state as seen by the simulator (systemState and ultra_smooth_velocity)
  const [fwSystemState, setFwSystemState] = useState<number>(2);
  const [fwSmoothVelocity, setFwSmoothVelocity] = useState<number>(0);

  // Telemetry buffer history for real-time charting overlays
  const [telemetryHistory, setTelemetryHistory] = useState<HapticTelemetry[]>([]);

  // Refs for tracking previous tick times and states to maintain clean integration constants
  const prevTimeRef = useRef<number>(Date.now());
  const prevRawEncoderRef = useRef<number>(0);
  const prevUnwrappedPosRef = useRef<number>(0);
  const prevVelocityRef = useRef<number>(0);
  const activeTabRef = useRef<ActiveTab>(activeTab);

  // Cache settings in refs for background loop consumption matching high-frequency thread
  const newton1Ref = useRef(newton1);
  const newton2Ref = useRef(newton2);
  const newton3Ref = useRef(newton3);
  const isSimulatingRef = useRef(isSimulating);
  const unwrappedPosRef = useRef(unwrappedPos);

  const isNewton1SyncedRef = useRef(isNewton1Synced);
  const isNewton2SyncedRef = useRef(isNewton2Synced);
  const isNewton3SyncedRef = useRef(isNewton3Synced);

  useEffect(() => { newton1Ref.current = newton1; }, [newton1]);
  useEffect(() => { newton2Ref.current = newton2; }, [newton2]);
  useEffect(() => { newton3Ref.current = newton3; }, [newton3]);
  useEffect(() => { isSimulatingRef.current = isSimulating; }, [isSimulating]);
  useEffect(() => { unwrappedPosRef.current = unwrappedPos; }, [unwrappedPos]);
  useEffect(() => { activeTabRef.current = activeTab; }, [activeTab]);

  useEffect(() => { isNewton1SyncedRef.current = isNewton1Synced; }, [isNewton1Synced]);
  useEffect(() => { isNewton2SyncedRef.current = isNewton2Synced; }, [isNewton2Synced]);
  useEffect(() => { isNewton3SyncedRef.current = isNewton3Synced; }, [isNewton3Synced]);

  // Explicit execution gate for simulations
  const [isSimActive, setIsSimActive] = useState<boolean>(false);
  const isSimActiveRef = useRef<boolean>(false);

  useEffect(() => {
    isSimActiveRef.current = isSimActive;
  }, [isSimActive]);

  // ---- Simulated device (used when no hardware is connected) ----
  const fwStateRef = useRef<FirmwareState>(firmwareReset(1)); // firmware runtime variables
  const lastFwStepRef = useRef({ motorCommand: 0, uncapped: 0 }); // last 10 ms sample's output
  const fwTimeAccumRef = useRef<number>(0); // ms not yet consumed by 10 ms samples
  const simPosRef = useRef<number>(0); // simulated knob position (ticks, fractional)
  const simVelRef = useRef<number>(0); // simulated knob speed (ticks/s)
  const draggingRef = useRef<boolean>(false); // is the sidebar handle being held?
  const handTargetRef = useRef<number>(0); // where the user's hand is holding the knob

  // Knob travel for the simulator: the active law's walls plus a margin
  const simRange = useMemo(
    () => simTravelRange(lawForTab(activeTab), { newton1, newton2, newton3 }),
    [activeTab, newton1, newton2, newton3]
  );
  const simRangeRef = useRef(simRange);
  useEffect(() => { simRangeRef.current = simRange; }, [simRange]);

  // Do what the firmware does when it receives a W1/W2/W3 line: reset the
  // encoder position to 0 and start the law from its initial state.
  const resetSimulatedFirmware = (tab: ActiveTab) => {
    const law = lawForTab(tab);
    fwStateRef.current = firmwareReset(law ?? 1);
    lastFwStepRef.current = { motorCommand: 0, uncapped: 0 };
    fwTimeAccumRef.current = 0;
    simPosRef.current = 0;
    simVelRef.current = 0;
    handTargetRef.current = 0;
    unwrappedPosRef.current = 0;
    prevUnwrappedPosRef.current = 0;
    setUnwrappedPos(0);
    setFwSystemState(fwStateRef.current.systemState);
    setFwSmoothVelocity(0);
  };

  // Starting the on-screen simulation acts like the device receiving the law.
  // Note: the firmware has no "stop" command; the motor keeps running the law
  // it was last given (W1/W2/W3), so nothing is sent to the Arduino here.
  useEffect(() => {
    if (isSimActive && !serialState.connected) resetSimulatedFirmware(activeTabRef.current);
  }, [isSimActive]);

  // Tab switching and exclusive mutual exclusion (see RELEASE_PACKET)
  const releaseMotor = () => {
    if (!serialState.connected || !serialState.writer) return;
    serialState.writer.write(new TextEncoder().encode(RELEASE_PACKET))
      .then(() => addLog("out", RELEASE_PACKET.trim() + "   (motor released)"))
      .catch((err: any) => addLog("sys", `Failed to release the motor: ${err?.message || err}`));
  };

  const setActiveTab = (tab: ActiveTab) => {
    // Stop the experiment on switch; on a real device, let go of the motor
    // so it sits idle until Start sends the new law
    setIsSimActive(false);
    releaseMotor();

    // Force ALL tabs synced state to false when we switch tabs
    setIsNewton1Synced(false);
    setIsNewton2Synced(false);
    setIsNewton3Synced(false);

    activeTabRef.current = tab;
    resetSimulatedFirmware(tab);

    startTransitionHook(() => {
      setActiveTabPrivate(tab);
    });
  };

  // The hand on the knob (3D drag, arrow keys, or the legacy sidebar handle):
  // while held, the hand sets the knob position. Stable callbacks: they only touch refs.
  const handleHandleDrag = useCallback((pos: number) => {
    if (!draggingRef.current) {
      draggingRef.current = true;
      simVelRef.current = 0;
    }
    handTargetRef.current = pos;
  }, []);
  const handleHandleRelease = useCallback(() => {
    draggingRef.current = false;
    simVelRef.current = Math.max(-MAX_RELEASE_SPEED, Math.min(MAX_RELEASE_SPEED, simVelRef.current));
  }, []);

  // Live values the 3D scene reads every frame (written by the 50 Hz loop below)
  const liveRef = useRef<LiveData>({ pos: 0, vel: 0, cmd: 0, dragging: false });

  // Push system logs
  const addLog = (type: "in" | "out" | "sys", text: string) => {
    const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    setSerialLogs((prev) => [...prev.slice(-90), { type, text, time: timeStr }]);
  };

  // Port Reader references for cleaning up
  const keepReadingRef = useRef<boolean>(false);

  // Live handles to the open port. Kept in a ref so the read loop's error path
  // can close the port even though it captured an older serialState.
  const portHandlesRef = useRef<{ port: any; reader: any; writer: any }>({ port: null, reader: null, writer: null });

  // Values reported by the Arduino itself (null until the first telemetry line arrives)
  const hwMotorPWMRef = useRef<number | null>(null);

  // Device speed, from the telemetry itself. Positions arrive only every ~100 ms,
  // so differentiating them in the 20 ms loop gave 4 zeros and 1 spike per line.
  // Instead: position change over the last ~0.5 s of lines, divided by the time between them.
  const hwSamplesRef = useRef<{ t: number; pos: number }[]>([]);
  const hwVelRef = useRef<number>(0);
  const resetHwVelocity = () => { hwSamplesRef.current = []; hwVelRef.current = 0; };
  const addHwSample = (pos: number, firmwareMillis?: number) => {
    const s = hwSamplesRef.current;
    // the firmware's own timestamp when it sends one; arrival time otherwise (older firmware)
    const t = firmwareMillis ?? performance.now();
    if (s.length && t <= s[s.length - 1].t) s.length = 0; // clock source changed or board restarted
    // a jump no hand or motor can make in one line is the firmware re-zeroing, not motion
    if (s.length && Math.abs(pos - s[s.length - 1].pos) > HW_MAX_STEP) s.length = 0;
    s.push({ t, pos });
    while (s.length > HW_SPEED_WINDOW) s.shift();
    if (s.length >= 3) {
      const span = (s[s.length - 1].t - s[0].t) / 1000;
      if (span > 0.15) hwVelRef.current = (s[s.length - 1].pos - s[0].pos) / span;
    }
  };
  const [hwActiveLaw, setHwActiveLaw] = useState<number | null>(null);

  // Scan & Connect Serial Port via Web Serial API
  const handleConnectSerial = async () => {
    if (!("serial" in navigator)) {
      addLog("sys", "Error: Web Serial API is not supported in this environment. Please run in an Electron app or supported browser.");
      return;
    }

    try {
      addLog("sys", "Scanning available local COM ports...");
      
      const approvedPorts = await (navigator as any).serial.getPorts();
      let port: any = null;

      if (approvedPorts && approvedPorts.length > 0) {
        // Prefer an Arduino board (USB vendor 0x2341 / 0x2A03), then any USB device, then the first port:
        // laptops often list Bluetooth or modem COM ports first.
        const vid = (p: any) => { try { return p.getInfo?.().usbVendorId as number | undefined; } catch { return undefined; } };
        port = approvedPorts.find((p: any) => ARDUINO_USB_VENDOR_IDS.includes(vid(p) ?? -1))
          ?? approvedPorts.find((p: any) => vid(p) !== undefined)
          ?? approvedPorts[0];
        const v = vid(port);
        addLog("sys", `Discovered ${approvedPorts.length} pre-approved device(s). Using ${v !== undefined ? `USB vendor 0x${v.toString(16).padStart(4, "0")}` : "the first port"}.`);
      } else {
        addLog("sys", "Executing active hardware discovery...");
        port = await (navigator as any).serial.requestPort();
      }

      if (!port) {
        throw new Error("No active physical COM ports discovered.");
      }
      
      await port.open({ baudRate: 115200 });
      addLog("sys", "Serial connection established successfully at 115200 baud.");

      // The firmware waits in `while(!Serial)` until the host raises DTR
      // (the Uno R4's USB serial reports "connected" only then). Raise it explicitly.
      try {
        await port.setSignals({ dataTerminalReady: true, requestToSend: true });
      } catch (e: any) {
        addLog("sys", `Could not set DTR/RTS: ${e?.message || e}`);
      }

      const reader = port.readable.getReader();
      const writer = port.writable.getWriter();
      portHandlesRef.current = { port, reader, writer };
      hwMotorPWMRef.current = null;
      setHwActiveLaw(null);
      setEncoderMissing(false);
      resetHwVelocity();

      // Closing the app does not reset the board, so it may still be running the
      // last law. Release the motor so the device is idle until Start.
      try {
        await writer.write(new TextEncoder().encode(RELEASE_PACKET));
        addLog("out", RELEASE_PACKET.trim() + "   (motor released on connect)");
      } catch (e: any) {
        addLog("sys", `Failed to release the motor on connect: ${e?.message || e}`);
      }

      setSerialState({
        port,
        reader,
        writer,
        connected: true,
        portInfo: "Connected to Hardware",
      });
      // The motor was just released, so the experiment is stopped: Start sends the law
      setIsSimActive(false);
      setIsSimulating(false);
      setDeviceLost(false);
      addLog("sys", "System linked. Reading continuous haptic telemetry.");

      keepReadingRef.current = true;
      readSerialLoop(reader);

    } catch (err: any) {
      addLog("sys", `Connection Failed: ${err?.message || err}`);
    }
  };

  // Serial Port read thread
  const readSerialLoop = async (reader: any) => {
    let lineAccumulator = "";
    const decoder = new TextDecoder();
    
    try {
      while (keepReadingRef.current) {
        const { value, done } = await reader.read();
        if (done) break;
        
        if (value) {
          const decodedChunk = decoder.decode(value, { stream: true });
          lineAccumulator += decodedChunk;
          
          const lines = lineAccumulator.split("\n");
          lineAccumulator = lines.pop() || "";

          for (const line of lines) {
            const cleanLine = line.trim();
            if (!cleanLine) continue;

            // Log every line, including status messages such as
            // "[SYSTEM ARMED] ..." and "Encoder Missing!"
            addLog("in", cleanLine);

            // The firmware repeats this every 2 s and sends nothing else when
            // the AS5600 angle sensor does not answer on I2C.
            if (/encoder missing/i.test(cleanLine)) { setEncoderMissing(true); continue; }
            // Printed after every W line, right after the firmware zeroes the position
            if (cleanLine.startsWith("[SYSTEM ARMED]")) { resetHwVelocity(); continue; }

            const fields = parseTelemetryLine(cleanLine);
            if (!fields) continue;
            setEncoderMissing(false);

            if (fields.motorPWM !== undefined) hwMotorPWMRef.current = fields.motorPWM;
            if (fields.activeLaw !== undefined) setHwActiveLaw(fields.activeLaw);

            // Use the real encoder position unclamped, so wall penetration is visible
            const finalPos = fields.position;
            addHwSample(finalPos, fields.millis);
            setUnwrappedPos(finalPos);
            const rawAngle = Math.round(((finalPos % 4096) + 4096) % 4096);
            setRawEncoder(rawAngle);
            prevRawEncoderRef.current = rawAngle;
          }
        }
      }
      // Stream ended without the user pressing Disconnect (e.g. board reset or unplugged)
      if (keepReadingRef.current) {
        addLog("sys", "Serial stream ended unexpectedly.");
        setDeviceLost(true);
        handleDisconnectSerial();
      }
    } catch (err: any) {
      addLog("sys", `Read Error: ${err?.message || err}`);
      if (keepReadingRef.current) setDeviceLost(true);
      handleDisconnectSerial();
    }
  };

  // Disconnect serial port cleanly
  const handleDisconnectSerial = async () => {
    keepReadingRef.current = false;
    const { port, reader, writer } = portHandlesRef.current;
    portHandlesRef.current = { port: null, reader: null, writer: null };

    // Each step is guarded on its own: after a cable unplug, cancel()/close()
    // can throw, and the port must still be closed so it can be reopened.
    if (reader) {
      try { await reader.cancel(); } catch (e) {}
      try { reader.releaseLock(); } catch (e) {}
    }
    if (writer) {
      try { await writer.close(); } catch (e) {}
      try { writer.releaseLock(); } catch (e) {}
    }
    if (port) {
      try { await port.close(); } catch (e) {}
    }

    hwMotorPWMRef.current = null;
    setHwActiveLaw(null);
    setEncoderMissing(false);
    resetHwVelocity();

    setSerialState({
      port: null,
      reader: null,
      writer: null,
      connected: false,
      portInfo: "Disconnected",
    });
    // Stop the experiment and start the simulated knob from 0, where the device was
    // last re-zeroed: otherwise the simulator carries on from its old, stale position.
    setIsSimActive(false);
    resetSimulatedFirmware(activeTabRef.current);
    setIsSimulating(true);
    addLog("sys", "Serial connection closed. Reverted to high-fidelity Simulator Mode.");
  };

  // Called by the Electron main process (main.js) just before the window closes:
  // let go of the motor, so the device does not keep pushing with no app open.
  useEffect(() => {
    const w = window as unknown as { __hapkitReleaseMotor?: () => Promise<void> };
    w.__hapkitReleaseMotor = async () => {
      const { writer } = portHandlesRef.current;
      if (!writer) return;
      try { await writer.write(new TextEncoder().encode(RELEASE_PACKET)); } catch { /* port already gone */ }
    };
    return () => { delete w.__hapkitReleaseMotor; };
  }, []);

  // Isolated Upload & Sync Handler
  const handleUploadSync = () => {
    let packet = "";
    if (activeTab === ActiveTab.NEWTON_1) {
      packet = `W1,${newton1.FIXED_CRUISE_SPEED},${newton1.UPPER_WALL},${newton1.LOWER_WALL},${newton1.RESOLUTION_DIVIDER},${newton1.DISTANCE_THRESHOLD},${newton1.DEADBAND_THRESHOLD},${newton1.UNLOCK_FORCE_THRESHOLD}\n`;
      setIsNewton1Synced(true);
      addLog("sys", `Uploaded Law 1 parameters: ConstantVelocity=${newton1.FIXED_CRUISE_SPEED}, Upper=${newton1.UPPER_WALL}, Lower=${newton1.LOWER_WALL}, ResDiv=${newton1.RESOLUTION_DIVIDER}, DistTh=${newton1.DISTANCE_THRESHOLD}, Deadband=${newton1.DEADBAND_THRESHOLD}, UnlockTh=${newton1.UNLOCK_FORCE_THRESHOLD}`);
    } else if (activeTab === ActiveTab.NEWTON_2) {
      packet = `W2,${newton2.K_reaction},${newton2.JITTER_KILL_FILTER},${newton2.UPPER_WALL},${newton2.LOWER_WALL},${newton2.UNLOCK_FORCE_THRESHOLD}\n`;
      setIsNewton2Synced(true);
      addLog("sys", `Uploaded Law 2 parameters: MassWeight=${newton2.K_reaction}, JitterFilter=${newton2.JITTER_KILL_FILTER}, Upper=${newton2.UPPER_WALL}, Lower=${newton2.LOWER_WALL}, UnlockTh=${newton2.UNLOCK_FORCE_THRESHOLD}`);
    } else if (activeTab === ActiveTab.NEWTON_3) {
      packet = `W3,${newton3.K_STIFF_WALL},${newton3.UPPER_WALL},${newton3.LOWER_WALL},${newton3.UNLOCK_FORCE_THRESHOLD}\n`;
      setIsNewton3Synced(true);
      addLog("sys", `Uploaded Law 3 parameters: Stiffness=${newton3.K_STIFF_WALL}, Upper=${newton3.UPPER_WALL}, Lower=${newton3.LOWER_WALL}, UnlockTh=${newton3.UNLOCK_FORCE_THRESHOLD}`);
    }

    if (serialState.connected && serialState.writer && packet) {
      const encoder = new TextEncoder();
      serialState.writer.write(encoder.encode(packet))
        .then(() => {
          addLog("out", packet.trim());
        })
        .catch((err: any) => {
          addLog("sys", `Failed to transmit sync package: ${err?.message || err}`);
        });
    } else {
      resetSimulatedFirmware(activeTab);
      addLog("sys", "Sync Package loaded into the simulated device (position reset to 0).");
    }
  };

  // ---- Dock actions (one main action per screen: Start / Stop) ----

  // Start: send this law's settings (device or simulator), then run.
  const handleStart = () => {
    handleUploadSync();
    setIsSimActive(true);
  };

  // Stop: end the experiment and let go of the motor (see releaseMotor)
  const handleStop = () => {
    setIsSimActive(false);
    releaseMotor();
  };

  // Start over: back to position 0 and the law's first state.
  const handleStartOver = () => {
    if (serialState.connected) handleUploadSync();
    else resetSimulatedFirmware(activeTab);
  };

  // Changing a setting re-sends the W line on hardware (see below), which
  // resets the device. Do the same to the simulated device.
  useEffect(() => {
    if (!serialState.connected) resetSimulatedFirmware(activeTabRef.current);
  }, [newton1, newton2, newton3]);

  // Auto-sync: when a setting of the running law changes, send it straight away.
  // Nothing is sent on connect, on a law switch or while stopped: the motor stays
  // idle until Start, which sends the current settings itself.
  const syncedWriterRef = useRef<any>(null);
  const lastParamsRef = useRef({ newton1, newton2, newton3 });
  useEffect(() => {
    const prev = lastParamsRef.current;
    lastParamsRef.current = { newton1, newton2, newton3 };
    if (serialState.writer !== syncedWriterRef.current) {
      syncedWriterRef.current = serialState.writer; // just connected or disconnected
      return;
    }
    const activeChanged =
      activeTab === ActiveTab.NEWTON_1 ? prev.newton1 !== newton1 :
      activeTab === ActiveTab.NEWTON_2 ? prev.newton2 !== newton2 :
      activeTab === ActiveTab.NEWTON_3 ? prev.newton3 !== newton3 : false;
    const synced =
      activeTab === ActiveTab.NEWTON_1 ? isNewton1Synced :
      activeTab === ActiveTab.NEWTON_2 ? isNewton2Synced : isNewton3Synced;
    if (!activeChanged || !(isSimActive && synced)) return;
    if (serialState.connected && serialState.writer) {
      let packet = "";
      if (activeTab === ActiveTab.NEWTON_1) {
        packet = `W1,${newton1.FIXED_CRUISE_SPEED},${newton1.UPPER_WALL},${newton1.LOWER_WALL},${newton1.RESOLUTION_DIVIDER},${newton1.DISTANCE_THRESHOLD},${newton1.DEADBAND_THRESHOLD},${newton1.UNLOCK_FORCE_THRESHOLD}\n`;
      } else if (activeTab === ActiveTab.NEWTON_2) {
        packet = `W2,${newton2.K_reaction},${newton2.JITTER_KILL_FILTER},${newton2.UPPER_WALL},${newton2.LOWER_WALL},${newton2.UNLOCK_FORCE_THRESHOLD}\n`;
      } else if (activeTab === ActiveTab.NEWTON_3) {
        packet = `W3,${newton3.K_STIFF_WALL},${newton3.UPPER_WALL},${newton3.LOWER_WALL},${newton3.UNLOCK_FORCE_THRESHOLD}\n`;
      }

      if (packet) {
        const encoder = new TextEncoder();
        serialState.writer.write(encoder.encode(packet))
          .then(() => {
            addLog("out", packet.trim());
          })
          .catch((err: any) => {
            console.error("Auto-sync failed:", err);
          });
      }
    }
  }, [newton1, newton2, newton3, activeTab, serialState.connected, serialState.writer]);

  // Primary High-Frequency Heartbeat Integration Loop (runs at ~50Hz)
  useEffect(() => {
    const loopInterval = setInterval(() => {
      const now = Date.now();
      const elapsedMs = now - prevTimeRef.current;
      const dt = Math.max(0.005, elapsedMs / 1000);
      prevTimeRef.current = now;

      const activeTabItem = activeTabRef.current;
      const law = lawForTab(activeTabItem);

      // Dynamic check of the synced status corresponding to active law
      const isSynced =
        activeTabItem === ActiveTab.NEWTON_1 ? isNewton1SyncedRef.current :
        activeTabItem === ActiveTab.NEWTON_2 ? isNewton2SyncedRef.current :
        activeTabItem === ActiveTab.NEWTON_3 ? isNewton3SyncedRef.current : true;
      const lawRunning = law !== null && isSimActiveRef.current && isSynced;

      let motorCommand = 0;
      let uncappedCommand = 0;

      if (!serialState.connected) {
        // Simulated device: run the firmware law every 10 ms, like the Arduino,
        // and move the simulated knob with the hand (while held) or the motor.
        const [minPos, maxPos] = simRangeRef.current;
        const params = { newton1: newton1Ref.current, newton2: newton2Ref.current, newton3: newton3Ref.current };
        const stepDt = SAMPLING_TIME_MS / 1000;

        fwTimeAccumRef.current += elapsedMs;
        // Cap the catch-up after the window was hidden or the timer stalled
        const steps = Math.min(20, Math.floor(fwTimeAccumRef.current / SAMPLING_TIME_MS));
        fwTimeAccumRef.current = steps === 20 ? 0 : fwTimeAccumRef.current - steps * SAMPLING_TIME_MS;

        const startPos = simPosRef.current;
        const handTarget = Math.max(minPos, Math.min(maxPos, handTargetRef.current));

        for (let i = 1; i <= steps; i++) {
          if (draggingRef.current) {
            // Spread the hand's movement over this frame's samples
            const nextPos = startPos + (handTarget - startPos) * (i / steps);
            simVelRef.current = (nextPos - simPosRef.current) / stepDt;
            simPosRef.current = nextPos;
          }

          lastFwStepRef.current = lawRunning
            ? stepFirmware(law!, fwStateRef.current, simPosRef.current, params)
            : { motorCommand: 0, uncapped: 0 };

          if (!draggingRef.current) {
            const next = stepPlant(simPosRef.current, simVelRef.current, lastFwStepRef.current.motorCommand, stepDt, minPos, maxPos);
            simPosRef.current = next.pos;
            simVelRef.current = next.vel;
          }
        }

        motorCommand = lastFwStepRef.current.motorCommand;
        uncappedCommand = lastFwStepRef.current.uncapped;
        unwrappedPosRef.current = simPosRef.current;
        setUnwrappedPos(simPosRef.current);
        setFwSystemState(fwStateRef.current.systemState);
        setFwSmoothVelocity(fwStateRef.current.smoothVelocity);
      } else {
        // Hardware: the Arduino runs the law itself and reports the motor
        // command it is applying (MotorPWM). Show that.
        motorCommand = uncappedCommand = hwMotorPWMRef.current ?? 0;
      }

      const currentPos = unwrappedPosRef.current;
      const rawDiff = (currentPos - prevUnwrappedPosRef.current) / dt;
      // Device: speed from the telemetry lines (see addHwSample). Simulator: positions
      // change every 10 ms step, so the 20 ms difference is smooth enough.
      const filteredVelocity = serialState.connected
        ? hwVelRef.current
        : prevVelocityRef.current * 0.7 + rawDiff * 0.3;
      
      const accel = (filteredVelocity - prevVelocityRef.current) / dt;

      prevUnwrappedPosRef.current = currentPos;
      prevVelocityRef.current = filteredVelocity;

      setRawEncoder(Math.round(currentPos % 4096 < 0 ? (currentPos % 4096) + 4096 : currentPos % 4096));
      setVelocity(filteredVelocity);
      setAcceleration(accel);

      // Law 3 shows the wall's push (reaction) and its mirror (action)
      const reactionForce = law === 3 ? motorCommand : 0;
      const actionForce = law === 3 ? Math.abs(motorCommand) : 0;

      // "Peak protection": the firmware's constrain() limit is cutting the command.
      // On hardware only the capped value is reported, so check for the cap itself.
      const activeClamping = serialState.connected
        ? (law === 2 && Math.abs(motorCommand) >= L2_MAX_FORCE) ||
          (law === 3 && Math.abs(motorCommand) >= L3_MAX_FORCE)
        : uncappedCommand !== motorCommand;

      setIsClamped(activeClamping);
      setAppliedForce(Math.abs(motorCommand));
      setMotorCommandDir(motorCommand >= 0 ? 1 : 0);
      setSignedMotorCommand(motorCommand);

      liveRef.current = {
        pos: currentPos,
        vel: serialState.connected ? filteredVelocity : simVelRef.current,
        cmd: motorCommand,
        dragging: draggingRef.current,
      };

      // Nothing is written to the serial port here: the firmware only accepts
      // W1/W2/W3 configuration lines, which are sent on Upload & Sync.

      // Populate history buffer
      setTelemetryHistory((prev) => {
        const nextPt: HapticTelemetry = {
          timestamp: now,
          rawEncoder: Math.round(currentPos % 4096),
          unwrappedPos: currentPos,
          velocity: filteredVelocity,
          acceleration: accel,
          calculatedForce: uncappedCommand,
          appliedForce: motorCommand,
          actionForce,
          reactionForce,
          theoreticalForce: uncappedCommand, // the law's output before its limit
        };
        return [...prev.slice(-300), nextPt]; // ~6 s at 50 Hz, for the graph sheet
      });

    }, 20);

    return () => clearInterval(loopInterval);
  }, [serialState.connected]);

  const synced =
    activeTab === ActiveTab.NEWTON_1 ? isNewton1Synced :
    activeTab === ActiveTab.NEWTON_2 ? isNewton2Synced : isNewton3Synced;
  const common: CommonProps = {
    live: liveRef,
    connected: serialState.connected,
    interactive: !serialState.connected && isSimulating,
    running: isSimActive && synced,
    fwState: fwSystemState,
    fwSmoothVelocity,
    speed: velocity,
    motorCommand: signedMotorCommand,
    history: telemetryHistory,
    onSelectLaw: setActiveTab,
    onTeacher: () => setTeacherOpen((o) => !o),
    onStart: handleStart,
    onStop: handleStop,
    onStartOver: handleStartOver,
    onDrag: handleHandleDrag,
    onRelease: handleHandleRelease,
  };

  return (
    <>
      {activeTab === ActiveTab.NEWTON_2 ? <Law2Screen {...common} params={newton2} onChangeParams={setNewton2} />
        : activeTab === ActiveTab.NEWTON_3 ? <Law3Screen {...common} params={newton3} />
        : <Law1Screen {...common} params={newton1} />}

      {deviceLost && !serialState.connected && (
        <DeviceLostCard onReconnect={handleConnectSerial} onDismiss={() => setDeviceLost(false)} />
      )}
      {encoderMissing && serialState.connected && !teacherOpen && (
        <SensorMissingCard onOpenTeacher={() => setTeacherOpen(true)} />
      )}

      <TeacherPanel
        open={teacherOpen}
        onClose={closeTeacher}
        law={activeTab}
        connected={serialState.connected}
        sensorMissing={encoderMissing}
        simulatorOn={isSimulating}
        onToggleSimulator={setIsSimulating}
        onConnect={handleConnectSerial}
        onDisconnect={handleDisconnectSerial}
        newton1={newton1} setNewton1={setNewton1}
        newton2={newton2} setNewton2={setNewton2}
        newton3={newton3} setNewton3={setNewton3}
        position={unwrappedPos}
        rawEncoder={rawEncoder}
        motorCommand={signedMotorCommand}
        hwActiveLaw={hwActiveLaw}
        logs={serialLogs}
        onClearLogs={() => setSerialLogs([])}
      />
    </>
  );
}
