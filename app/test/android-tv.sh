#!/bin/bash
# In a TV emulator: the real app, used only with the remote control and a phone's request.
mkdir -p /tmp/tv; adb wait-for-device; adb install -r -g app/android/app/build/outputs/apk/debug/app-debug.apk | tail -1
adb shell appops set ac.accountor.traverse ACTIVATE_VPN allow; adb shell pm grant ac.accountor.traverse android.permission.POST_NOTIFICATIONS 2>/dev/null
adb logcat -c; adb shell am start -n ac.accountor.traverse/.TvActivity; sleep 15
(adb logcat -v time > /tmp/tv/log 2>/dev/null &); timeout 700 node app/test/android-tv.mjs; r=$?
[ $r = 0 ] || grep -aE "AndroidRuntime|chromium.*(Error|Uncaught)|Capacitor.*(E/|rror)" /tmp/tv/log | cut -c1-260 | tail -30; exit $r
# Mon Dec 28 19:05:54 +0330 2026
