#!/bin/bash
# In the emulator: the real app connects to a real panel on this computer (10.0.2.2 for the phone) with every protocol, and in game mode.
adb wait-for-device; adb install -r -g app/android/app/build/outputs/apk/debug/app-debug.apk | tail -1
adb shell appops set ac.accountor.traverse ACTIVATE_VPN allow; adb shell pm grant ac.accountor.traverse android.permission.POST_NOTIFICATIONS 2>/dev/null
for s in window_animation_scale transition_animation_scale animator_duration_scale; do adb shell settings put global $s 0; done # an emulator draws without a graphics card
adb logcat -c; adb shell am start -n ac.accountor.traverse/.AppActivity > /dev/null; sleep 12
(adb logcat -v time > /tmp/log 2>/dev/null &) ; (while sleep 3; do echo "$(date +%T) $(free -m | awk '/Mem/{print $7}')MB free, emulator $(pgrep -f qemu-system | wc -l)"; done > /tmp/mem &); timeout 900 node app/test/android-traffic.mjs; r=$?
if [ $r != 0 ]; then wc -l /tmp/log; grep -n "emulator 0" /tmp/mem | head -1; tail -2 /tmp/mem; ls -la /tmp/android-*/*crash* 2>/dev/null; sudo dmesg | grep -iE "oom|killed|segfault|qemu" | tail -5; grep -oE "pluginId: [A-Za-z]+, methodName: [a-zA-Z0-9]+" /tmp/log | sort | uniq -c | sort -rn | head -20; grep -E "Capacitor|chromium|AndroidRuntime|DEBUG  |AcclineVPN|ActivityManager.*ac.accountor|lowmemory" /tmp/log | cut -c1-230 | grep -v "Starting BridgeActivity" | grep -v "methodName: note" | tail -45; echo "--- last"; tail -25 /tmp/log | cut -c1-220; fi; exit $r
