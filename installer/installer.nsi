; MyArchiver installer (NSIS 3)
; Built by build-win.mjs with: makensis -DVERSION=x.y.z -DSRCDIR=... -DOUTFILE=... -DICON=... installer.nsi
; Installs for the current user only, so it never needs admin rights.

Unicode true
!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"

!define APPNAME   "MyArchiver"
!define APPEXE    "MyArchiver.exe"
!define PUBLISHER "krswlabs"
!define PROGID    "MyArchiver.Archive"
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\MyArchiver"
!define APPKEY    "Software\MyArchiver"
!define CLASSES   "Software\Classes"

Name "${APPNAME}"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\MyArchiver"
InstallDirRegKey HKCU "${APPKEY}" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "${APPNAME} ${VERSION}"

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APPNAME}"
VIAddVersionKey "FileDescription" "${APPNAME} Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "CompanyName" "${PUBLISHER}"
VIAddVersionKey "LegalCopyright" "${PUBLISHER}. Uses 7-Zip by Igor Pavlov (LGPL)."

!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_ABORTWARNING
!define MUI_COMPONENTSPAGE_SMALLDESC
!define MUI_WELCOMEPAGE_TEXT "This installs ${APPNAME} ${VERSION} for your Windows account.$\r$\n$\r$\nIt does not need admin rights.$\r$\n$\r$\nClose ${APPNAME} before you continue."
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APPEXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Open ${APPNAME}"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_COMPONENTS
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE DirLeave
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

; ------------------------------------------------------------------ helpers

; Always install into a folder named MyArchiver, so the uninstaller
; can safely delete the whole folder.
Function DirLeave
  ${GetFileName} "$INSTDIR" $0
  ${If} $0 != "MyArchiver"
    StrCpy $INSTDIR "$INSTDIR\MyArchiver"
  ${EndIf}
FunctionEnd

; Stop if the app is open (its .exe file is locked).
!macro WaitForClose UN
Function ${UN}WaitForClose
  retry:
  IfFileExists "$INSTDIR\${APPEXE}" 0 done
  ClearErrors
  FileOpen $0 "$INSTDIR\${APPEXE}" a
  ${If} ${Errors}
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "${APPNAME} is open. Close it, then click Retry." /SD IDCANCEL IDRETRY retry
    Abort
  ${EndIf}
  FileClose $0
  done:
FunctionEnd
!macroend
!insertmacro WaitForClose ""
!insertmacro WaitForClose "un."

; "Open with" entry for one file type. Also becomes the default,
; but only when no other app owns this file type.
!macro AddOpenWith EXT
  WriteRegStr HKCU "${CLASSES}\${EXT}\OpenWithProgids" "${PROGID}" ""
  WriteRegStr HKCU "${CLASSES}\Applications\${APPEXE}\SupportedTypes" "${EXT}" ""
  WriteRegStr HKCU "${APPKEY}\Capabilities\FileAssociations" "${EXT}" "${PROGID}"
  ReadRegStr $0 HKCR "${EXT}" ""
  ${If} $0 == ""
    WriteRegStr HKCU "${CLASSES}\${EXT}" "" "${PROGID}"
    WriteRegStr HKCU "${APPKEY}\OwnedTypes" "${EXT}" "1"
  ${EndIf}
!macroend

!macro RemoveOpenWith EXT
  DeleteRegValue HKCU "${CLASSES}\${EXT}\OpenWithProgids" "${PROGID}"
  ReadRegStr $0 HKCU "${APPKEY}\OwnedTypes" "${EXT}"
  ReadRegStr $1 HKCU "${CLASSES}\${EXT}" ""
  ${If} $0 == "1"
  ${AndIf} $1 == "${PROGID}"
    DeleteRegValue HKCU "${CLASSES}\${EXT}" ""
  ${EndIf}
  DeleteRegKey /ifnosubkeys /ifnovalues HKCU "${CLASSES}\${EXT}\OpenWithProgids"
  DeleteRegKey /ifnosubkeys /ifnovalues HKCU "${CLASSES}\${EXT}"
!macroend

; Right-click menu on one archive type:  Extract with MyArchiver > ...
!macro AddExtractMenu EXT
  !define _K "${CLASSES}\SystemFileAssociations\${EXT}\shell\MyArchiver.Extract"
  WriteRegStr HKCU "${_K}" "MUIVerb" "Extract with ${APPNAME}"
  WriteRegStr HKCU "${_K}" "Icon" "$INSTDIR\${APPEXE},0"
  WriteRegStr HKCU "${_K}" "SubCommands" ""
  WriteRegStr HKCU "${_K}\shell\a_here" "MUIVerb" "Extract here"
  WriteRegStr HKCU "${_K}\shell\a_here" "MultiSelectModel" "Player"
  WriteRegStr HKCU "${_K}\shell\a_here\command" "" '"$INSTDIR\${APPEXE}" --action=extract-here "%1"'
  WriteRegStr HKCU "${_K}\shell\b_folder" "MUIVerb" "Extract to its own folder"
  WriteRegStr HKCU "${_K}\shell\b_folder" "MultiSelectModel" "Player"
  WriteRegStr HKCU "${_K}\shell\b_folder\command" "" '"$INSTDIR\${APPEXE}" --action=extract-folder "%1"'
  WriteRegStr HKCU "${_K}\shell\c_open" "MUIVerb" "Open in ${APPNAME}"
  WriteRegStr HKCU "${_K}\shell\c_open" "MultiSelectModel" "Player"
  WriteRegStr HKCU "${_K}\shell\c_open\command" "" '"$INSTDIR\${APPEXE}" "%1"'
  !undef _K
!macroend

!macro RemoveExtractMenu EXT
  DeleteRegKey HKCU "${CLASSES}\SystemFileAssociations\${EXT}\shell\MyArchiver.Extract"
  DeleteRegKey /ifnosubkeys /ifnovalues HKCU "${CLASSES}\SystemFileAssociations\${EXT}\shell"
  DeleteRegKey /ifnosubkeys /ifnovalues HKCU "${CLASSES}\SystemFileAssociations\${EXT}"
!macroend

; Right-click menu on any file or folder:  Compress with MyArchiver > ...
!macro AddCompressMenu ROOT
  !define _K "${CLASSES}\${ROOT}\shell\MyArchiver.Compress"
  WriteRegStr HKCU "${_K}" "MUIVerb" "Compress with ${APPNAME}"
  WriteRegStr HKCU "${_K}" "Icon" "$INSTDIR\${APPEXE},0"
  WriteRegStr HKCU "${_K}" "SubCommands" ""
  WriteRegStr HKCU "${_K}\shell\a_zip" "MUIVerb" "Compress to ZIP"
  WriteRegStr HKCU "${_K}\shell\a_zip" "MultiSelectModel" "Player"
  WriteRegStr HKCU "${_K}\shell\a_zip\command" "" '"$INSTDIR\${APPEXE}" --action=zip "%1"'
  WriteRegStr HKCU "${_K}\shell\b_add" "MUIVerb" "Add to archive..."
  WriteRegStr HKCU "${_K}\shell\b_add" "MultiSelectModel" "Player"
  WriteRegStr HKCU "${_K}\shell\b_add\command" "" '"$INSTDIR\${APPEXE}" --action=add "%1"'
  !undef _K
!macroend

; All file types the app handles. ISO and CAB get "Open with" only when
; Windows already owns them (AddOpenWith never takes a type from another app).
!macro ForEachType MACRO
  !insertmacro ${MACRO} ".zip"
  !insertmacro ${MACRO} ".7z"
  !insertmacro ${MACRO} ".rar"
  !insertmacro ${MACRO} ".tar"
  !insertmacro ${MACRO} ".gz"
  !insertmacro ${MACRO} ".tgz"
  !insertmacro ${MACRO} ".bz2"
  !insertmacro ${MACRO} ".tbz2"
  !insertmacro ${MACRO} ".xz"
  !insertmacro ${MACRO} ".txz"
  !insertmacro ${MACRO} ".zst"
  !insertmacro ${MACRO} ".cab"
  !insertmacro ${MACRO} ".iso"
  !insertmacro ${MACRO} ".arj"
  !insertmacro ${MACRO} ".lzh"
  !insertmacro ${MACRO} ".001"
!macroend

; ------------------------------------------------------------------ install

Section "${APPNAME} (required)" SecMain
  SectionIn RO
  Call WaitForClose
  SetOutPath "$INSTDIR"
  File /r "${SRCDIR}/*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  CreateShortcut "$SMPROGRAMS\${APPNAME}.lnk" "$INSTDIR\${APPEXE}" "" "$INSTDIR\${APPEXE}" 0

  WriteRegStr HKCU "${APPKEY}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\App Paths\${APPEXE}" "" "$INSTDIR\${APPEXE}"

  ; The app itself, so it shows in "Open with" lists
  WriteRegStr HKCU "${CLASSES}\Applications\${APPEXE}" "FriendlyAppName" "${APPNAME}"
  WriteRegStr HKCU "${CLASSES}\Applications\${APPEXE}\DefaultIcon" "" "$INSTDIR\${APPEXE},0"
  WriteRegStr HKCU "${CLASSES}\Applications\${APPEXE}\shell\open\command" "" '"$INSTDIR\${APPEXE}" "%1"'

  ; Apps and features (uninstall)
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayIcon" "$INSTDIR\${APPEXE},0"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTKEY}" "Publisher" "${PUBLISHER}"
  WriteRegStr HKCU "${UNINSTKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNINSTKEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "${UNINSTKEY}" "EstimatedSize" "$0"
SectionEnd

Section /o "Desktop shortcut" SecDesktop
  CreateShortcut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\${APPEXE}" "" "$INSTDIR\${APPEXE}" 0
SectionEnd

Section "Open archives with ${APPNAME}" SecAssoc
  WriteRegStr HKCU "${CLASSES}\${PROGID}" "" "Archive"
  WriteRegStr HKCU "${CLASSES}\${PROGID}" "FriendlyTypeName" "Archive (${APPNAME})"
  WriteRegStr HKCU "${CLASSES}\${PROGID}\DefaultIcon" "" "$INSTDIR\${APPEXE},0"
  WriteRegStr HKCU "${CLASSES}\${PROGID}\shell\open\command" "" '"$INSTDIR\${APPEXE}" "%1"'

  ; Lets the user pick MyArchiver in Settings > Apps > Default apps
  WriteRegStr HKCU "${APPKEY}\Capabilities" "ApplicationName" "${APPNAME}"
  WriteRegStr HKCU "${APPKEY}\Capabilities" "ApplicationDescription" "Extract and create .zip, .7z, .rar and other archives."
  WriteRegStr HKCU "${APPKEY}\Capabilities" "ApplicationIcon" "$INSTDIR\${APPEXE},0"
  WriteRegStr HKCU "Software\RegisteredApplications" "${APPNAME}" "${APPKEY}\Capabilities"

  !insertmacro ForEachType AddOpenWith
SectionEnd

Section "Right-click menu in Explorer" SecMenu
  !insertmacro ForEachType AddExtractMenu
  !insertmacro AddCompressMenu "*"
  !insertmacro AddCompressMenu "Directory"
SectionEnd

Section "-Refresh"
  ; Tell Explorer that file types changed (SHCNE_ASSOCCHANGED)
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0x1000, p 0, p 0)'
SectionEnd

LangString DESC_Main ${LANG_ENGLISH} "The app and 7-Zip."
LangString DESC_Desktop ${LANG_ENGLISH} "Add a ${APPNAME} icon to the desktop."
LangString DESC_Assoc ${LANG_ENGLISH} "Show ${APPNAME} in 'Open with' for .zip, .rar, .7z and more. File types with no app yet open in ${APPNAME} when you double-click them."
LangString DESC_Menu ${LANG_ENGLISH} "Add 'Extract with ${APPNAME}' and 'Compress with ${APPNAME}' to the right-click menu. On Windows 11 they are under 'Show more options'."
!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${SecMain} $(DESC_Main)
  !insertmacro MUI_DESCRIPTION_TEXT ${SecDesktop} $(DESC_Desktop)
  !insertmacro MUI_DESCRIPTION_TEXT ${SecAssoc} $(DESC_Assoc)
  !insertmacro MUI_DESCRIPTION_TEXT ${SecMenu} $(DESC_Menu)
!insertmacro MUI_FUNCTION_DESCRIPTION_END

; ------------------------------------------------------------------ uninstall

Section "Uninstall"
  Call un.WaitForClose

  ; Right-click menu
  !insertmacro ForEachType RemoveExtractMenu
  DeleteRegKey HKCU "${CLASSES}\*\shell\MyArchiver.Compress"
  DeleteRegKey HKCU "${CLASSES}\Directory\shell\MyArchiver.Compress"

  ; File types
  !insertmacro ForEachType RemoveOpenWith
  DeleteRegKey HKCU "${CLASSES}\${PROGID}"
  DeleteRegKey HKCU "${CLASSES}\Applications\${APPEXE}"
  DeleteRegValue HKCU "Software\RegisteredApplications" "${APPNAME}"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\App Paths\${APPEXE}"
  DeleteRegKey HKCU "${APPKEY}"
  DeleteRegKey HKCU "${UNINSTKEY}"

  ; Shortcuts and files
  Delete "$SMPROGRAMS\${APPNAME}.lnk"
  Delete "$DESKTOP\${APPNAME}.lnk"
  ; Only delete the whole folder when it is our own "MyArchiver" folder
  ${GetFileName} "$INSTDIR" $0
  ${If} $0 == "MyArchiver"
    RMDir /r "$INSTDIR"
  ${Else}
    Delete "$INSTDIR\${APPEXE}"
    Delete "$INSTDIR\Uninstall.exe"
  ${EndIf}

  ; Saved passwords and settings
  MessageBox MB_YESNO|MB_DEFBUTTON2 "Also delete your saved passwords and settings?" /SD IDNO IDNO keep
  RMDir /r "$APPDATA\${APPNAME}"
  keep:

  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0x1000, p 0, p 0)'
SectionEnd
