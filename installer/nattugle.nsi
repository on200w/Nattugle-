; Installer for Nattugle. Bygges med installer/bygg.sh.
; Installerer bare for brukeren som kjører den, så den trenger ikke administratortilgang.
Unicode true
!include MUI2.nsh
!include LogicLib.nsh
!include WinVer.nsh
!include x64.nsh

!ifndef VERSJON
  !error "Mangler /DVERSJON=x.y.z"
!endif
!ifndef PROGRAM
  !error "Mangler /DPROGRAM=mappen med nattugle.exe og WebView2Loader.dll"
!endif
!ifndef UT
  !error "Mangler /DUT=filen som skal lages"
!endif

!define AVINST "Software\Microsoft\Windows\CurrentVersion\Uninstall\Nattugle"
!define WEBVIEW2 "Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
!define WEBVIEW2_LENKE "https://go.microsoft.com/fwlink/p/?LinkId=2124703"

Name "Nattugle"
OutFile "${UT}"
InstallDir "$LOCALAPPDATA\Programs\Nattugle"
RequestExecutionLevel user
SetCompressor /SOLID lzma
ManifestDPIAware true
BrandingText "Nattugle ${VERSJON}"

VIProductVersion "${VERSJON}.0"
VIAddVersionKey "ProductName" "Nattugle"
VIAddVersionKey "FileDescription" "Installer for Nattugle"
VIAddVersionKey "FileVersion" "${VERSJON}"
VIAddVersionKey "ProductVersion" "${VERSJON}"
VIAddVersionKey "LegalCopyright" "GPL-3.0-or-later"

!define MUI_ICON "..\assets\nattugle.ico"
!define MUI_UNICON "..\assets\nattugle.ico"
!define MUI_ABORTWARNING
!define MUI_COMPONENTSPAGE_NODESC
!define MUI_WELCOMEFINISHPAGE_BITMAP "side.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "side.bmp"
!define MUI_WELCOMEPAGE_TITLE "Installer Nattugle ${VERSJON}"
!define MUI_WELCOMEPAGE_TEXT "Nattugle installeres bare for deg, uten administratortilgang.$\r$\n$\r$\nHar du brukt Nattugle fra en mappe før, følger bokmerkene og innstillingene med."
!define MUI_FINISHPAGE_TITLE "Nattugle er installert"
!define MUI_FINISHPAGE_TEXT "Du finner Nattugle i Start-menyen."
!define MUI_FINISHPAGE_RUN "$INSTDIR\nattugle.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Start Nattugle"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_COMPONENTS
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Norwegian"

; Filene kan ikke byttes ut mens Nattugle kjører. Programmet holder denne mutexen så lenge det er åpent.
!macro VentPaaLukking un
Function ${un}VentPaaLukking
  igjen:
  System::Call 'kernel32::OpenMutexW(i 0x100000, i 0, w "NattugleBrowserSingleInstance") p .r0'
  ${If} $0 P<> 0
    System::Call 'kernel32::CloseHandle(p r0)'
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Nattugle er åpen. Lukk den og prøv igjen." /SD IDCANCEL IDRETRY igjen
    SetErrorLevel 2
    Quit
  ${EndIf}
FunctionEnd
!macroend
!insertmacro VentPaaLukking ""
!insertmacro VentPaaLukking "un."

Function .onInit
  ${IfNot} ${RunningX64}
  ${OrIfNot} ${AtLeastWin10}
    MessageBox MB_OK|MB_ICONSTOP "Nattugle trenger 64-biters Windows 10 eller nyere." /SD IDOK
    SetErrorLevel 3
    Quit
  ${EndIf}
  Call VentPaaLukking
FunctionEnd

Function un.onInit
  Call un.VentPaaLukking
FunctionEnd

Section "Nattugle" SecProgram
  SectionIn RO
  SetOutPath "$INSTDIR"
  File "${PROGRAM}\nattugle.exe"
  File "${PROGRAM}\WebView2Loader.dll"
  File "..\LICENSE.txt"
  File "..\THIRD-PARTY.md"
  WriteUninstaller "$INSTDIR\avinstaller.exe"
  CreateShortcut "$SMPROGRAMS\Nattugle.lnk" "$INSTDIR\nattugle.exe"

  WriteRegStr HKCU "${AVINST}" "DisplayName" "Nattugle"
  WriteRegStr HKCU "${AVINST}" "DisplayVersion" "${VERSJON}"
  WriteRegStr HKCU "${AVINST}" "DisplayIcon" "$INSTDIR\nattugle.exe"
  WriteRegStr HKCU "${AVINST}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${AVINST}" "UninstallString" '"$INSTDIR\avinstaller.exe"'
  WriteRegStr HKCU "${AVINST}" "QuietUninstallString" '"$INSTDIR\avinstaller.exe" /S'
  WriteRegDWORD HKCU "${AVINST}" "NoModify" 1
  WriteRegDWORD HKCU "${AVINST}" "NoRepair" 1
  SectionGetSize ${SecProgram} $0
  WriteRegDWORD HKCU "${AVINST}" "EstimatedSize" $0

  ; WebView2 følger med Windows 11 og de fleste Windows 10-maskiner.
  ReadRegStr $0 HKLM "SOFTWARE\WOW6432Node\${WEBVIEW2}" "pv"
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    ReadRegStr $0 HKCU "Software\${WEBVIEW2}" "pv"
  ${EndIf}
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    MessageBox MB_YESNO|MB_ICONQUESTION "Nattugle trenger WebView2 fra Microsoft, som mangler på denne PC-en. Vil du laste den ned fra Microsoft nå?" /SD IDNO IDNO ferdig
    ExecShell "open" "${WEBVIEW2_LENKE}"
    ferdig:
  ${EndIf}
SectionEnd

Section "Snarvei på skrivebordet" SecSkrivebord
  CreateShortcut "$DESKTOP\Nattugle.lnk" "$INSTDIR\nattugle.exe"
SectionEnd

Section "un.Nattugle"
  SectionIn RO
  Delete "$INSTDIR\nattugle.exe"
  Delete "$INSTDIR\WebView2Loader.dll"
  Delete "$INSTDIR\LICENSE.txt"
  Delete "$INSTDIR\THIRD-PARTY.md"
  Delete "$INSTDIR\avinstaller.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\Nattugle.lnk"
  Delete "$DESKTOP\Nattugle.lnk"
  DeleteRegKey HKCU "${AVINST}"
SectionEnd

; Ikke valgt fra start, og aldri med ved stille avinstallering.
Section /o "un.Slett også bokmerker, innstillinger og historikk"
  RMDir /r "$LOCALAPPDATA\Nattugle"
SectionEnd
