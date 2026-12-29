; Inno Setup script for FOSSEverything.
; Requires Inno Setup 6 (https://jrsoftware.org/isinfo.php) and a prior onedir PyInstaller build at dist\FOSSEverything.
; Build both in one step with: python scripts\build_installer.py
; Version override: ISCC.exe /DMyAppVersion=1.2.3 installer\FOSSEverything.iss
;
; Silent install / update options:
;   FOSSEverything-Windows-Installer.exe /VERYSILENT /DIR="<install folder>"
;     /TYPE=compact|standard|full  /COMPONENTS="ctx,assoc\pdf,assoc\images"
;     /TASKS="desktopicon,sendtomenu,addtopath,autostart"
;     /Theme=dark|light|solarized|monokai|cyberpunk|burnt_orange|burnt_orange_dark
;     /Scale=1.25  /Sidebar=expanded|collapsed
;     /StartupView=home|pdf|images|media|converter|data|model3d|network_monitor
;     /CURRENTUSER|/ALLUSERS  /UPDATE /RELAUNCH

#ifndef MyAppVersion
  #define MyAppVersion "0.1.0"
#endif
#define MyAppName "FOSSEverything"
#define MyAppExeName "FOSSEverything.exe"
#define MyAppPublisher "DontKwo"
#define MyAppURL "https://github.com/DontKwo/FOSSEverything"

[Setup]
AppId={{E4A1B8F2-6C3D-4F9A-8E7B-2D5C9A1F3B60}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}/issues
AppUpdatesURL={#MyAppURL}/releases
VersionInfoVersion={#MyAppVersion}
VersionInfoProductVersion={#MyAppVersion}
VersionInfoDescription=FOSSEverything Installer
VersionInfoProductName=FOSSEverything Installer
VersionInfoOriginalFileName=FOSSEverything-Windows-Installer.exe
VersionInfoCompany={#MyAppPublisher}
VersionInfoCopyright=Copyright (c) 2026 DontKwo
DefaultDirName={autopf}\{#MyAppName}
DisableDirPage=no
DisableProgramGroupPage=yes
DisableReadyPage=no
UsePreviousAppDir=yes
UsePreviousPrivileges=yes
UsePreviousSetupType=yes
UsePreviousTasks=yes
LicenseFile=..\LICENSE
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=commandline dialog
OutputDir=Output
OutputBaseFilename=FOSSEverything-Windows-Installer
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
WizardImageFile=assets\wizard-large.bmp,assets\wizard-large@2x.bmp
WizardSmallImageFile=assets\wizard-small.bmp,assets\wizard-small@2x.bmp
SetupIconFile=..\assets\icon.ico
Uninstallable=yes
CreateUninstallRegKey=yes
UninstallLogging=yes
UninstallDisplayIcon={app}\{#MyAppExeName},0
UninstallDisplayName={#MyAppName}
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
ChangesAssociations=yes
ChangesEnvironment=yes
CloseApplications=force
CloseApplicationsFilter=*.exe,*.dll
RestartApplications=no
SetupMutex=FOSSEverythingInstallerMutex
SetupLogging=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Types]
Name: "full"; Description: "Full installation (app, right-click menu, Open with entries, Send To shortcut, PATH)"
Name: "standard"; Description: "Standard installation (app, right-click menu, Open with entries)"
Name: "compact"; Description: "Compact installation (app only)"
Name: "custom"; Description: "Custom installation"; Flags: iscustom

[Components]
Name: "main"; Description: "FOSSEverything application"; Types: full standard compact custom; Flags: fixed
Name: "ctx"; Description: "Explorer right-click menu: Open in FOSSEverything"; Types: full standard
Name: "assoc"; Description: "Show FOSSEverything in the Open with list for:"; Types: full standard
Name: "assoc\pdf"; Description: "PDF documents"; Types: full standard
Name: "assoc\images"; Description: "Images"; Types: full standard
Name: "assoc\media"; Description: "Audio and video"; Types: full standard
Name: "assoc\office"; Description: "Office documents"; Types: full standard
Name: "assoc\data"; Description: "Data files (JSON, YAML, CSV, XML, TSV)"; Types: full standard
Name: "assoc\playlists"; Description: "Playlists (M3U, M3U8)"; Types: full standard
Name: "assoc\model3d"; Description: "3D models (STL, OBJ, PLY, STEP, IGES)"; Types: full standard
Name: "assoc\markdown"; Description: "Markdown documents"; Types: full standard

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked
Name: "sendtomenu"; Description: "Add to Explorer 'Send to' menu"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked
Name: "addtopath"; Description: "Add installation folder to user PATH (launch from terminal)"; GroupDescription: "System Integration:"; Flags: unchecked
Name: "autostart"; Description: "Launch FOSSEverything automatically at Windows sign-in"; GroupDescription: "System Integration:"; Flags: unchecked

[Files]
Source: "..\dist\FOSSEverything\*"; DestDir: "{app}"; Components: main; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; Comment: "All-in-one offline desktop utility suite"; AppUserModelID: "FOSSEverything.DesktopApp"; Components: main
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; AppUserModelID: "FOSSEverything.DesktopApp"; Tasks: desktopicon
Name: "{userappdata}\Microsoft\Windows\SendTo\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; Tasks: sendtomenu

[Run]
Filename: "{app}\{#MyAppExeName}"; Parameters: "--configure --theme={code:GetThemeId} --ui-scale={code:GetScaleValue} --sidebar={code:GetSidebarMode} --startup-view={code:GetStartupView}"; StatusMsg: "Applying your preferences..."; Check: ShouldApplyPreferences; Flags: runhidden runasoriginaluser
Filename: "{#MyAppURL}#readme"; Description: "Open the FOSSEverything user guide"; Flags: postinstall shellexec skipifsilent unchecked
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#MyAppName}}"; Flags: nowait postinstall skipifsilent runasoriginaluser
Filename: "{app}\{#MyAppExeName}"; Check: ShouldRelaunchAfterSilentUpdate; Flags: nowait skipifnotsilent runasoriginaluser

[UninstallDelete]
Type: filesandordirs; Name: "{app}\_internal"
Type: filesandordirs; Name: "{app}\__pycache__"
Type: files; Name: "{app}\*.log"
Type: files; Name: "{app}\*.tmp"
Type: dirifempty; Name: "{app}"
Type: files; Name: "{autoprograms}\{#MyAppName}.lnk"
Type: files; Name: "{userprograms}\{#MyAppName}.lnk"
Type: files; Name: "{autodesktop}\{#MyAppName}.lnk"
Type: files; Name: "{userdesktop}\{#MyAppName}.lnk"
Type: files; Name: "{userappdata}\Microsoft\Windows\SendTo\{#MyAppName}.lnk"
Type: filesandordirs; Name: "{localappdata}\{#MyAppName}"

[Registry]
; Windows App Paths and FriendlyAppName registration for Start Menu and Run.
Root: HKA; Subkey: "Software\Microsoft\Windows\CurrentVersion\App Paths\{#MyAppExeName}"; ValueType: string; ValueName: ""; ValueData: "{app}\{#MyAppExeName}"; Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Microsoft\Windows\CurrentVersion\App Paths\{#MyAppExeName}"; ValueType: string; ValueName: "Path"; ValueData: "{app}"
Root: HKA; Subkey: "Software\Classes\Applications\{#MyAppExeName}"; ValueType: string; ValueName: "FriendlyAppName"; ValueData: "{#MyAppName}"; Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\Applications\{#MyAppExeName}\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\{#MyAppExeName},0"
Root: HKA; Subkey: "Software\Classes\Applications\{#MyAppExeName}\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#MyAppExeName}"" ""%1"""
; Explorer right-click menu entries.
Root: HKA; Subkey: "Software\Classes\*\shell\FOSSEverything"; ValueType: string; ValueName: ""; ValueData: "Open in {#MyAppName}"; Flags: uninsdeletekey; Components: ctx
Root: HKA; Subkey: "Software\Classes\*\shell\FOSSEverything"; ValueType: string; ValueName: "Icon"; ValueData: "{app}\{#MyAppExeName},0"; Components: ctx
Root: HKA; Subkey: "Software\Classes\*\shell\FOSSEverything\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#MyAppExeName}"" ""%1"""; Components: ctx
Root: HKA; Subkey: "Software\Classes\Directory\shell\FOSSEverything"; ValueType: string; ValueName: ""; ValueData: "Open in {#MyAppName}"; Flags: uninsdeletekey; Components: ctx
Root: HKA; Subkey: "Software\Classes\Directory\shell\FOSSEverything"; ValueType: string; ValueName: "Icon"; ValueData: "{app}\{#MyAppExeName},0"; Components: ctx
Root: HKA; Subkey: "Software\Classes\Directory\shell\FOSSEverything\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#MyAppExeName}"" ""%1"""; Components: ctx
; Optional automatic startup at sign-in.
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "{#MyAppName}"; ValueData: """{app}\{#MyAppExeName}"""; Flags: uninsdeletevalue; Tasks: autostart
; Shared ProgID used by every selected Open with entry.
Root: HKA; Subkey: "Software\Classes\FOSSEverything.File"; ValueType: string; ValueData: "FOSSEverything File"; Flags: uninsdeletekey; Check: AnyAssociationSelected
Root: HKA; Subkey: "Software\Classes\FOSSEverything.File\DefaultIcon"; ValueType: string; ValueData: "{app}\{#MyAppExeName},0"; Check: AnyAssociationSelected
Root: HKA; Subkey: "Software\Classes\FOSSEverything.File\shell\open\command"; ValueType: string; ValueData: """{app}\{#MyAppExeName}"" ""%1"""; Check: AnyAssociationSelected
; PDF documents
Root: HKA; Subkey: "Software\Classes\.pdf\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\pdf
; Images
Root: HKA; Subkey: "Software\Classes\.bmp\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\images
Root: HKA; Subkey: "Software\Classes\.gif\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\images
Root: HKA; Subkey: "Software\Classes\.ico\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\images
Root: HKA; Subkey: "Software\Classes\.jpeg\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\images
Root: HKA; Subkey: "Software\Classes\.jpg\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\images
Root: HKA; Subkey: "Software\Classes\.png\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\images
Root: HKA; Subkey: "Software\Classes\.svg\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\images
Root: HKA; Subkey: "Software\Classes\.tif\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\images
Root: HKA; Subkey: "Software\Classes\.tiff\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\images
Root: HKA; Subkey: "Software\Classes\.webp\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\images
; Audio and video
Root: HKA; Subkey: "Software\Classes\.aac\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\media
Root: HKA; Subkey: "Software\Classes\.avi\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\media
Root: HKA; Subkey: "Software\Classes\.flac\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\media
Root: HKA; Subkey: "Software\Classes\.flv\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\media
Root: HKA; Subkey: "Software\Classes\.m4a\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\media
Root: HKA; Subkey: "Software\Classes\.m4v\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\media
Root: HKA; Subkey: "Software\Classes\.mkv\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\media
Root: HKA; Subkey: "Software\Classes\.mov\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\media
Root: HKA; Subkey: "Software\Classes\.mp3\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\media
Root: HKA; Subkey: "Software\Classes\.mp4\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\media
Root: HKA; Subkey: "Software\Classes\.ogg\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\media
Root: HKA; Subkey: "Software\Classes\.opus\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\media
Root: HKA; Subkey: "Software\Classes\.wav\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\media
Root: HKA; Subkey: "Software\Classes\.webm\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\media
Root: HKA; Subkey: "Software\Classes\.wma\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\media
Root: HKA; Subkey: "Software\Classes\.wmv\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\media
; Office documents
Root: HKA; Subkey: "Software\Classes\.docm\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\office
Root: HKA; Subkey: "Software\Classes\.docx\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\office
Root: HKA; Subkey: "Software\Classes\.odp\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\office
Root: HKA; Subkey: "Software\Classes\.ods\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\office
Root: HKA; Subkey: "Software\Classes\.odt\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\office
Root: HKA; Subkey: "Software\Classes\.pptm\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\office
Root: HKA; Subkey: "Software\Classes\.pptx\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\office
Root: HKA; Subkey: "Software\Classes\.xlsm\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\office
Root: HKA; Subkey: "Software\Classes\.xlsx\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\office
; Data files
Root: HKA; Subkey: "Software\Classes\.csv\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\data
Root: HKA; Subkey: "Software\Classes\.json\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\data
Root: HKA; Subkey: "Software\Classes\.tsv\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\data
Root: HKA; Subkey: "Software\Classes\.xml\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\data
Root: HKA; Subkey: "Software\Classes\.yaml\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\data
Root: HKA; Subkey: "Software\Classes\.yml\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\data
; Playlists
Root: HKA; Subkey: "Software\Classes\.m3u\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\playlists
Root: HKA; Subkey: "Software\Classes\.m3u8\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\playlists
; 3D models
Root: HKA; Subkey: "Software\Classes\.iges\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\model3d
Root: HKA; Subkey: "Software\Classes\.igs\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\model3d
Root: HKA; Subkey: "Software\Classes\.obj\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\model3d
Root: HKA; Subkey: "Software\Classes\.ply\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\model3d
Root: HKA; Subkey: "Software\Classes\.step\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\model3d
Root: HKA; Subkey: "Software\Classes\.stl\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\model3d
Root: HKA; Subkey: "Software\Classes\.stp\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\model3d
; Markdown documents
Root: HKA; Subkey: "Software\Classes\.markdown\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\markdown
Root: HKA; Subkey: "Software\Classes\.md\OpenWithProgids"; ValueType: string; ValueName: "FOSSEverything.File"; ValueData: ""; Flags: uninsdeletevalue; Components: assoc\markdown

[Code]
var
  SearchPage: TWizardPage;
  SearchEdit: TNewEdit;
  OptionsPage: TWizardPage;
  ThemeCombo: TNewComboBox;
  ScaleCombo: TNewComboBox;
  SidebarCombo: TNewComboBox;
  StartupViewCombo: TNewComboBox;
  KeepExistingCheck: TNewCheckBox;
  PrevInstallFound: Boolean;
  PrevInstallDir: String;
  PrevInstallVersion: String;
  IsUpdateMode: Boolean;

function HasCmdFlag(FlagName: String): Boolean;
begin
  Result := Pos(Uppercase(FlagName), Uppercase(GetCmdTail())) > 0;
end;

function GetCmdParam(ParamName: String): String;
begin
  Result := RemoveBackslashUnlessRoot(Trim(ExpandConstant('{param:' + ParamName + '|}')));
end;

function FindExeInDir(RootDir: String; Depth: Integer): String;
var
  FindRec: TFindRec;
  CleanRoot: String;
  SubResult: String;
begin
  Result := '';
  CleanRoot := RemoveBackslashUnlessRoot(Trim(RootDir));
  if CleanRoot = '' then
    Exit;
  if FileExists(CleanRoot) and (CompareText(ExtractFileName(CleanRoot), '{#MyAppExeName}') = 0) then
  begin
    Result := ExtractFileDir(CleanRoot);
    Exit;
  end;
  if FileExists(CleanRoot + '\{#MyAppExeName}') then
  begin
    Result := CleanRoot;
    Exit;
  end;
  if (Depth <= 0) or (not DirExists(CleanRoot)) then
    Exit;
  if FindFirst(CleanRoot + '\*', FindRec) then
  begin
    try
      repeat
        if (FindRec.Attributes and FILE_ATTRIBUTE_DIRECTORY) <> 0 then
        begin
          if (FindRec.Name <> '.') and (FindRec.Name <> '..') then
          begin
            SubResult := FindExeInDir(CleanRoot + '\' + FindRec.Name, Depth - 1);
            if SubResult <> '' then
            begin
              Result := SubResult;
              Exit;
            end;
          end;
        end;
      until not FindNext(FindRec);
    finally
      FindClose(FindRec);
    end;
  end;
end;

function ShouldRelaunchAfterSilentUpdate(): Boolean;
begin
  Result := HasCmdFlag('/RELAUNCH');
end;

procedure DetectExistingInstall();
var
  UninstallKey: String;
  RootKeys: array[0..1] of Integer;
  Candidates: array[0..2] of String;
  I: Integer;
  CandidateDir: String;
  AppVer: String;
begin
  PrevInstallFound := False;
  PrevInstallDir := '';
  PrevInstallVersion := '';
  UninstallKey := 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{E4A1B8F2-6C3D-4F9A-8E7B-2D5C9A1F3B60}_is1';
  RootKeys[0] := HKLM;
  RootKeys[1] := HKCU;

  for I := 0 to 1 do
  begin
    CandidateDir := '';
    if not RegQueryStringValue(RootKeys[I], UninstallKey, 'InstallLocation', CandidateDir) then
      RegQueryStringValue(RootKeys[I], UninstallKey, 'Inno Setup: App Path', CandidateDir);
    CandidateDir := RemoveBackslashUnlessRoot(Trim(CandidateDir));
    if (CandidateDir <> '') and FileExists(CandidateDir + '\{#MyAppExeName}') then
    begin
      PrevInstallFound := True;
      PrevInstallDir := CandidateDir;
      if not RegQueryStringValue(RootKeys[I], UninstallKey, 'DisplayVersion', AppVer) then
        AppVer := '';
      PrevInstallVersion := Trim(AppVer);
      Exit;
    end;
  end;

  Candidates[0] := ExpandConstant('{commonpf}\{#MyAppName}');
  Candidates[1] := ExpandConstant('{localappdata}\Programs\{#MyAppName}');
  Candidates[2] := ExpandConstant('{localappdata}\{#MyAppName}');
  for I := 0 to 2 do
  begin
    CandidateDir := RemoveBackslashUnlessRoot(Candidates[I]);
    if FileExists(CandidateDir + '\{#MyAppExeName}') then
    begin
      PrevInstallFound := True;
      PrevInstallDir := CandidateDir;
      Exit;
    end;
  end;
end;

function InitializeSetup(): Boolean;
var
  VerLabel: String;
  PromptText: String;
  Choice: Integer;
  ParamDir: String;
  SearchedDir: String;
begin
  Result := True;
  IsUpdateMode := False;
  DetectExistingInstall();
  if not PrevInstallFound then
  begin
    ParamDir := GetCmdParam('EXISTING');
    if ParamDir <> '' then
    begin
      SearchedDir := FindExeInDir(ParamDir, 0);
      if SearchedDir <> '' then
      begin
        PrevInstallFound := True;
        PrevInstallDir := SearchedDir;
      end;
    end;
  end;
  if not PrevInstallFound then
  begin
    ParamDir := GetCmdParam('SEARCH');
    if ParamDir <> '' then
    begin
      SearchedDir := FindExeInDir(ParamDir, 4);
      if SearchedDir <> '' then
      begin
        PrevInstallFound := True;
        PrevInstallDir := SearchedDir;
      end;
    end;
  end;
  if not PrevInstallFound then
    Exit;

  if HasCmdFlag('/UPDATE') or WizardSilent() then
  begin
    IsUpdateMode := True;
    Exit;
  end;

  if PrevInstallVersion <> '' then
    VerLabel := 'v' + PrevInstallVersion
  else
    VerLabel := 'an earlier version';

  PromptText :=
    'An existing installation of {#MyAppName} (' + VerLabel + ') was found at:' + #13#10 +
    PrevInstallDir + #13#10 + #13#10 +
    'Update it in place to v{#MyAppVersion} now? Your settings, databases, and downloaded models will be preserved.' + #13#10 + #13#10 +
    'Yes = Update existing copy in place' + #13#10 +
    'No = Exit (use Next step if you want to search another folder)';

  Choice := MsgBox(PromptText, mbConfirmation, MB_YESNO);
  if Choice = IDYES then
    IsUpdateMode := True
  else
    Result := False;
end;

function UserHomeDir(): String;
begin
  Result := RemoveBackslashUnlessRoot(Trim(ExpandConstant('{%USERPROFILE|}')));
end;

function SettingsDir(): String;
var
  Home: String;
begin
  Home := UserHomeDir();
  if Home = '' then
    Result := ''
  else
    Result := Home + '\.fosseverything';
end;

function ModelsDir(): String;
var
  Home: String;
begin
  Home := UserHomeDir();
  if Home = '' then
    Result := ''
  else
    Result := Home + '\.u2net';
end;

function ThemeIdAt(Index: Integer): String;
begin
  case Index of
    0: Result := 'dark';
    1: Result := 'light';
    2: Result := 'solarized';
    3: Result := 'monokai';
    4: Result := 'cyberpunk';
    5: Result := 'burnt_orange';
    6: Result := 'burnt_orange_dark';
  else
    Result := 'dark';
  end;
end;

function ScaleValueAt(Index: Integer): String;
begin
  case Index of
    0: Result := '0.9';
    1: Result := '1.0';
    2: Result := '1.1';
    3: Result := '1.25';
    4: Result := '1.5';
    5: Result := '2.0';
  else
    Result := '1.0';
  end;
end;

function SidebarModeAt(Index: Integer): String;
begin
  case Index of
    0: Result := 'expanded';
    1: Result := 'collapsed';
  else
    Result := 'expanded';
  end;
end;

function StartupViewAt(Index: Integer): String;
begin
  case Index of
    0: Result := 'home';
    1: Result := 'pdf';
    2: Result := 'images';
    3: Result := 'media';
    4: Result := 'converter';
    5: Result := 'data';
    6: Result := 'model3d';
    7: Result := 'network_monitor';
  else
    Result := 'home';
  end;
end;

function ThemeIndexFor(ThemeId: String): Integer;
var
  I: Integer;
begin
  Result := 0;
  for I := 0 to 6 do
  begin
    if CompareText(ThemeIdAt(I), ThemeId) = 0 then
    begin
      Result := I;
      Exit;
    end;
  end;
end;

function ScaleIndexFor(ScaleValue: String): Integer;
var
  I: Integer;
begin
  Result := 1;
  for I := 0 to 5 do
  begin
    if ScaleValueAt(I) = ScaleValue then
    begin
      Result := I;
      Exit;
    end;
  end;
end;

function SidebarIndexFor(Mode: String): Integer;
var
  I: Integer;
begin
  Result := 0;
  for I := 0 to 1 do
  begin
    if CompareText(SidebarModeAt(I), Mode) = 0 then
    begin
      Result := I;
      Exit;
    end;
  end;
end;

function StartupViewIndexFor(ViewId: String): Integer;
var
  I: Integer;
begin
  Result := 0;
  for I := 0 to 7 do
  begin
    if CompareText(StartupViewAt(I), ViewId) = 0 then
    begin
      Result := I;
      Exit;
    end;
  end;
end;

function AnyAssociationSelected(): Boolean;
begin
  Result := WizardIsComponentSelected('assoc\pdf') or WizardIsComponentSelected('assoc\images')
    or WizardIsComponentSelected('assoc\media') or WizardIsComponentSelected('assoc\office')
    or WizardIsComponentSelected('assoc\data') or WizardIsComponentSelected('assoc\playlists')
    or WizardIsComponentSelected('assoc\model3d') or WizardIsComponentSelected('assoc\markdown');
end;

function HasExplicitPreferences(): Boolean;
begin
  Result := (ExpandConstant('{param:Theme|}') <> '')
    or (ExpandConstant('{param:Scale|}') <> '')
    or (ExpandConstant('{param:Sidebar|}') <> '')
    or (ExpandConstant('{param:StartupView|}') <> '');
end;

function ShouldApplyPreferences(): Boolean;
begin
  Result := not KeepExistingCheck.Checked;
end;

function GetThemeId(Param: String): String;
begin
  Result := ThemeIdAt(ThemeCombo.ItemIndex);
end;

function GetScaleValue(Param: String): String;
begin
  Result := ScaleValueAt(ScaleCombo.ItemIndex);
end;

function GetSidebarMode(Param: String): String;
begin
  Result := SidebarModeAt(SidebarCombo.ItemIndex);
end;

function GetStartupView(Param: String): String;
begin
  Result := StartupViewAt(StartupViewCombo.ItemIndex);
end;

procedure AddDirToUserPath(Dir: String);
var
  CleanDir: String;
  PathValue: String;
  Remainder: String;
  Segment: String;
  SepPos: Integer;
  NewPath: String;
begin
  CleanDir := RemoveBackslashUnlessRoot(Trim(Dir));
  if CleanDir = '' then
    Exit;
  if not RegQueryStringValue(HKEY_CURRENT_USER, 'Environment', 'Path', PathValue) then
    PathValue := '';
  Remainder := PathValue;
  NewPath := '';
  while Remainder <> '' do
  begin
    SepPos := Pos(';', Remainder);
    if SepPos > 0 then
    begin
      Segment := Trim(Copy(Remainder, 1, SepPos - 1));
      Delete(Remainder, 1, SepPos);
    end
    else
    begin
      Segment := Trim(Remainder);
      Remainder := '';
    end;
    if Segment <> '' then
    begin
      if CompareText(RemoveBackslashUnlessRoot(Segment), CleanDir) = 0 then
        Exit;
      if NewPath <> '' then
        NewPath := NewPath + ';';
      NewPath := NewPath + Segment;
    end;
  end;
  if NewPath <> '' then
    NewPath := NewPath + ';';
  NewPath := NewPath + CleanDir;
  RegWriteExpandStringValue(HKEY_CURRENT_USER, 'Environment', 'Path', NewPath);
end;

procedure RemoveDirFromUserPath(Dir: String);
var
  CleanDir: String;
  PathValue: String;
  Remainder: String;
  Segment: String;
  SepPos: Integer;
  NewPath: String;
  Changed: Boolean;
begin
  CleanDir := RemoveBackslashUnlessRoot(Trim(Dir));
  if CleanDir = '' then
    Exit;
  if not RegQueryStringValue(HKEY_CURRENT_USER, 'Environment', 'Path', PathValue) then
    Exit;
  Remainder := PathValue;
  NewPath := '';
  Changed := False;
  while Remainder <> '' do
  begin
    SepPos := Pos(';', Remainder);
    if SepPos > 0 then
    begin
      Segment := Trim(Copy(Remainder, 1, SepPos - 1));
      Delete(Remainder, 1, SepPos);
    end
    else
    begin
      Segment := Trim(Remainder);
      Remainder := '';
    end;
    if Segment <> '' then
    begin
      if CompareText(RemoveBackslashUnlessRoot(Segment), CleanDir) = 0 then
        Changed := True
      else
      begin
        if NewPath <> '' then
          NewPath := NewPath + ';';
        NewPath := NewPath + Segment;
      end;
    end;
  end;
  if Changed then
    RegWriteExpandStringValue(HKEY_CURRENT_USER, 'Environment', 'Path', NewPath);
end;

procedure OnSearchBrowseFile(Sender: TObject);
var
  PickedFile: String;
begin
  PickedFile := '';
  if GetOpenFileName('Select existing FOSSEverything.exe', PickedFile, '', 'Executable (*.exe)|*.exe', 'exe') then
    SearchEdit.Text := PickedFile;
end;

procedure OnSearchBrowseFolder(Sender: TObject);
var
  PickedDir: String;
begin
  PickedDir := ExpandConstant('{localappdata}');
  if BrowseForFolder('Select folder to search for existing FOSSEverything installation', PickedDir, False) then
    SearchEdit.Text := PickedDir;
end;

function SearchPageNextButtonClick(Page: TWizardPage): Boolean;
var
  InputPath: String;
  FoundDir: String;
begin
  Result := True;
  InputPath := Trim(SearchEdit.Text);
  if InputPath = '' then
    Exit;
  FoundDir := FindExeInDir(InputPath, 4);
  if FoundDir = '' then
  begin
    MsgBox('No existing {#MyAppExeName} installation was found at or under:' + #13#10 + InputPath, mbError, MB_OK);
    Result := False;
    Exit;
  end;
  PrevInstallFound := True;
  PrevInstallDir := FoundDir;
  IsUpdateMode := True;
  WizardForm.DirEdit.Text := FoundDir;
  if KeepExistingCheck <> nil then
    KeepExistingCheck.Checked := True;
  MsgBox('Found existing {#MyAppName} at:' + #13#10 + FoundDir + #13#10 + #13#10 + 'Setup will update this installation in place.', mbInformation, MB_OK);
end;

procedure InitializeWizard();
var
  SearchLabel: TNewStaticText;
  BrowseFileBtn: TNewButton;
  BrowseDirBtn: TNewButton;
  ThemeLabel: TNewStaticText;
  ScaleLabel: TNewStaticText;
  SidebarLabel: TNewStaticText;
  StartupLabel: TNewStaticText;
  SettingsExist: Boolean;
  ColWidth: Integer;
  Col2Left: Integer;
begin
  SearchPage := CreateCustomPage(wpWelcome, 'Locate Existing Installation',
    'No existing installation was detected automatically. If {#MyAppName} is installed in a custom folder, specify the executable or folder to search.');

  SearchLabel := TNewStaticText.Create(SearchPage);
  SearchLabel.Parent := SearchPage.Surface;
  SearchLabel.Caption := 'Existing {#MyAppExeName} file or folder to search (leave blank for a fresh install):';
  SearchLabel.Left := 0;
  SearchLabel.Top := 0;
  SearchLabel.Width := SearchPage.SurfaceWidth;

  SearchEdit := TNewEdit.Create(SearchPage);
  SearchEdit.Parent := SearchPage.Surface;
  SearchEdit.Left := 0;
  SearchEdit.Top := SearchLabel.Top + SearchLabel.Height + ScaleY(8);
  SearchEdit.Width := SearchPage.SurfaceWidth;
  SearchEdit.Text := '';

  BrowseFileBtn := TNewButton.Create(SearchPage);
  BrowseFileBtn.Parent := SearchPage.Surface;
  BrowseFileBtn.Caption := 'Select Executable...';
  BrowseFileBtn.Left := 0;
  BrowseFileBtn.Top := SearchEdit.Top + SearchEdit.Height + ScaleY(10);
  BrowseFileBtn.Width := ScaleX(140);
  BrowseFileBtn.OnClick := @OnSearchBrowseFile;

  BrowseDirBtn := TNewButton.Create(SearchPage);
  BrowseDirBtn.Parent := SearchPage.Surface;
  BrowseDirBtn.Caption := 'Select Folder...';
  BrowseDirBtn.Left := BrowseFileBtn.Left + BrowseFileBtn.Width + ScaleX(12);
  BrowseDirBtn.Top := BrowseFileBtn.Top;
  BrowseDirBtn.Width := ScaleX(140);
  BrowseDirBtn.OnClick := @OnSearchBrowseFolder;

  SearchPage.OnNextButtonClick := @SearchPageNextButtonClick;

  OptionsPage := CreateCustomPage(wpSelectTasks, 'First-run preferences',
    'Choose how FOSSEverything looks the first time it starts. Every option can be changed later in Settings.');

  ColWidth := (OptionsPage.SurfaceWidth - ScaleX(16)) div 2;
  Col2Left := ColWidth + ScaleX(16);

  ThemeLabel := TNewStaticText.Create(OptionsPage);
  ThemeLabel.Parent := OptionsPage.Surface;
  ThemeLabel.Caption := 'Theme:';
  ThemeLabel.Left := 0;
  ThemeLabel.Top := 0;

  ThemeCombo := TNewComboBox.Create(OptionsPage);
  ThemeCombo.Parent := OptionsPage.Surface;
  ThemeCombo.Style := csDropDownList;
  ThemeCombo.Left := 0;
  ThemeCombo.Top := ThemeLabel.Top + ThemeLabel.Height + ScaleY(4);
  ThemeCombo.Width := ColWidth;
  ThemeCombo.Items.Add('Dark (default)');
  ThemeCombo.Items.Add('Light');
  ThemeCombo.Items.Add('Solarized');
  ThemeCombo.Items.Add('Monokai');
  ThemeCombo.Items.Add('Cyberpunk');
  ThemeCombo.Items.Add('Burnt Orange');
  ThemeCombo.Items.Add('Burnt Orange Dark');
  ThemeCombo.ItemIndex := ThemeIndexFor(ExpandConstant('{param:Theme|dark}'));

  ScaleLabel := TNewStaticText.Create(OptionsPage);
  ScaleLabel.Parent := OptionsPage.Surface;
  ScaleLabel.Caption := 'Interface size:';
  ScaleLabel.Left := Col2Left;
  ScaleLabel.Top := 0;

  ScaleCombo := TNewComboBox.Create(OptionsPage);
  ScaleCombo.Parent := OptionsPage.Surface;
  ScaleCombo.Style := csDropDownList;
  ScaleCombo.Left := Col2Left;
  ScaleCombo.Top := ScaleLabel.Top + ScaleLabel.Height + ScaleY(4);
  ScaleCombo.Width := ColWidth;
  ScaleCombo.Items.Add('90%');
  ScaleCombo.Items.Add('100% (default)');
  ScaleCombo.Items.Add('110%');
  ScaleCombo.Items.Add('125%');
  ScaleCombo.Items.Add('150%');
  ScaleCombo.Items.Add('200%');
  ScaleCombo.ItemIndex := ScaleIndexFor(ExpandConstant('{param:Scale|1.0}'));

  SidebarLabel := TNewStaticText.Create(OptionsPage);
  SidebarLabel.Parent := OptionsPage.Surface;
  SidebarLabel.Caption := 'Sidebar layout:';
  SidebarLabel.Left := 0;
  SidebarLabel.Top := ThemeCombo.Top + ThemeCombo.Height + ScaleY(14);

  SidebarCombo := TNewComboBox.Create(OptionsPage);
  SidebarCombo.Parent := OptionsPage.Surface;
  SidebarCombo.Style := csDropDownList;
  SidebarCombo.Left := 0;
  SidebarCombo.Top := SidebarLabel.Top + SidebarLabel.Height + ScaleY(4);
  SidebarCombo.Width := ColWidth;
  SidebarCombo.Items.Add('Expanded sidebar (default)');
  SidebarCombo.Items.Add('Collapsed icon rail');
  SidebarCombo.ItemIndex := SidebarIndexFor(ExpandConstant('{param:Sidebar|expanded}'));

  StartupLabel := TNewStaticText.Create(OptionsPage);
  StartupLabel.Parent := OptionsPage.Surface;
  StartupLabel.Caption := 'Default startup workspace:';
  StartupLabel.Left := Col2Left;
  StartupLabel.Top := ScaleCombo.Top + ScaleCombo.Height + ScaleY(14);

  StartupViewCombo := TNewComboBox.Create(OptionsPage);
  StartupViewCombo.Parent := OptionsPage.Surface;
  StartupViewCombo.Style := csDropDownList;
  StartupViewCombo.Left := Col2Left;
  StartupViewCombo.Top := StartupLabel.Top + StartupLabel.Height + ScaleY(4);
  StartupViewCombo.Width := ColWidth;
  StartupViewCombo.Items.Add('Application Hub (default)');
  StartupViewCombo.Items.Add('PDF Studio');
  StartupViewCombo.Items.Add('Image Studio');
  StartupViewCombo.Items.Add('Media Studio');
  StartupViewCombo.Items.Add('File Converter');
  StartupViewCombo.Items.Add('Data Studio');
  StartupViewCombo.Items.Add('3D Model Viewer');
  StartupViewCombo.Items.Add('Network Monitor');
  StartupViewCombo.ItemIndex := StartupViewIndexFor(ExpandConstant('{param:StartupView|home}'));

  SettingsExist := (SettingsDir() <> '') and FileExists(SettingsDir() + '\settings.json');
  KeepExistingCheck := TNewCheckBox.Create(OptionsPage);
  KeepExistingCheck.Parent := OptionsPage.Surface;
  KeepExistingCheck.Left := 0;
  KeepExistingCheck.Top := SidebarCombo.Top + SidebarCombo.Height + ScaleY(18);
  KeepExistingCheck.Width := OptionsPage.SurfaceWidth;
  KeepExistingCheck.Caption := 'Keep my existing preferences (a previous settings file was found)';
  KeepExistingCheck.Checked := SettingsExist and (not HasExplicitPreferences());
  KeepExistingCheck.Visible := SettingsExist;

  if IsUpdateMode then
  begin
    if PrevInstallDir <> '' then
      WizardForm.DirEdit.Text := PrevInstallDir;
    KeepExistingCheck.Checked := True;
    WizardForm.WelcomeLabel1.Caption := 'Update {#MyAppName}';
    WizardForm.WelcomeLabel2.Caption :=
      'This will update {#MyAppName} to v{#MyAppVersion} in:' + #13#10 +
      PrevInstallDir + #13#10 + #13#10 +
      'All preferences, local databases, and downloaded AI models will be preserved.';
  end;
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := False;
  if (SearchPage <> nil) and (PageID = SearchPage.ID) and PrevInstallFound then
  begin
    Result := True;
    Exit;
  end;
  if IsUpdateMode then
  begin
    if (PageID = wpLicense) or (PageID = wpSelectDir) or (PageID = wpSelectComponents) or (PageID = wpSelectTasks) then
      Result := True
    else if (OptionsPage <> nil) and (PageID = OptionsPage.ID) then
      Result := True;
  end;
end;

procedure StopRunningAppForUninstall();
var
  ResultCode: Integer;
begin
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /T /IM {#MyAppExeName}', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Sleep(300);
end;

procedure CleanupShellAndCapabilitiesRegistry();
var
  Names: TArrayOfString;
  I: Integer;
  SubkeyName: String;
  ExtName: String;
begin
  RegDeleteKeyIncludingSubkeys(HKCU, 'Software\Classes\*\shell\FOSSEverything');
  RegDeleteKeyIncludingSubkeys(HKCU, 'Software\Classes\Directory\shell\FOSSEverything');
  RegDeleteKeyIncludingSubkeys(HKCU, 'Software\FOSSEverything');
  RegDeleteValue(HKCU, 'Software\RegisteredApplications', 'FOSSEverything');
  RegDeleteValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Run', '{#MyAppName}');

  if RegGetSubkeyNames(HKCU, 'Software\Classes', Names) then
  begin
    for I := 0 to GetArrayLength(Names) - 1 do
    begin
      SubkeyName := Names[I];
      if Copy(Uppercase(SubkeyName), 1, 15) = 'FOSSEVERYTHING.' then
      begin
        RegDeleteKeyIncludingSubkeys(HKCU, 'Software\Classes\' + SubkeyName);
        if Uppercase(SubkeyName) <> 'FOSSEVERYTHING.FILE' then
        begin
          ExtName := Copy(SubkeyName, 15, Length(SubkeyName) - 14);
          if ExtName <> '' then
            RegDeleteValue(HKCU, 'Software\Classes\' + ExtName + '\OpenWithProgids', SubkeyName);
        end;
      end;
    end;
  end;
end;

procedure CleanupOrphanedUninstallEntry();
var
  UninstallKey: String;
  UserAppDir: String;
  CurrentAppDir: String;
begin
  if not IsAdminInstallMode then
    Exit;
  UninstallKey := 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{E4A1B8F2-6C3D-4F9A-8E7B-2D5C9A1F3B60}_is1';
  if not RegKeyExists(HKCU, UninstallKey) then
    Exit;
  UserAppDir := '';
  if not RegQueryStringValue(HKCU, UninstallKey, 'InstallLocation', UserAppDir) then
    RegQueryStringValue(HKCU, UninstallKey, 'Inno Setup: App Path', UserAppDir);
  UserAppDir := RemoveBackslashUnlessRoot(Trim(UserAppDir));
  CurrentAppDir := RemoveBackslashUnlessRoot(ExpandConstant('{app}'));
  if (UserAppDir = '') or (CompareText(UserAppDir, CurrentAppDir) = 0) or (not FileExists(UserAppDir + '\{#MyAppExeName}')) then
    RegDeleteKeyIncludingSubkeys(HKCU, UninstallKey);
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then
  begin
    CleanupOrphanedUninstallEntry();
    if WizardIsTaskSelected('addtopath') then
      AddDirToUserPath(ExpandConstant('{app}'));
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  TempRoot: String;
  UpdatesDir: String;
  SPath: String;
  MPath: String;
  HasSettings: Boolean;
  HasModels: Boolean;
  PromptMsg: String;
begin
  if CurUninstallStep = usUninstall then
  begin
    StopRunningAppForUninstall();
    RemoveDirFromUserPath(ExpandConstant('{app}'));
    CleanupShellAndCapabilitiesRegistry();
  end
  else if CurUninstallStep = usPostUninstall then
  begin
    TempRoot := RemoveBackslashUnlessRoot(Trim(ExpandConstant('{%TEMP|}')));
    if TempRoot <> '' then
    begin
      UpdatesDir := TempRoot + '\FOSSEverything-Updates';
      if DirExists(UpdatesDir) then
        DelTree(UpdatesDir, True, True, True);
    end;

    SPath := SettingsDir();
    MPath := ModelsDir();
    HasSettings := (SPath <> '') and DirExists(SPath);
    HasModels := (MPath <> '') and DirExists(MPath);

    if HasCmdFlag('/PURGE') then
    begin
      if HasSettings then
        DelTree(SPath, True, True, True);
      if HasModels then
        DelTree(MPath, True, True, True);
      Exit;
    end;

    if (not UninstallSilent) and (HasSettings or HasModels) then
    begin
      PromptMsg := 'Also delete your FOSSEverything user data?';
      if HasSettings then
        PromptMsg := PromptMsg + #13#10 + 'Preferences and databases: ' + SPath;
      if HasModels then
        PromptMsg := PromptMsg + #13#10 + 'Downloaded AI models: ' + MPath;
      if MsgBox(PromptMsg, mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
      begin
        if HasSettings then
          DelTree(SPath, True, True, True);
        if HasModels then
          DelTree(MPath, True, True, True);
      end;
    end;
  end;
end;
