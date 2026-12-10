Unicode true
!include "MUI2.nsh"
!include "LogicLib.nsh"

; 构建脚本会通过 /DVERSION=... 传入实际版本；这里只是直接运行 makensis 时的兜底值。
!ifndef VERSION
  !define VERSION "0.4.4"
!endif
!ifndef PAYLOAD
  !define PAYLOAD "..\dist\build\payload"
!endif
!ifndef OUTFILE
  !define OUTFILE "..\dist\release\copilot-zh-setup-${VERSION}.exe"
!endif

!define APPNAME "GitHub Copilot 中文版"
!define PUBLISHER "copilot-zh"
!define OFFICIAL_LATEST "https://github.com/github/app/releases/latest"
!define OFFICIAL_URL "https://github.com/github/app/releases/latest/download/GitHub-Copilot-windows-x64-setup.exe"
!define OFFICIAL_EXE "$LOCALAPPDATA\Programs\GitHub Copilot\github.exe"

Name "${APPNAME}"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\CopilotZh"
InstallDirRegKey HKCU "Software\CopilotZh" "InstallDirV2"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "${APPNAME}"

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APPNAME}"
VIAddVersionKey "CompanyName" "${PUBLISHER}"
VIAddVersionKey "FileDescription" "GitHub Copilot 中文版安装程序"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Unofficial localization"

!ifdef ICON
  Icon "${ICON}"
  UninstallIcon "${ICON}"
  !define MUI_ICON "${ICON}"
  !define MUI_UNICON "${ICON}"
!endif

!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "安装 ${APPNAME}"
!define MUI_WELCOMEPAGE_TEXT "将安装官方 GitHub Copilot 最新版，并部署中文界面。$\r$\n$\r$\n官方最新版：${OFFICIAL_LATEST}$\r$\n$\r$\n点击“下一步”开始。"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\launcher.exe"
!define MUI_FINISHPAGE_RUN_TEXT "启动 GitHub Copilot 中文版"
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

Function Log
  FileOpen $9 "$TEMP\copilot-zh-nsis.log" a
  FileWrite $9 "$R0$\r$\n"
  FileClose $9
FunctionEnd

Function .onInit
  Delete "$TEMP\copilot-zh-nsis.log"
FunctionEnd

Section "Install"
  SetShellVarContext current
  SetOutPath "$INSTDIR"

  ; 不自动关闭用户正在运行的 Copilot。检测到运行中时中止，由用户自行退出。
  DetailPrint "检查 GitHub Copilot 是否正在运行..."
  nsExec::ExecToStack 'powershell.exe -NoProfile -WindowStyle Hidden -Command "if (Get-Process github -ErrorAction SilentlyContinue) { exit 1 } else { exit 0 }"'
  Pop $0
  Pop $1
  StrCpy $R0 "running-check=$0"
  Call Log
  IntCmp $0 0 copilot_not_running
    IfSilent silent_running_abort
    MessageBox MB_ICONSTOP|MB_OK "GitHub Copilot 正在运行。请先从系统托盘完全退出 Copilot，再重新运行安装程序。" /SD IDOK
  silent_running_abort:
    Abort
  copilot_not_running:

  SetOutPath "$TEMP"
  File "download-official.ps1"
  DetailPrint "下载官方 GitHub Copilot 最新版（约 500 MB）..."
  nsExec::ExecToStack "powershell.exe -NoProfile -ExecutionPolicy Bypass -File $\"$TEMP\download-official.ps1$\" $\"${OFFICIAL_URL}$\" $\"$TEMP\copilot-zh-official-setup.exe$\""
  Pop $0
  Pop $1
  Delete "$TEMP\download-official.ps1"
  StrCpy $R0 "download=$0 output=$1"
  Call Log
  IntCmp $0 0 official_downloaded
    MessageBox MB_ICONSTOP|MB_OK "下载官方安装包失败，请检查网络后重试。" /SD IDOK
    Abort
  official_downloaded:

  DetailPrint "静默安装官方 GitHub Copilot..."
  ExecWait '"$TEMP\copilot-zh-official-setup.exe" /S' $0
  StrCpy $R0 "official-install=$0"
  Call Log
  IntCmp $0 0 official_installed
    MessageBox MB_ICONSTOP|MB_OK "官方安装失败，退出码 $0" /SD IDOK
    Abort
  official_installed:

  DetailPrint "等待官方程序就绪..."
  StrCpy $1 0
  wait_app:
    IfFileExists "${OFFICIAL_EXE}" app_ready
    Sleep 2000
    IntOp $1 $1 + 1
    IntCmp $1 60 app_timeout
    Goto wait_app
  app_timeout:
    MessageBox MB_ICONSTOP|MB_OK "未找到官方 GitHub Copilot：${OFFICIAL_EXE}" /SD IDOK
    Abort
  app_ready:

  DetailPrint "部署汉化运行时..."
  SetOutPath "$INSTDIR\app"
  File /r "${PAYLOAD}\app\*.*"
  SetOutPath "$INSTDIR\runtime"
  File /r "${PAYLOAD}\runtime\*.*"
  SetOutPath "$INSTDIR"
  File "${PAYLOAD}\launcher.exe"
  File "${PAYLOAD}\config.json"
  Delete "$INSTDIR\launcher.vbs"

  WriteUninstaller "$INSTDIR\uninstall.exe"
  CreateDirectory "$SMPROGRAMS"
  Delete "$SMPROGRAMS\GitHub Copilot.lnk"
  Delete "$SMPROGRAMS\GitHub Copilot 中文版.lnk"
  CreateShortCut "$SMPROGRAMS\Copilot.lnk" "$INSTDIR\launcher.exe" "" "${OFFICIAL_EXE}" 0

  ; 0.3.1 起从 %LOCALAPPDATA%\CopilotZh 迁移到 Programs\CopilotZh；清理旧布局。
  StrCmp "$INSTDIR" "$LOCALAPPDATA\CopilotZh" legacy_cleanup_done
  IfFileExists "$LOCALAPPDATA\CopilotZh\*.*" 0 legacy_cleanup_done
    DetailPrint "清理旧版运行时..."
    RMDir /r "$LOCALAPPDATA\CopilotZh"
  legacy_cleanup_done:

  WriteRegStr HKCU "Software\CopilotZh" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\CopilotZh" "InstallDirV2" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CopilotZh" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CopilotZh" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CopilotZh" "Publisher" "${PUBLISHER}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CopilotZh" "DisplayIcon" "${OFFICIAL_EXE},0"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CopilotZh" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CopilotZh" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CopilotZh" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  Delete "$SMPROGRAMS\Copilot.lnk"
  Delete "$SMPROGRAMS\GitHub Copilot.lnk"
  Delete "$SMPROGRAMS\GitHub Copilot 中文版.lnk"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CopilotZh"
  DeleteRegKey HKCU "Software\CopilotZh"
SectionEnd
