# python3 window.py FOLDER: how the Finder shows the disk image: two large icons side by side. The old name, which apps
# before 2.20 look for when they update themselves, stands far outside the window.
import sys
from ds_store import DSStore
with DSStore.open(sys.argv[1] + "/.DS_Store", "w+") as d:
    d["."]["bwsp"] = {"ShowStatusBar": False, "ShowToolbar": False, "ShowTabView": False, "ShowSidebar": False, "ShowPathbar": False, "ContainerShowSidebar": False, "WindowBounds": "{{360, 260}, {560, 360}}", "PreviewPaneVisibility": False}
    d["."]["icvp"] = {"viewOptionsVersion": 1, "backgroundType": 1, "backgroundColorRed": 0.93, "backgroundColorGreen": 0.965, "backgroundColorBlue": 1.0, "gridOffsetX": 0.0, "gridOffsetY": 0.0, "gridSpacing": 100.0, "arrangeBy": "none", "showIconPreview": True, "showItemInfo": False, "labelOnBottom": True, "textSize": 13.0, "iconSize": 112.0, "scrollPositionX": 0.0, "scrollPositionY": 0.0}
    d["."]["vSrn"] = ("long", 1)
    d["AcclineVPN.app"]["Iloc"] = (150, 160)
    d["Applications"]["Iloc"] = (410, 160)
    d["Traverse.app"]["Iloc"] = (150, 2600)
