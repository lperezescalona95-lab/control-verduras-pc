!macro customCheckAppRunning
  ; Give Electron a brief moment to exit cleanly during auto-update
  Sleep 600
  ; Target the new app executable and legacy "Control Verduras.exe" during rename upgrade
  nsExec::Exec `"$SYSDIR\taskkill.exe" /IM "${APP_EXECUTABLE_FILENAME}" /T`
  Pop $0
  nsExec::Exec `"$SYSDIR\taskkill.exe" /IM "Control Verduras.exe" /T`
  Pop $0
  Sleep 400
  nsExec::Exec `"$SYSDIR\taskkill.exe" /F /IM "${APP_EXECUTABLE_FILENAME}" /T`
  Pop $0
  nsExec::Exec `"$SYSDIR\taskkill.exe" /F /IM "Control Verduras.exe" /T`
  Pop $0
  Sleep 500
!macroend

!macro customInstallMode
  ; During auto-update (--updated), preserve existing install scope automatically and elevate to Admin if per-machine
  ${if} ${isUpdated}
    ${if} $hasPerMachineInstallation == "1"
      StrCpy $isForceMachineInstall "1"
    ${elseif} $hasPerUserInstallation == "1"
      StrCpy $isForceCurrentInstall "1"
    ${endif}
  ${endif}
!macroend

!macro customRemoveFiles
  ; Replace un.atomicRMDir (which renames into %TEMP% and fails on cross-drive installs or transient file locks,
  ; causing NSIS to display a misleading "app cannot be closed" dialog) with direct recursive removal.
  SetOutPath $TEMP
  RMDir /r $INSTDIR
  Sleep 200
  RMDir /r $INSTDIR
!macroend
