========================================================================
             HAPTIC FORCE ENGINE - INSTALLATION & USER GUIDE
                             Version 2.0.0
========================================================================
Project Application: Kinesthetic Haptic Device for Educational Applications
School of Mechanical Engineering, Universiti Sains Malaysia (USM)
Year: 2026
------------------------------------------------------------------------

This directory contains the deployment bundle for the Haptic Force Engine.

What is new in 2.0.0: a 3D tabletop experiment for each of Newton's three
laws (made for students aged 10-14), a Teacher panel for the device and
its settings, and firmware updates. Version 2.0.0 needs the updated
firmware: re-flash the board (section 3) when upgrading from 1.0.0.

------------------------------------------------------------------------
1. DIRECTORY STRUCTURE OVERVIEW
------------------------------------------------------------------------
* HapticFirmware/                    -> The Arduino sketch (.ino file) for
                                        the Hapkit controller board.
* HapticForceEngine_Setup_2.0.0.exe  -> The Windows installer for this
                                        version.
* HapticForceEngine_Setup.exe        -> The previous installer (1.0.0),
                                        kept for reference.
* Haptic Force Engine.iss            -> The Inno Setup script that builds
                                        the installer (for developers).
* gui-src/                           -> Source code of the desktop app
                                        (for developers).
* run-local.bat                      -> Builds and runs the app from source
                                        (for developers; needs Node.js).
                                        Students should use the installer.

------------------------------------------------------------------------
2. INSTALLATION STEPS
------------------------------------------------------------------------
To install the desktop app on a Windows 10/11 (64-bit) computer:

Step 1: Double-click "HapticForceEngine_Setup_2.0.0.exe".
Step 2: Choose the installation folder (default: Program Files).
Step 3: Tick "Create a desktop shortcut" if you want one.
Step 4: Click "Install", then "Finish" to start the app.

Upgrading from 1.0.0: run the new installer; it replaces the old version.
Close the app first.

------------------------------------------------------------------------
3. FLASHING AND CONNECTING THE HARDWARE
------------------------------------------------------------------------
Flash the controller board once (and again after every firmware update):

1. In the Arduino IDE, install these libraries (Tools > Manage Libraries):
     - "AS5600" by Rob Tillaart
     - "CytronMotorDriver" by Cytron Technologies
2. Open HapticFirmware/HapticFirmware.ino, select your board
   (Arduino Uno R4 Minima) and the port, and click Upload.
3. Close the Arduino Serial Monitor (only one program can use the port).

Using the app with the Hapkit:

1. Plug the Hapkit into a USB port and start Haptic Force Engine.
2. Click "Teacher" (top left), then "Connect Hapkit". The app picks the
   Arduino's USB port. The dot next to "Teacher" turns green when connected.
3. Close the Teacher panel, choose a law (1, 2 or 3) and press "Start".
   Turning the Hapkit knob now moves the object on screen.
4. "Stop" releases the motor. Switching laws also releases it until you
   press "Start" again.

Without a Hapkit, the app runs a simulator: students drag the object on
screen (or use the left and right arrow keys) instead of turning the knob.

------------------------------------------------------------------------
4. SUPPORT & TROUBLESHOOTING
------------------------------------------------------------------------
* "Hapkit was unplugged": the USB connection dropped. Plug it back in and
  press "Reconnect". Until then the simulator runs on screen.

* "Hapkit can't find its angle sensor": the board is running but the
  AS5600 sensor does not answer. Unplug the Hapkit, check the sensor's
  four wires (VCC, GND, SDA, SCL) and that the magnet is in place, then
  plug it back in and reconnect.

* Connected, but nothing moves on screen: open Teacher and look at the
  "Serial log". If no "Position:" lines appear, unplug the USB cable,
  wait 3 seconds, plug it back in and click "Connect Hapkit" again.
  Make sure the board has the 2.0.0 firmware (section 3).

* The motor pushes when it should not: press "Stop". The reset button
  on the Hapkit also re-zeroes the knob and restarts the current law.

* Contact (also shown in the app: Teacher > Contact):
    Ir. Dr. Muhammad Iftishah Bin Ramdan
    shahramdan@usm.my
    School of Mechanical Engineering
    Tuanku Syed Sirajuddin Engineering Campus, 14300, Nibong Tebal,
    Pulau Pinang

========================================================================
