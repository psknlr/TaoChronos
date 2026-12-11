// @ts-check
// A QR code of a short web address (the invitation link: view/invite.js), made here in the page: no service is asked
// for it.  The encoder is vendored (vendor/qrcode-generator.js, MIT: vendor/README.md) and loaded the first time a code
// is drawn; this module turns its modules into an SVG to show and a card to save or share —
// the site's name, its slogan, the code and what scanning it brings —, the code dark on white with the four modules of
// quiet zone the standard asks for, whatever the page's theme, so that any phone's camera reads it.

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

// ------------------------------------------------------------------ the card to share
/** The card's colours: the light theme's paper, ink and seal red, whatever the page's theme (a picture is seen
 * elsewhere). */
const CARD = { width: 1080, pad: 96, paper: "#f6f2e9", ink: "#211f1b", ink2: "#4c473f", ink3: "#847c6f", line: "#e3dac9", accent: "#b3372b" };
const PUNCTUATION = /^[，。、；：！？）」』》,.;:!?)\]]+$/;

/** `text` cut into lines no wider than `max` in `g`'s font: at word boundaries where the browser can find them
 * (Intl.Segmenter: also in Chinese, Japanese, Thai), else at each character; a word wider than a line is cut where it
 * must be, and punctuation never begins a line.
 * @param {CanvasRenderingContext2D} g @param {string} text @param {number} max */
export function wrapLines(g, text, max) {
  const Seg = /** @type {any} */ (Intl).Segmenter;
  /** @type {string[]} */
  const pieces = typeof Seg === "function" ? [...new Seg(undefined, { granularity: "word" }).segment(text)].map((s) => s.segment) : [...text];
  /** @type {string[]} */
  const out = [];
  let line = "";
  const push = (/** @type {string} */ piece) => {
    const next = line + piece;
    if (line.trim() && g.measureText(next.trimEnd()).width > max && !PUNCTUATION.test(piece.trim())) {
      out.push(line.trim());
      line = piece.trimStart();
    } else line = next;
  };
  for (const piece of pieces) {
    if (g.measureText(piece.trim()).width > max) for (const ch of piece) push(ch);
    else push(piece);
  }
  if (line.trim()) out.push(line.trim());
  return out;
}

/**
 * The picture a person shares or saves to invite a friend: the site's name and logo, its slogan, the QR code of their
 * invitation link, what scanning it brings, and the site's address — on the light paper, 1080 pixels wide, in the
 * page's language and direction.
 * @param {boolean[][]} modules
 * @param {{ headline: string, subline: string, offer: string, host: string, logo?: string }} words
 * @returns {Promise<Blob>}
 */
export async function qrCard(modules, words) {
  const font = getComputedStyle(document.body).fontFamily || "sans-serif";
  const mono = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';
  /** @type {HTMLImageElement | null} */
  let logo = null;
  if (words.logo) {
    try {
      const img = new Image();
      img.src = words.logo;
      await img.decode();
      logo = img;
    } catch { /* no logo: the name alone */ }
  }
  const { width: W, pad } = CARD;
  const inner = W - 2 * pad;
  const qrBox = 600;
  const scale = Math.floor(qrBox / (modules.length + 2 * QUIET));
  const qrSize = scale * (modules.length + 2 * QUIET);

  /** Lay the card out, and draw it when `g` is the card's.  Returns its height.
   * @param {CanvasRenderingContext2D} g @param {boolean} paint */
  const lay = (g, paint) => {
    g.direction = document.documentElement.dir === "rtl" ? "rtl" : "ltr";
    g.textAlign = "center";
    g.textBaseline = "alphabetic";
    let y = 88;
    const text = (/** @type {string} */ s, /** @type {string} */ f, /** @type {string} */ color, /** @type {number} */ lineHeight) => {
      g.font = f;
      for (const line of wrapLines(g, s, inner)) {
        y += lineHeight;
        if (paint) { g.fillStyle = color; g.fillText(line, W / 2, y - lineHeight * 0.24); }
      }
    };
    if (paint) {
      g.fillStyle = CARD.paper;
      g.fillRect(0, 0, W, g.canvas.height);
      g.fillStyle = CARD.accent;
      g.fillRect(0, 0, W, 14);
    }
    if (logo) {
      if (paint) g.drawImage(logo, (W - 112) / 2, y, 112, 112);
      y += 112 + 20;
    }
    text("道乃久", `700 64px ${font}`, CARD.ink, 80);
    text("TaoChronos · IMPF-AI", `500 30px ${font}`, CARD.ink3, 42);
    y += 40;
    if (paint) { g.fillStyle = CARD.accent; g.fillRect((W - 72) / 2, y, 72, 6); }
    y += 6 + 24;
    text(words.headline, `700 56px ${font}`, CARD.ink, 76);
    y += 6;
    text(words.subline, `400 38px ${font}`, CARD.ink2, 54);
    y += 52;
    if (paint) {
      const x = (W - qrBox) / 2;
      g.fillStyle = "#fff";
      g.strokeStyle = CARD.line;
      g.lineWidth = 3;
      g.beginPath();
      if (typeof g.roundRect === "function") g.roundRect(x - 20, y - 20, qrBox + 40, qrBox + 40, 32);
      else g.rect(x - 20, y - 20, qrBox + 40, qrBox + 40);
      g.fill();
      g.stroke();
      const left = (W - qrSize) / 2 + QUIET * scale;
      const top = y + (qrBox - qrSize) / 2 + QUIET * scale;
      g.fillStyle = "#000";
      modules.forEach((row, r) => row.forEach((dark, c) => { if (dark) g.fillRect(left + c * scale, top + r * scale, scale, scale); }));
    }
    y += qrBox + 20 + 40;
    text(words.offer, `700 40px ${font}`, CARD.accent, 56);
    y += 8;
    g.direction = "ltr"; // an address reads left to right in every language
    text(words.host, `500 32px ${mono}`, CARD.ink3, 44);
    return y + 72;
  };

  const measure = /** @type {CanvasRenderingContext2D} */ (document.createElement("canvas").getContext("2d"));
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = Math.ceil(lay(measure, false));
  const g = /** @type {CanvasRenderingContext2D} */ (canvas.getContext("2d"));
  lay(g, true);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("qr: no picture"))), "image/png"));
}
