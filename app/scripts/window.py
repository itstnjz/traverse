# python3 window.py FOLDER NAME: how the Finder shows the disk image called NAME: AcclineVPN on the left, Applications on the
# right, on our own picture (assets/setup/mac.png). Works on Linux too. The old name, which apps before 2.20 look for when
# they update themselves, stands far outside the window.
import datetime, os, sys
from ds_store import DSStore
from mac_alias import Alias
from mac_alias.alias import ALIAS_FIXED_DISK, ALIAS_KIND_FILE, TargetInfo, VolumeInfo
from PIL import Image
folder, name = sys.argv[1], sys.argv[2].encode()
art = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../assets/setup/mac")
os.makedirs(folder + "/.background", exist_ok=True)
# One file for ordinary and Retina screens: the same picture twice, at 72 and 144 points per inch
one, two = (Image.open(art + n + ".png").convert("RGB") for n in ("", "@2x"))
one.info = {}; two.info = {}; two.encoderinfo = {"dpi": (144, 144)}
one.save(folder + "/.background/window.tiff", save_all=True, append_images=[two], dpi=(72, 72), compression="tiff_lzw")
when = datetime.datetime(2026, 1, 1, tzinfo=datetime.timezone.utc)
alias = Alias()
alias.target = TargetInfo(ALIAS_KIND_FILE, b"window.tiff", 0, 0, when, b"\0\0\0\0", b"\0\0\0\0")
alias.volume = VolumeInfo(name, when, b"H+", ALIAS_FIXED_DISK, 0, b"\0\0")
alias.target.folder_name = b".background"
alias.volume.posix_path = b"/Volumes/" + name
alias.target.posix_path = b"/.background/window.tiff"
alias.target.carbon_path = name + b":.background:\0window.tiff"
with DSStore.open(folder + "/.DS_Store", "w+") as d:
    d["."]["bwsp"] = {"ShowStatusBar": False, "ShowToolbar": False, "ShowTabView": False, "ShowSidebar": False, "ShowPathbar": False, "ContainerShowSidebar": False, "WindowBounds": "{{300, 240}, {660, 468}}", "PreviewPaneVisibility": False}
    d["."]["icvp"] = {"viewOptionsVersion": 1, "backgroundType": 2, "backgroundImageAlias": alias.to_bytes(), "backgroundColorRed": 0.9, "backgroundColorGreen": 0.955, "backgroundColorBlue": 1.0, "gridOffsetX": 0.0, "gridOffsetY": 0.0, "gridSpacing": 100.0, "arrangeBy": "none", "showIconPreview": True, "showItemInfo": False, "labelOnBottom": True, "textSize": 13.0, "iconSize": 112.0, "scrollPositionX": 0.0, "scrollPositionY": 0.0}
    d["."]["vSrn"] = ("long", 1)
    d["AcclineVPN.app"]["Iloc"] = (154, 192)
    d["Applications"]["Iloc"] = (506, 192)
    d["Traverse.app"]["Iloc"] = (154, 2600)
    d[".background"]["Iloc"] = (506, 2600)
