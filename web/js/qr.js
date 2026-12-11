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
 * elsewhere); `frame` is the double rule round it, as round the page of an old printed book. */
const CARD = {
  width: 1080, pad: 104, paper: "#f7f3ea", paperDeep: "#efe7d7", ink: "#211f1b", ink2: "#4c473f", ink3: "#847c6f",
  line: "#e3dac9", frame: "#c9b99a", accent: "#b3372b",
};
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

/** A line set letter by letter with a gap between: Chinese, Japanese and Korean characters only, with their own
 * punctuation (a letter of another script can join the next, and Thai's marks sit on their letter). */
const SPACED = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}，、。・]+$/u;
/** Where a slogan of two sentences may go onto two lines. */
const SENTENCE = /(?<=[.!?。！？，、,،;；])\s*/u;

/** The value of one of the page's CSS font variables (web/css/app.css: the serif and sans of the page's language).
 * @param {string} name @param {string} fallback */
const cssFont = (name, fallback) => {
  try { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback; } catch { return fallback; }
};

/**
 * The picture a person shares or saves to invite a friend: the site's logo and name, its slogan (溯古，知新) and what
 * it does, the QR code of their invitation link, what scanning it brings, and the site's address — on the light paper
 * inside a double rule, 1080 pixels wide, in the page's language and direction.
 * @param {boolean[][]} modules
 * @param {{ slogan: string, subline: string, offer: string, host: string, logo?: string }} words
 * @returns {Promise<Blob>}
 */
export async function qrCard(modules, words) {
  const serif = cssFont("--font-serif", '"Songti SC", "Noto Serif CJK SC", serif');
  const sans = cssFont("--font-sans", getComputedStyle(document.body).fontFamily || "sans-serif");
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
  const qrBox = 560;
  const scale = Math.floor(qrBox / (modules.length + 2 * QUIET));
  const qrSize = scale * (modules.length + 2 * QUIET);
  const rtl = document.documentElement.dir === "rtl";

  /** Lay the card out, and draw it when `paint`.  Returns its height.
   * @param {CanvasRenderingContext2D} g @param {boolean} paint */
  const lay = (g, paint) => {
    g.direction = rtl ? "rtl" : "ltr";
    g.textAlign = "center";
    g.textBaseline = "alphabetic";
    let y = 112;
    /** @param {string} line @param {string} color @param {number} lineHeight */
    const put = (line, color, lineHeight) => {
      y += lineHeight;
      if (paint) { g.fillStyle = color; g.fillText(line, W / 2, y - lineHeight * 0.24); }
    };
    /** @param {string} s @param {string} f @param {string} color @param {number} lineHeight */
    const text = (s, f, color, lineHeight) => {
      g.font = f;
      for (const line of wrapLines(g, s, inner)) put(line, color, lineHeight);
    };
    /** `s` letter by letter with `gap` (a share of the font's size) between, centred, when it is set so and fits on
     * one line; else false.
     * @param {string} s @param {string} f @param {number} size @param {number} gap @param {string} color @param {number} lineHeight */
    const spaced = (s, f, size, gap, color, lineHeight) => {
      g.font = f;
      const chars = [...s];
      const widths = chars.map((ch) => g.measureText(ch).width);
      const width = widths.reduce((a, b) => a + b, 0) + gap * size * (chars.length - 1);
      if (!SPACED.test(s) || width > inner) return false;
      y += lineHeight;
      if (paint) {
        g.fillStyle = color;
        g.textAlign = "left";
        let x = (W - width) / 2;
        chars.forEach((ch, i) => { g.fillText(ch, x, y - lineHeight * 0.24); x += widths[i] + gap * size; });
        g.textAlign = "center";
      }
      return true;
    };
    /** The slogan: letter-spaced where it can be, on one line where it fits, else a sentence to a line.
     * @param {string} s @param {string} f @param {number} size @param {string} color @param {number} lineHeight */
    const slogan = (s, f, size, color, lineHeight) => {
      if (spaced(s, f, size, 0.18, color, lineHeight)) return;
      g.font = f;
      if (g.measureText(s).width <= inner) return put(s, color, lineHeight);
      for (const part of s.split(SENTENCE).filter(Boolean)) text(part, f, color, lineHeight);
    };

    if (paint) {
      const H = g.canvas.height;
      const ground = g.createLinearGradient(0, 0, 0, H);
      ground.addColorStop(0, CARD.paper);
      ground.addColorStop(1, CARD.paperDeep);
      g.fillStyle = ground;
      g.fillRect(0, 0, W, H);
      const warm = g.createRadialGradient(W / 2, 210, 20, W / 2, 210, 520);
      warm.addColorStop(0, "rgba(179, 55, 43, 0.07)");
      warm.addColorStop(1, "rgba(179, 55, 43, 0)");
      g.fillStyle = warm;
      g.fillRect(0, 0, W, 760);
      g.strokeStyle = CARD.frame;
      g.lineWidth = 4;
      g.strokeRect(32, 32, W - 64, H - 64);
      g.lineWidth = 1.5;
      g.strokeRect(46.75, 46.75, W - 93.5, H - 93.5);
    }
    if (logo) {
      if (paint) g.drawImage(logo, (W - 128) / 2, y, 128, 128);
      y += 128 + 18;
    }
    if (!spaced("道乃久", `700 68px ${serif}`, 68, 0.3, CARD.ink, 86)) text("道乃久", `700 68px ${serif}`, CARD.ink, 86);
    text("TaoChronos · IMPF-AI", `500 28px ${sans}`, CARD.ink3, 40);
    y += 34;
    if (paint) {
      // a seal-red lozenge between two hairlines
      const cx = W / 2, cy = y + 7;
      g.fillStyle = CARD.frame;
      g.fillRect(cx - 92, cy - 1, 70, 2);
      g.fillRect(cx + 22, cy - 1, 70, 2);
      g.fillStyle = CARD.accent;
      g.beginPath();
      g.moveTo(cx, cy - 8); g.lineTo(cx + 8, cy); g.lineTo(cx, cy + 8); g.lineTo(cx - 8, cy);
      g.closePath();
      g.fill();
    }
    y += 14 + 22;
    slogan(words.slogan, `700 72px ${serif}`, 72, CARD.ink, 94);
    y += 4;
    text(words.subline, `400 34px ${sans}`, CARD.ink2, 50);
    y += 56;
    if (paint) {
      const x = (W - qrBox) / 2;
      g.fillStyle = "#fff";
      g.strokeStyle = CARD.line;
      g.lineWidth = 3;
      g.beginPath();
      if (typeof g.roundRect === "function") g.roundRect(x - 24, y - 24, qrBox + 48, qrBox + 48, 32);
      else g.rect(x - 24, y - 24, qrBox + 48, qrBox + 48);
      g.fill();
      g.stroke();
      // on whole pixels: a module edge between two would be drawn grey, and a camera reads the seams between modules
      const left = Math.round((W - qrSize) / 2) + QUIET * scale;
      const top = Math.round(y + (qrBox - qrSize) / 2) + QUIET * scale;
      g.fillStyle = "#000";
      modules.forEach((row, r) => row.forEach((dark, c) => { if (dark) g.fillRect(left + c * scale, top + r * scale, scale, scale); }));
    }
    y += qrBox + 24 + 44;
    text(words.offer, `700 38px ${sans}`, CARD.accent, 54);
    y += 8;
    g.direction = "ltr"; // an address reads left to right in every language
    text(words.host, `500 30px ${mono}`, CARD.ink3, 42);
    return y + 96;
  };

  // the page's language picks the font's glyphs: a Chinese comma sits low on the left, a Japanese one too, not in the middle
  const lang = document.documentElement.lang || "zh-CN";
  const sheet = () => Object.assign(document.createElement("canvas"), { lang });
  const measure = /** @type {CanvasRenderingContext2D} */ (sheet().getContext("2d"));
  const canvas = sheet();
  canvas.width = W;
  canvas.height = Math.ceil(lay(measure, false));
  const g = /** @type {CanvasRenderingContext2D} */ (canvas.getContext("2d"));
  lay(g, true);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("qr: no picture"))), "image/png"));
}
