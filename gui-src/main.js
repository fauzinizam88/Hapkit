import { app, BrowserWindow, Menu } from "electron";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow;

const DEV_SERVER_PORT = 3000; // same as the "dev" script in package.json
const RELEASE_TIMEOUT_MS = 1000;

// Dev mode loads the Vite dev server started by `npm run dev` (port 3000):
// run `npm run dev`, then `npm run electron-dev` in a second terminal.
const isDev = process.env.NODE_ENV === "development" || (!app.isPackaged && process.argv.includes("--dev"));

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    title: "Haptic Force Engine",
    // The page uses only web APIs (Web Serial included): no Node.js in the renderer.
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
    backgroundColor: "#dfe9ef", // --color-wall in src/index.css: no dark flash while loading
  });

  const contents = mainWindow.webContents;
  const ses = contents.session;

  // The app is one page: never navigate away from it or open other windows.
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event) => event.preventDefault());

  // USB vendor IDs of Arduino boards (Arduino LLC / Arduino SRL). Laptops often
  // list Bluetooth or modem COM ports first, so prefer an Arduino port.
  const ARDUINO_VENDOR_IDS = ["2341", "2a03"];
  const isArduino = (p) => ARDUINO_VENDOR_IDS.includes(String(p.vendorId || "").toLowerCase().replace(/^0x/, ""));

  // Web Serial's port picker: choose the port without asking.
  ses.on("select-serial-port", (event, portList, webContents, callback) => {
    event.preventDefault();
    if (portList && portList.length > 0) {
      // Prefer an Arduino board; otherwise a USB device (has a vendor ID); otherwise the first port.
      const selectedPort = portList.find(isArduino) || portList.find((p) => p.vendorId) || portList[0];
      console.log(`[main] Ports offered: ${portList.map((p) => `${p.displayName || p.portName} (vid ${p.vendorId || "-"})`).join(", ")}`);
      console.log(`[main] Auto-selecting serial device: ${selectedPort.displayName || selectedPort.portName} (ID: ${selectedPort.portId})`);
      callback(selectedPort.portId);
    } else {
      console.log("[main] No COM ports found.");
      callback("");
    }
  });

  // Permissions: serial ports only. Electron grants every other permission
  // (camera, microphone, notifications...) unless told otherwise.
  ses.setPermissionCheckHandler((webContents, permission) => permission === "serial");
  ses.setPermissionRequestHandler((webContents, permission, callback) => callback(permission === "serial"));
  ses.setDevicePermissionHandler((details) => details.deviceType === "serial");

  if (isDev) {
    mainWindow.loadURL(`http://localhost:${DEV_SERVER_PORT}`);
    contents.openDevTools();
  } else {
    mainWindow.loadFile(path.resolve(__dirname, "dist", "index.html"));
  }

  // Before the window closes, ask the page to release the motor (W3 with no
  // stiffness), so the Hapkit does not keep pushing with no app open. Wait at
  // most RELEASE_TIMEOUT_MS: closing must never hang. The firmware also lets
  // go by itself when the port closes; this covers boards with older firmware.
  let released = false;
  mainWindow.on("close", (event) => {
    if (released) return;
    event.preventDefault();
    released = true;
    const win = mainWindow;
    const release = win.webContents
      .executeJavaScript("window.__hapkitReleaseMotor ? window.__hapkitReleaseMotor() : null", true)
      .catch(() => {});
    const timeout = new Promise((resolve) => setTimeout(resolve, RELEASE_TIMEOUT_MS));
    Promise.race([release, timeout]).finally(() => { if (!win.isDestroyed()) win.close(); });
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  // No menu bar in the installed app: its View menu would let students reload
  // the page or open DevTools. Dev mode keeps it.
  if (!isDev) Menu.setApplicationMenu(null);

  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
