import qrcode from "qrcode-generator";
globalThis.drawQR = (el, text) => { const q = qrcode(0, "L"); q.addData(text); q.make(); el.innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); };
