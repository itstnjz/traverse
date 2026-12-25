// node scripts/cap.mjs   Writes the settings that the Android and iPhone apps share.
import fs from "node:fs";
fs.writeFileSync("capacitor.config.json", JSON.stringify({ appId: "ac.accountor.traverse", appName: "AcclineVPN", webDir: "www", backgroundColor: "#f7fafd", zoomEnabled: false, loggingBehavior: "debug" }, null, 1));
