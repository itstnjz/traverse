// The Android app and the iPhone tester have different names, ids and web files.
import fs from "node:fs";
const ios = process.argv[2] === "ios";
fs.writeFileSync("capacitor.config.json", JSON.stringify({ appId: ios ? "ac.accountor.speed" : "ac.accountor.traverse", appName: ios ? "Traverse Speed" : "Traverse", webDir: ios ? "www-test" : "www", backgroundColor: "#0a0c0c", zoomEnabled: false, loggingBehavior: "debug" }, null, 1));
