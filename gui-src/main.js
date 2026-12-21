import { app, BrowserWindow } from "electron";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow;

const DEV_SERVER_PORT = 3000; // same as the "dev" script in package.json
const RELEASE_TIMEOUT_MS = 1000;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
    },
    backgroundColor: "#0F1012",
  });

  // Intercept the Web Serial API selection event to auto-select and connect directly to COM ports
  const ses = mainWindow.webContents.session;

  // USB vendor IDs of Arduino boards (Arduino LLC / Arduino SRL). Laptops often
  // list Bluetooth or modem COM ports first, so prefer an Arduino port.
  const ARDUINO_VENDOR_IDS = ["2341", "2a03"];
  const isArduino = (p) => ARDUINO_VENDOR_IDS.includes(String(p.vendorId || "").toLowerCase().replace(/^0x/, ""));

  ses.on("select-serial-port", (event, portList, webContents, callback) => {
    event.preventDefault();
    if (portList && portList.length > 0) {
      // Prefer an Arduino board; otherwise a USB device (has a vendor ID); otherwise the first port.
      const selectedPort = portList.find(isArduino) || portList.find((p) => p.vendorId) || portList[0];
      console.log(`[ELECTRON MASTER] Ports offered: ${portList.map((p) => `${p.displayName || p.portName} (vid ${p.vendorId || "-"})`).join(", ")}`);
      console.log(`[ELECTRON MASTER] Auto-selecting Serial Device: ${selectedPort.displayName || selectedPort.portName} (ID: ${selectedPort.portId})`);
      callback(selectedPort.portId);
    } else {
      console.log("[ELECTRON MASTER] No active physical COM ports discovered.");
      callback("");
    }
  });

  // Grant the application automatic permission to communicate with any/all Serial ports
  ses.setPermissionCheckHandler((webContents, permission) => {
    if (permission === "serial") {
      return true;
    }
    return false;
  });

  ses.setDevicePermissionHandler((details) => {
    if (details.deviceType === "serial") {
      return true;
    }
    return false;
  });

  // Dev mode loads the Vite dev server started by `npm run dev` (port 3000):
  // run `npm run dev`, then `npm run electron-dev` in a second terminal.
  const isDev = process.env.NODE_ENV === "development" || (!app.isPackaged && process.argv.includes("--dev"));

  if (isDev) {
    mainWindow.loadURL(`http://localhost:${DEV_SERVER_PORT}`);
    mainWindow.webContents.openDevTools();
  } else {
    // Standard relative extraction fallback for compiled standalone runtimes
    const productionPath = path.resolve(__dirname, "dist", "index.html");
    mainWindow.loadFile(productionPath);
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