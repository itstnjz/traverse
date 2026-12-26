#!/bin/bash
# In the emulator: the real app connects to a real panel on this computer (10.0.2.2 for the phone) with every protocol, and in game mode.
adb wait-for-device; adb install -r -g app/android/app/build/outputs/apk/debug/app-debug.apk | tail -1
adb shell appops set ac.accountor.traverse ACTIVATE_VPN allow; adb shell pm grant ac.accountor.traverse android.permission.POST_NOTIFICATIONS 2>/dev/null
adb logcat -c; adb shell am start -n ac.accountor.traverse/.AppActivity > /dev/null; sleep 12
node app/test/android-traffic.mjs; r=$?; [ $r = 0 ] || adb logcat -d | grep -E "AcclineVPN|GoLog|AndroidRuntime|FATAL|side" | tail -50; exit $r
