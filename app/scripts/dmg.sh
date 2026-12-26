# bash scripts/dmg.sh APP OUT.dmg NAME : the Mac installer. It also answers to the app's old name, which versions before 2.20 look for.
set -e; D=$(mktemp -d); ditto "$1" "$D/AcclineVPN.app"; ln -s AcclineVPN.app "$D/Traverse.app"; SetFile -P -a V "$D/Traverse.app"; ln -s /Applications "$D/Applications"
python3 -m venv "$D.env" && "$D.env/bin/pip" -q install ds_store mac_alias pillow && OLD_Y=192 "$D.env/bin/python" "$(dirname "$0")/window.py" "$D" "$3" || echo "without a window layout"
rm -f "$2"; for n in 1 2 3; do hdiutil create -quiet -fs HFS+ -format ULMO -volname "$3" -srcfolder "$D" "$2" && break; [ $n = 3 ] && exit 1; sleep 10; done; rm -rf "$D" "$D.env"
