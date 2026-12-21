; Inno Setup script for the Haptic Force Engine installer.
; Build it after packaging the app (from gui-src: npm run dist-win), then:
;   "%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe" "Haptic Force Engine.iss"
; All paths are relative to this file, so it builds on any PC.

#define MyAppName "Haptic Force Engine"
#define MyAppPublisher "USM School of Mechanical Engineering"
#define MyAppExeName "HapticForceEngine.exe"
#define AppBuild "gui-src\dist-exe\HapticForceEngine-win32-x64"
; The version comes from the packaged app, which takes it from gui-src/package.json:
; change it there only.
#define MyAppVersion GetStringFileInfo(AddBackslash(SourcePath) + AppBuild + "\" + MyAppExeName, "ProductVersion")
#if MyAppVersion == ""
  #error Build the app first (from gui-src: npm run dist-win): no version found in its .exe
#endif

[Setup]
; Keep this AppId: it is what lets 2.x install over (upgrade) an existing 1.0.0.
AppId={{270974E8-0B2F-43F2-8686-3BA82F93FCE6}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
VersionInfoVersion={#MyAppVersion}
VersionInfoProductName={#MyAppName}
DefaultDirName={autopf}\{#MyAppName}
UninstallDisplayIcon={app}\{#MyAppExeName}
; 64-bit only (the packaged Electron app is x64)
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
DisableProgramGroupPage=yes
; No license page for now; add LicenseFile=license.txt here once the text exists.
OutputDir=.
OutputBaseFilename=HapticForceEngine_Setup_{#MyAppVersion}
SolidCompression=yes
WizardStyle=modern
; Close a running copy before replacing its files
CloseApplications=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
Source: "{#AppBuild}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[InstallDelete]
; files from 1.0.0 that 2.0.0 no longer ships are removed by replacing the app folder contents
Type: filesandordirs; Name: "{app}\resources"

[Icons]
Name: "{autoprograms}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent
