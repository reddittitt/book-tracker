import qrcode from "../vendor/qrcode.js";

export function pairingQrSvg(text) {
  const qr = qrcode(0, "M");
  qr.addData(String(text || ""));
  qr.make();
  return qr.createSvgTag(4, 8);
}
