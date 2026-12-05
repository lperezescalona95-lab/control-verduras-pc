!macro customCheckAppRunning
  ; Give the app a brief moment to finish exiting gracefully during auto-update
  Sleep 500
  ; Target ONLY the app executable ("Control Verduras.exe"), never the installer or uninstaller itself
  nsExec::Exec `"$SYSDIR\taskkill.exe" /IM "${APP_EXECUTABLE_FILENAME}" /T`
  Pop $0
  Sleep 400
  nsExec::Exec `"$SYSDIR\taskkill.exe" /F /IM "${APP_EXECUTABLE_FILENAME}" /T`
  Pop $0
  Sleep 300
!macroend
