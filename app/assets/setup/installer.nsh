# AcclineVPN's own installer window: a picture without a title bar, one button, then the progress. electron-builder's
# one-click installer does the work below it. An update (/S) shows no window at all.
# Sizes are in points of a window of 720 by 460, and grow with the scale of the screen.
!ifndef BUILD_UNINSTALLER
  !include nsDialogs.nsh
  !include WinMessages.nsh
  ManifestDPIAware true
  !define MUI_CUSTOMFUNCTION_GUIINIT setupWindow
  Var dpi
  Var lang      # en or fa: which pictures
  Var goX       # where the button and the bar begin
  Var barX
  Var gdip
  Var pic
  Var picGo
  Var picGo2
  Var picX
  Var picX2
  Var btnGo
  Var btnX
  Var over
  !macro dp OUT N
    IntOp ${OUT} ${N} * $dpi
    IntOp ${OUT} ${OUT} / 96
  !macroend
  !define dp "!insertmacro dp"
  # Reads a picture and brings it to the size it has on this screen, smoothly
  !macro picture OUT FILE W H
    StrCpy $R6 "${FILE}"
    ${dp} $R7 ${W}
    ${dp} $R8 ${H}
    Call readPicture
    StrCpy ${OUT} $R9
  !macroend
!endif

!macro licensePage
  Page custom startPage
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW busyPage

  Function setupWindow
    InitPluginsDir
    System::Call 'user32::GetDC(p 0)p.r0'
    System::Call 'gdi32::GetDeviceCaps(p r0, i 88)i.s'
    Pop $dpi
    System::Call 'user32::ReleaseDC(p 0, p r0)'
    # A screen that is too small for the size it asks for
    System::Call 'user32::GetSystemMetrics(i 1)i.r1'
    ${dp} $2 500
    ${if} $2 > $1
      StrCpy $dpi 96
    ${endif}
    StrCpy $lang "en"
    StrCpy $goX 44
    StrCpy $barX 44
    # Persian Windows, or a computer set to Iran
    System::Call 'kernel32::GetUserDefaultUILanguage()i.r0'
    System::Call 'kernel32::GetUserDefaultLCID()i.r1'
    IntOp $0 $0 & 0x3ff
    IntOp $1 $1 & 0x3ff
    ${if} $0 = 0x29
    ${orIf} $1 = 0x29
      StrCpy $lang "fa"
      StrCpy $goX 480
      StrCpy $barX 426
    ${endif}
    # No title bar and no frame, and nothing of the usual page around the picture. The usual buttons stand outside the
    # window, so Enter and Esc work.
    System::Call 'user32::GetWindowLong(p $HWNDPARENT, i -16)i.r0'
    IntOp $0 $0 & 0xFF3BFFFF
    System::Call 'user32::SetWindowLong(p $HWNDPARENT, i -16, i r0)'
    System::Call 'user32::GetWindowLong(p $HWNDPARENT, i -20)i.r0'
    IntOp $0 $0 & 0xFFFDFCFE
    IntOp $0 $0 | 0x40000
    System::Call 'user32::SetWindowLong(p $HWNDPARENT, i -20, i r0)'
    System::Call 'user32::GetClassLong(p $HWNDPARENT, i -26)i.r0'
    IntOp $0 $0 | 0x20000
    System::Call 'user32::SetClassLong(p $HWNDPARENT, i -26, i r0)'
    System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 33, *i 2, i 4)'
    ${dp} $2 720
    ${dp} $3 460
    System::Call 'user32::GetSystemMetrics(i 0)i.r0'
    System::Call 'user32::GetSystemMetrics(i 1)i.r1'
    IntOp $0 $0 - $2
    IntOp $0 $0 / 2
    IntOp $1 $1 - $3
    IntOp $1 $1 / 2
    System::Call 'user32::SetWindowPos(p $HWNDPARENT, p 0, i r0, i r1, i r2, i r3, i 0x24)'
    System::Call 'user32::SetWindowText(p $HWNDPARENT, w "AcclineVPN")'
    !insertmacro putAway 1
    !insertmacro putAway 2
    !insertmacro putAway 3
    !insertmacro putAway 1028
    !insertmacro putAway 1256
    !insertmacro putAway 1034
    !insertmacro putAway 1035
    !insertmacro putAway 1036
    !insertmacro putAway 1037
    !insertmacro putAway 1038
    !insertmacro putAway 1039
    !insertmacro putAway 1045
    !insertmacro putAway 1046
    GetDlgItem $0 $HWNDPARENT 1018
    System::Call 'user32::SetWindowPos(p r0, p 0, i 0, i 0, i r2, i r3, i 0x14)'
    System::Call 'user32::GetDlgItem(p $HWNDPARENT, i 1044)p.r0'
    System::Call 'user32::SetWindowPos(p r0, p 0, i 0, i 0, i r2, i r3, i 0x14)'
    System::Call '*(i 1, p 0, i 0, i 0)p.r0'
    System::Call 'gdiplus::GdiplusStartup(*p .r1, p r0, p 0)i.r2'
    StrCpy $gdip $1
    System::Free $0
  FunctionEnd

  # R6 a file, R7 and R8 the size: R9 the picture
  Function readPicture
    Push $0
    Push $1
    Push $2
    Push $3
    StrCpy $R9 0
    System::Call 'gdiplus::GdipCreateBitmapFromFile(w R6, *p .r0)i.r3'
    ${if} $3 = 0
      System::Call 'gdiplus::GdipCreateBitmapFromScan0(i R7, i R8, i 0, i 0x26200A, p 0, *p .r1)'
      System::Call 'gdiplus::GdipGetImageGraphicsContext(p r1, *p .r2)'
      System::Call 'gdiplus::GdipSetInterpolationMode(p r2, i 7)'
      System::Call 'gdiplus::GdipSetPixelOffsetMode(p r2, i 4)'
      # Twice, because the smooth edge of the first one is half see-through
      System::Call 'gdiplus::GdipDrawImageRectI(p r2, p r0, i 0, i 0, i R7, i R8)'
      System::Call 'gdiplus::GdipDrawImageRectI(p r2, p r0, i 0, i 0, i R7, i R8)'
      System::Call 'gdiplus::GdipDrawImageRectI(p r2, p r0, i 0, i 0, i R7, i R8)'
      System::Call 'gdiplus::GdipCreateHBITMAPFromBitmap(p r1, *p .R9, i 0xFFE4F2FF)'
      System::Call 'gdiplus::GdipDeleteGraphics(p r2)'
      System::Call 'gdiplus::GdipDisposeImage(p r1)'
      System::Call 'gdiplus::GdipDisposeImage(p r0)'
    ${endif}
    Pop $3
    Pop $2
    Pop $1
    Pop $0
  FunctionEnd

  Function startPage
    ${if} ${isUpdated}
      Abort
    ${endif}
    SetOutPath $PLUGINSDIR
    ${if} $lang == "fa"
      File /oname=$PLUGINSDIR\start.jpg "${PROJECT_DIR}\assets\setup\start-fa.jpg"
      File /oname=$PLUGINSDIR\go.jpg "${PROJECT_DIR}\assets\setup\go-fa.jpg"
      File /oname=$PLUGINSDIR\go2.jpg "${PROJECT_DIR}\assets\setup\go2-fa.jpg"
      File /oname=$PLUGINSDIR\x.jpg "${PROJECT_DIR}\assets\setup\x-fa.jpg"
      File /oname=$PLUGINSDIR\x2.jpg "${PROJECT_DIR}\assets\setup\x2-fa.jpg"
    ${else}
      File /oname=$PLUGINSDIR\start.jpg "${PROJECT_DIR}\assets\setup\start-en.jpg"
      File /oname=$PLUGINSDIR\go.jpg "${PROJECT_DIR}\assets\setup\go-en.jpg"
      File /oname=$PLUGINSDIR\go2.jpg "${PROJECT_DIR}\assets\setup\go2-en.jpg"
      File /oname=$PLUGINSDIR\x.jpg "${PROJECT_DIR}\assets\setup\x-en.jpg"
      File /oname=$PLUGINSDIR\x2.jpg "${PROJECT_DIR}\assets\setup\x2-en.jpg"
    ${endif}
    !insertmacro picture $pic "$PLUGINSDIR\start.jpg" 720 460
    !insertmacro picture $picGo "$PLUGINSDIR\go.jpg" 196 54
    !insertmacro picture $picGo2 "$PLUGINSDIR\go2.jpg" 196 54
    !insertmacro picture $picX "$PLUGINSDIR\x.jpg" 34 34
    !insertmacro picture $picX2 "$PLUGINSDIR\x2.jpg" 34 34
    nsDialogs::Create 1018
    Pop $0
    ${dp} $1 $goX
    ${dp} $2 326
    ${dp} $3 196
    ${dp} $4 54
    ${NSD_CreateBitmap} $1 $2 $3 $4 ""
    Pop $btnGo
    SendMessage $btnGo ${STM_SETIMAGE} 0 $picGo
    ${NSD_OnClick} $btnGo goOn
    ${dp} $1 672
    ${dp} $2 14
    ${dp} $3 34
    ${NSD_CreateBitmap} $1 $2 $3 $3 ""
    Pop $btnX
    SendMessage $btnX ${STM_SETIMAGE} 0 $picX
    ${NSD_OnClick} $btnX goAway
    ${dp} $3 720
    ${dp} $4 460
    ${NSD_CreateBitmap} 0 0 $3 $4 ""
    Pop $0
    SendMessage $0 ${STM_SETIMAGE} 0 $pic
    ${NSD_OnClick} $0 moveIt
    ${NSD_AddStyle} $0 ${WS_CLIPSIBLINGS}
    StrCpy $over 0
    ${NSD_CreateTimer} look 60
    nsDialogs::Show
    ${NSD_KillTimer} look
  FunctionEnd

  Function goOn
    ${NSD_KillTimer} look
    SendMessage $HWNDPARENT 0x408 1 0
  FunctionEnd
  Function goAway
    ${NSD_KillTimer} look
    Quit
  FunctionEnd
  Function moveIt
    System::Call 'user32::ReleaseCapture()'
    System::Call 'user32::PostMessage(p $HWNDPARENT, i 0xA1, p 2, p 0)'
  FunctionEnd
  # The button under the mouse is a little brighter
  Function look
    System::Call '*(i 0, i 0)p.r0'
    System::Call 'user32::GetCursorPos(p r0)'
    System::Call '*$0(i .r1, i .r2)'
    System::Free $0
    System::Call 'user32::WindowFromPoint(i r1, i r2)p.r3'
    ${if} $3 = $over
      Return
    ${endif}
    ${if} $3 = $btnGo
      SendMessage $btnGo ${STM_SETIMAGE} 0 $picGo2
    ${elseif} $over = $btnGo
      SendMessage $btnGo ${STM_SETIMAGE} 0 $picGo
    ${endif}
    ${if} $3 = $btnX
      SendMessage $btnX ${STM_SETIMAGE} 0 $picX2
    ${elseif} $over = $btnX
      SendMessage $btnX ${STM_SETIMAGE} 0 $picX
    ${endif}
    StrCpy $over $3
  FunctionEnd

  Function busyPage
    ${if} $lang == "fa"
      File /oname=$PLUGINSDIR\busy.jpg "${PROJECT_DIR}\assets\setup\busy-fa.jpg"
    ${else}
      File /oname=$PLUGINSDIR\busy.jpg "${PROJECT_DIR}\assets\setup\busy-en.jpg"
    ${endif}
    !insertmacro picture $pic "$PLUGINSDIR\busy.jpg" 720 460
    FindWindow $0 "#32770" "" $HWNDPARENT
    GetDlgItem $1 $0 1006
    ShowWindow $1 0
    GetDlgItem $1 $0 1016
    ShowWindow $1 0
    GetDlgItem $1 $0 1027
    ShowWindow $1 0
    ${dp} $3 720
    ${dp} $4 460
    System::Call 'user32::SetWindowPos(p r0, p 0, i 0, i 0, i r3, i r4, i 0x14)'
    # The bar, flat and round, exactly over the one in the picture
    GetDlgItem $1 $0 1004
    System::Call 'uxtheme::SetWindowTheme(p r1, w " ", w " ")'
    System::Call 'user32::GetWindowLong(p r1, i -20)i.r2'
    IntOp $2 $2 & 0xFFFDFDFF
    System::Call 'user32::SetWindowLong(p r1, i -20, i r2)'
    System::Call 'user32::GetWindowLong(p r1, i -16)i.r2'
    IntOp $2 $2 & 0xFF7FFFFF
    IntOp $2 $2 | 0x04000009
    System::Call 'user32::SetWindowLong(p r1, i -16, i r2)'
    SendMessage $1 0x409 0 0xF66F1D
    # Unpacking does not say how far it is, so the bar only shows that something is going on
    SendMessage $1 0x40A 1 25
    SendMessage $1 0x2001 0 0xF3E0CF
    ${dp} $5 $barX
    ${dp} $6 306
    ${dp} $7 250
    ${dp} $8 8
    System::Call 'user32::SetWindowPos(p r1, p 0, i r5, i r6, i r7, i r8, i 0x24)'
    IntOp $5 $7 + 1
    IntOp $6 $8 + 1
    System::Call 'gdi32::CreateRoundRectRgn(i 0, i 0, i r5, i r6, i r8, i r8)p.r2'
    System::Call 'user32::SetWindowRgn(p r1, p r2, i 1)'
    System::Call 'user32::CreateWindowEx(i 0, w "STATIC", w "", i 0x5400000E, i 0, i 0, i r3, i r4, p r0, p 0, p 0, p 0)p.r2'
    SendMessage $2 ${STM_SETIMAGE} 0 $pic
    System::Call 'user32::SetWindowPos(p r2, p 1, i 0, i 0, i 0, i 0, i 0x13)'
  FunctionEnd
!macroend

!macro putAway ID
  GetDlgItem $4 $HWNDPARENT ${ID}
  System::Call 'user32::SetWindowPos(p r4, p 0, i -4000, i -4000, i 1, i 1, i 0x14)'
!macroend

# An open app is ended without a question. Asked politely it would first put a downloaded update of its own in place, in the
# middle of this one. What it leaves behind (the proxy setting) the next start or the clean-up puts right.
!macro customCheckAppRunning
  StrCpy $R1 0
  ${do}
    # not with its children (/T): an update is started by the app, so this installer could be one of them
    nsExec::Exec `"$SYSDIR\taskkill.exe" /F /IM "${APP_EXECUTABLE_FILENAME}"`
    Pop $R0
    IntOp $R1 $R1 + 1
    ${if} $R0 != 0
    ${orIf} $R1 > 20
      ${exitDo}
    ${endif}
    Sleep 300
  ${loop}
  # what it had running from its own folder
  nsExec::Exec `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -C "Get-CimInstance -ClassName Win32_Process | ? {$$_.Path -and $$_.Path.StartsWith('$INSTDIR\', 'CurrentCultureIgnoreCase')} | % { Stop-Process -Id $$_.ProcessId -Force }"`
  Pop $R0
!macroend

# Deleting AcclineVPN takes everything with it: its VPN entries in Windows, their certificates, the proxy setting, the
# background helper and all settings. An update, which also runs the old uninstaller, keeps them.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --cleanup'
    RMDir /r "$APPDATA\Traverse"
    RMDir /r "$APPDATA\AcclineVPN"
    RMDir /r "$LOCALAPPDATA\acclinevpn-updater"
    RMDir /r "$LOCALAPPDATA\traverse-updater"
  ${endif}
!macroend
