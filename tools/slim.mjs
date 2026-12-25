// Makes the copies the pages load: assets/styles.min.css and assets/main.min.js.
// Run after ANY edit to assets/styles.css or assets/main.js:
//   node tools/slim.mjs
// It only takes out notes (comments), indentation and blank lines, so the code
// that runs is the code you wrote. It also stamps ?v= on every page from the
// files' own contents, so phones fetch a new copy exactly when one changed.
import fs from "node:fs";
import { createHash } from "node:crypto";
import { execSync } from "node:child_process";
const root = new URL("..", import.meta.url).pathname.replace(/%20/g, " ");

// Walks the code knowing what is a string, template, regex or comment.
function strip(src, js) {
  let out = "", i = 0, word = "";
  const stack = [];                                    // open template literals: brace depth inside ${ }
  const keep = [];                                     // untouched pieces (templates), so their line breaks survive
  const hold = (t) => { keep.push(t); out += `\u0001${keep.length - 1}\u0002`; };
  const regexNext = () => {                            // can a / here start a regex?
    const t = out.trimEnd(), c = t.at(-1);
    if (!c || "(,=:[!&|?{};+-*%~^<>".includes(c)) return true;
    return /(?:^|[^\w$.])(?:return|typeof|case|in|of|void|delete|throw|else|do)$/.test(t);
  };
  const template = () => {                             // from just after ` or } to the next ${ or `
    let t = "";
    while (i < src.length) {
      if (src[i] === "\\") { t += src.slice(i, i + 2); i += 2; continue; }
      if (src[i] === "`") { i++; hold(t + "`"); return; }
      if (src[i] === "$" && src[i + 1] === "{") { i += 2; hold(t + "${"); stack.push(0); return; }
      t += src[i++];
    }
    throw new Error("unclosed template");
  };
  while (i < src.length) {
    const c = src[i], d = src[i + 1];
    if (c === "/" && d === "*") { const e = src.indexOf("*/", i + 2); if (e < 0) throw new Error("unclosed comment"); out += src.slice(i, e).includes("\n") ? "\n" : " "; i = e + 2; continue; }
    if (js && c === "/" && d === "/") { const e = src.indexOf("\n", i); i = e < 0 ? src.length : e; continue; }
    if (c === '"' || c === "'") { let j = i + 1; while (src[j] !== c) { if (src[j] === "\\") j++; if (j++ > src.length) throw new Error("unclosed string"); } hold(src.slice(i, j + 1)); i = j + 1; continue; }
    if (js && c === "`") { i++; out += "`"; template(); continue; }
    if (js && c === "/" && regexNext()) { let j = i + 1, set = false; while (src[j] !== "/" || set) { if (src[j] === "\n" || j > src.length) throw new Error("bad regex near " + src.slice(i, i + 60)); if (src[j] === "\\") j++; else if (src[j] === "[") set = true; else if (src[j] === "]") set = false; j++; } hold(src.slice(i, j + 1)); i = j + 1; continue; }
    if (js && stack.length && c === "{") stack[stack.length - 1]++;
    if (js && stack.length && c === "}") { if (stack.at(-1) === 0) { stack.pop(); out += "}"; i++; template(); continue; } stack[stack.length - 1]--; }
    out += c; i++;
  }
  if (stack.length) throw new Error("unbalanced template");
  out = out.replace(/[ \t]+\n/g, "\n").replace(/\n\s+/g, "\n").trimStart();
  return out.replace(/\u0001(\d+)\u0002/g, (_, k) => keep[k]);
}

// Leaves out style rules no page can use (25 Dec 2026, Jay: smoother site): a
// selector goes only if it needs a class that no page's HTML and nothing in
// main.js mentions. Classes main.js builds from parts (is-…) always stay, and
// anything inside :not(), :is() or :has() is ignored. styles.css keeps them all.
const pages = execSync("git ls-files '*.html'", { cwd: root, encoding: "utf8" }).trim().split("\n");
const used = new Set((pages.map((p) => fs.readFileSync(root + p, "utf8")).join("\n") + strip(fs.readFileSync(`${root}assets/main.js`, "utf8"), true)).match(/[\w-]+/g));
const alive = (sel) => {
  let t = sel.replace(/"[^"]*"|'[^']*'/g, ""), u;
  while ((u = t.replace(/\([^()]*\)/g, "")) !== t) t = u;
  return [...t.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].every(([, c]) => c.startsWith("is-") || used.has(c));
};
function prune(css) {
  let out = "", i = 0;
  const skip = (j) => { const q = css[j]; for (j++; css[j] !== q; j++) if (css[j] === "\\") j++; return j; };
  while (i < css.length) {
    let j = i, round = 0;
    for (; j < css.length; j++) {
      const c = css[j];
      if (c === '"' || c === "'") j = skip(j); else if (c === "(") round++; else if (c === ")") round--;
      else if (!round && (c === "{" || c === ";")) break;
    }
    if (j >= css.length) return out + css.slice(i);
    if (css[j] === ";") { out += css.slice(i, j + 1); i = j + 1; continue; }
    const head = css.slice(i, j);
    let k = j + 1;
    for (let deep = 1; ; k++) {
      const c = css[k];
      if (k >= css.length) throw new Error("unclosed rule: " + head.slice(0, 80));
      if (c === '"' || c === "'") k = skip(k); else if (c === "{") deep++; else if (c === "}" && !--deep) break;
    }
    const body = css.slice(j + 1, k), h = head.trim();
    if (/^@(media|supports|container|layer)\b/.test(h)) { const inner = prune(body); if (inner.trim()) out += `${head}{${inner}}`; }
    else if (h[0] === "@") out += css.slice(i, k + 1);
    else {
      const parts = [];
      let deep = 0, from = 0;
      for (let n = 0; n <= h.length; n++) {
        const c = h[n];
        if (c === '"' || c === "'") { const q = c; for (n++; h[n] !== q; n++) if (h[n] === "\\") n++; } else if (c === "(" || c === "[") deep++; else if (c === ")" || c === "]") deep--;
        else if (n === h.length || (c === "," && !deep)) { parts.push(h.slice(from, n)); from = n + 1; }
      }
      const keep = parts.filter(alive);
      if (keep.length) out += (head.match(/^\s*/) || [""])[0] + (keep.length === parts.length ? h : keep.map((x) => x.trim()).join(", ")) + ` {${body}}`;
    }
    i = k + 1;
  }
  return out;
}

const stamp = {};
for (const [from, to, js] of [["styles.css", "styles.min.css", false], ["main.js", "main.min.js", true]]) {
  const src = fs.readFileSync(`${root}assets/${from}`, "utf8"), min = js ? strip(src, true) : prune(strip(src, false)) + "\n";
  fs.writeFileSync(`${root}assets/${to}`, min);
  stamp[from.split(".")[0]] = createHash("sha1").update(min).digest("hex").slice(0, 8);
  console.log(`${to}: ${(src.length / 1024).toFixed(0)}K -> ${(min.length / 1024).toFixed(0)}K`);
}
execSync(`node --check "${root}assets/main.min.js"`);
let n = 0;
for (const p of pages) {
  const s = fs.readFileSync(root + p, "utf8");
  const t = s.replace(/assets\/(styles|main)(?:\.min)?\.(css|js)\?v=\w+/g, (_, f, e) => `assets/${f}.min.${e}?v=${stamp[f]}`);
  if (t !== s) { fs.writeFileSync(root + p, t); n++; }
}
console.log(`pages updated: ${n}`);
