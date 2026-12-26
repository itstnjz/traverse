#!/bin/bash
# In the emulator: the real app connects to a real panel on this computer (10.0.2.2 for the phone) with every protocol, and in game mode.
adb wait-for-device; adb install -r -g app/android/app/build/outputs/apk/debug/app-debug.apk | tail -1
adb shell appops set ac.accountor.traverse ACTIVATE_VPN allow; adb shell pm grant ac.accountor.traverse android.permission.POST_NOTIFICATIONS 2>/dev/null
for s in window_animation_scale transition_animation_scale animator_duration_scale; do adb shell settings put global $s 0; done # an emulator draws without a graphics card
adb logcat -c; adb shell am start -n ac.accountor.traverse/.AppActivity > /dev/null; sleep 12
timeout 900 node app/test/android-traffic.mjs; r=$?; [ $r = 0 ] || timeout 30 adb logcat -d | grep -E "AcclineVPN|GoLog|AndroidRuntime|FATAL|side" | tail -50; exit $r
