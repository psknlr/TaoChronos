// @ts-check
// A QR code of a short web address (the invitation link: view/invite.js), made here in the page: no service is asked
// for it.  The encoder is vendored (vendor/qrcode-generator.js, MIT: vendor/README.md) and loaded the first time a code
// is drawn; this module turns its modules into an SVG to show and a PNG to save — dark on white, with the four modules
// of quiet zone the standard asks for, whatever the page's theme, so that any phone's camera reads it.

/** The quiet zone around the code, in modules. */
export const QUIET = 4;

/** @type {Promise<any> | null} */
let loading = null;
const encoder = () => (loading ||= import("./vendor/qrcode-generator.js").then((m) => m.default || m.qrcode).catch((err) => {
  loading = null; // offline, or the file did not come: asked again next time
  throw err;
}));

/**
 * The modules of `text`'s QR code, row by row, true for a dark one: the smallest version that holds it, at error
 * correction M (a code a little worn, or on a screen seen at an angle, still reads).  Only printable ASCII — a web
 * address — is taken: the encoder writes a byte of each character.
 * @param {string} text @returns {Promise<boolean[][]>}
 */
export async function qrModules(text) {
  if (!text || !/^[\x20-\x7e]+$/.test(text)) throw new TypeError("qr: printable ASCII only");
  const qrcode = await encoder();
  const qr = qrcode(0, "M");
  qr.addData(text, "Byte");
  qr.make();
  const n = qr.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => Boolean(qr.isDark(r, c))));
}

/** The dark modules as one SVG path, a rectangle for each run of them along a row, the quiet zone around.
 * @param {boolean[][]} modules */
export function qrPath(modules) {
  let d = "";
  modules.forEach((row, r) => {
    for (let c = 0; c < row.length; c++) {
      if (!row[c]) continue;
      let end = c;
      while (end + 1 < row.length && row[end + 1]) end++;
      d += `M${c + QUIET} ${r + QUIET}h${end - c + 1}v1h${-(end - c + 1)}z`;
      c = end;
    }
  });
  return d;
}

const SVG = "http://www.w3.org/2000/svg";
/** The code as an SVG element, sized by its CSS: white ground, black modules.
 * @param {boolean[][]} modules @param {string} label  what it is, for a screen reader */
export function qrSvg(modules, label) {
  const size = modules.length + 2 * QUIET;
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", label);
  svg.setAttribute("shape-rendering", "crispEdges");
  const ground = document.createElementNS(SVG, "rect");
  ground.setAttribute("width", String(size));
  ground.setAttribute("height", String(size));
  ground.setAttribute("fill", "#fff");
  const dark = document.createElementNS(SVG, "path");
  dark.setAttribute("d", qrPath(modules));
  dark.setAttribute("fill", "#000");
  svg.append(ground, dark);
  return svg;
}

/** The code as a PNG, `scale` pixels a module (a picture to save, send or print).
 * @param {boolean[][]} modules @param {number} [scale] @returns {Promise<Blob>} */
export function qrPng(modules, scale = 12) {
  const size = (modules.length + 2 * QUIET) * scale;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const g = /** @type {CanvasRenderingContext2D} */ (canvas.getContext("2d"));
  g.fillStyle = "#fff";
  g.fillRect(0, 0, size, size);
  g.fillStyle = "#000";
  modules.forEach((row, r) => row.forEach((dark, c) => { if (dark) g.fillRect((c + QUIET) * scale, (r + QUIET) * scale, scale, scale); }));
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("qr: no picture"))), "image/png"));
}
