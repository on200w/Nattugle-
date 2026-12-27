; Melder Nattugle til Windows som nettleser, så den kan velges som standard. Brukes av electron-builder.
; Alt ligger under brukeren selv. Windows lar bare brukeren gjøre selve valget.
!define NETTLESER "Software\Clients\StartMenuInternet\Nattugle"

!macro nattugleType ID NAVN
  WriteRegStr HKCU "Software\Classes\${ID}" "" "${NAVN}"
  WriteRegStr HKCU "Software\Classes\${ID}\DefaultIcon" "" "$INSTDIR\Nattugle.exe,0"
  WriteRegStr HKCU "Software\Classes\${ID}\Application" "ApplicationName" "Nattugle"
  WriteRegStr HKCU "Software\Classes\${ID}\Application" "ApplicationIcon" "$INSTDIR\Nattugle.exe,0"
  ; Etter «--» kan ikke en lenke tolkes som et valg til programmet.
  WriteRegStr HKCU "Software\Classes\${ID}\shell\open\command" "" '"$INSTDIR\Nattugle.exe" -- "%1"'
!macroend

; Husker om snarveien på skrivebordet fantes før filene byttes ut. Windows kan foreslå å slette den mens programmet er borte.
!ifndef BUILD_UNINSTALLER
  Var haddeSkrivebord
  !macro customInit
    StrCpy $haddeSkrivebord "nei"
    ${if} ${FileExists} "$DESKTOP\${SHORTCUT_NAME}.lnk"
      StrCpy $haddeSkrivebord "ja"
    ${endIf}
  !macroend
!endif

!macro customInstall
  !insertmacro nattugleType "NattugleURL" "Nettadresse i Nattugle"
  WriteRegStr HKCU "Software\Classes\NattugleURL" "URL Protocol" ""
  !insertmacro nattugleType "NattugleHTML" "Nettside i Nattugle"
  WriteRegStr HKCU "${NETTLESER}" "" "Nattugle"
  WriteRegStr HKCU "${NETTLESER}\DefaultIcon" "" "$INSTDIR\Nattugle.exe,0"
  WriteRegStr HKCU "${NETTLESER}\shell\open\command" "" '"$INSTDIR\Nattugle.exe"'
  WriteRegStr HKCU "${NETTLESER}\Capabilities" "ApplicationName" "Nattugle"
  WriteRegStr HKCU "${NETTLESER}\Capabilities" "ApplicationIcon" "$INSTDIR\Nattugle.exe,0"
  WriteRegStr HKCU "${NETTLESER}\Capabilities" "ApplicationDescription" "Lett nettleser som stopper annonser, sporing og svindel"
  WriteRegStr HKCU "${NETTLESER}\Capabilities\StartMenu" "StartMenuInternet" "Nattugle"
  WriteRegStr HKCU "${NETTLESER}\Capabilities\URLAssociations" "http" "NattugleURL"
  WriteRegStr HKCU "${NETTLESER}\Capabilities\URLAssociations" "https" "NattugleURL"
  WriteRegStr HKCU "${NETTLESER}\Capabilities\FileAssociations" ".htm" "NattugleHTML"
  WriteRegStr HKCU "${NETTLESER}\Capabilities\FileAssociations" ".html" "NattugleHTML"
  WriteRegStr HKCU "Software\Classes\.htm\OpenWithProgids" "NattugleHTML" ""
  WriteRegStr HKCU "Software\Classes\.html\OpenWithProgids" "NattugleHTML" ""
  WriteRegStr HKCU "Software\RegisteredApplications" "Nattugle" "${NETTLESER}\Capabilities"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
  ; Under en oppdatering flyttes den gamle versjonen til en midlertidig mappe. Brukes en snarvei akkurat da, følger Windows
  ; etter dit, og snarveien blir ødelagt når mappen slettes. electron-builder retter den ikke. Den i Start-menyen lages
  ; derfor på nytt hver gang, og den på skrivebordet når den fantes fra før.
  CreateShortCut "$newStartMenuLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
  ClearErrors
  WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
  ${if} ${FileExists} "$newDesktopLink"
  ${orIf} $haddeSkrivebord == "ja"
    CreateShortCut "$newDesktopLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
    ClearErrors
    WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
  ${endIf}
  ; Si fra til Windows uansett (SHCNE_UPDATEITEM med filnavn), for programmet var borte et øyeblikk.
  System::Call 'shell32::SHChangeNotify(i 0x00002000, i 5, w "$newStartMenuLink", i 0)'
!macroend

!macro customUnInstall
  ; Ved en oppdatering legges den nye versjonen inn rett etterpå, og valget skal stå.
  ${ifNot} ${isUpdated}
    DeleteRegKey HKCU "${NETTLESER}"
    DeleteRegValue HKCU "Software\RegisteredApplications" "Nattugle"
    DeleteRegKey HKCU "Software\Classes\NattugleURL"
    DeleteRegKey HKCU "Software\Classes\NattugleHTML"
    DeleteRegValue HKCU "Software\Classes\.htm\OpenWithProgids" "NattugleHTML"
    DeleteRegValue HKCU "Software\Classes\.html\OpenWithProgids" "NattugleHTML"
    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
  ${endIf}
!macroend
