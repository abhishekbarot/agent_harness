// Shared engine for Lehar City episodes: map, walking, dialogue, a real Python
// editor, a word list, saving and the test report. An episode calls
// makeGame({...}) and supplies its own map, people, words and stages.
window.makeGame = cfg => {
  const $ = i => document.getElementById(i), wait = ms => new Promise(r => setTimeout(r, ms));
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  document.body.insertAdjacentHTML("afterbegin", `<canvas id="cv" aria-label="Map. Use the Go there button if you prefer not to walk."></canvas>
<div id="hud" hidden><div class="chip" id="goal" aria-live="polite" hidden><small>Your goal</small><span id="goaltx"></span></div><div id="stats" class="chip">Rupees <b id="cash"></b></div></div>
<div id="tools" hidden><button id="skip" hidden>Go there</button><button id="words">Words I know</button><button id="snd" aria-pressed="true">Sound on</button></div>
<div id="term" hidden aria-live="polite"></div>
<section class="sheet" id="dlg" hidden><svg viewBox="0 0 84 84" id="face" aria-hidden="true"></svg><div id="who"></div><p id="say" aria-live="polite"></p><div class="row" id="reply"></div></section>
<section class="sheet" id="work" hidden></section><section class="sheet" id="book" hidden></section><div id="flash" hidden><h2></h2></div>`);
  const cv = $("cv"), g = cv.getContext("2d"), { W, H } = cfg;

  /* ---- saved state ---- */
  const fresh = () => ({ stage: 0, cash: 0, words: [], log: [], runs: {}, hints: {}, errs: {}, drafts: {}, skips: 0, looked: 0, fb: { fun: 0, clear: 0, more: 0, tx: "" }, ...cfg.state?.() });
  let S = fresh();
  const store = () => { try { localStorage.setItem(cfg.key, JSON.stringify(S)); } catch {} };

  /* ---- map ---- */
  const make = (w, h, s, f) => { const c = document.createElement("canvas"); c.width = w * s; c.height = h * s; const x = c.getContext("2d"); x.scale(s, s); f(x); return c; };
  let CITY, DARK; const paint = () => { CITY = make(W, H, 1.5, cfg.paint); DARK = make(W, H, .5, cfg.dark); };
  const solid = (x, y) => x < 14 || x > W - 14 || y < 14 || cfg.water(x, y) || cfg.solids.some(b => x > b[0] - 9 && x < b[0] + b[2] + 9 && y > b[1] - 6 && y < b[1] + b[3] + 9);
  const CS = 25, GW = Math.floor(W / CS), GH = Math.floor(H / CS), FREE = [];
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) { const x = (i + .5) * CS, y = (j + .5) * CS; FREE.push(!solid(x, y) && !solid(x - 9, y) && !solid(x + 9, y) && !solid(x, y - 9) && !solid(x, y + 9)); }
  const NB = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const cell = (x, y) => { let b = -1, d = 1e9; const ci = x / CS | 0, cj = y / CS | 0; for (let j = cj - 2; j <= cj + 2; j++) for (let i = ci - 2; i <= ci + 2; i++) { if (i < 0 || j < 0 || i >= GW || j >= GH || !FREE[j * GW + i]) continue; const q = Math.hypot((i + .5) * CS - x, (j + .5) * CS - y); if (q < d) { d = q; b = j * GW + i; } } return b; };
  const mapTo = (x, y) => { const f = new Int16Array(GW * GH).fill(-1), c = cell(x, y), q = [c]; if (c < 0) return f; f[c] = 0; for (let h = 0; h < q.length; h++) { const k = q[h], i = k % GW, j = k / GW | 0; for (const [a, b] of NB) { const m = i + a, n = j + b, z = n * GW + m; if (m >= 0 && n >= 0 && m < GW && n < GH && FREE[z] && f[z] < 0) { f[z] = f[k] + 1; q.push(z); } } } return f; };
  const clear = (x, y, u, v) => { const l = Math.hypot(u - x, v - y) || 1, n = Math.ceil(l / 8), ox = -(v - y) / l * 13, oy = (u - x) / l * 13; for (let i = 0; i <= n; i++) for (const e of [-1, 0, 1]) if (solid(x + (u - x) * i / n + ox * e, y + (v - y) * i / n + oy * e)) return false; return true; };
  let target = null, field = null;
  // The direction to walk: straight at the goal if the way is clear, else along the streets.
  const heading = () => {
    if (!target) return null; field ??= mapTo(target.x, target.y); let aim = target;
    if (!clear(P.x, P.y, target.x, target.y)) { let k = cell(P.x, P.y); for (let n = 0; n < 16 && k >= 0; n++) { const i = k % GW, j = k / GW | 0; let z = -1; for (const [a, b] of NB) { const m = (j + b) * GW + i + a; if (i + a >= 0 && i + a < GW && j + b >= 0 && j + b < GH && field[m] >= 0 && field[m] < field[k]) { z = m; break; } } if (z < 0) break; const pt = { x: (z % GW + .5) * CS, y: ((z / GW | 0) + .5) * CS }; if (n > 0 && !clear(P.x, P.y, pt.x, pt.y)) break; aim = pt; k = z; } }
    return Math.atan2(aim.y - P.y, aim.x - P.x);
  };

  /* ---- drawing people and robots ---- */
  const P = { x: cfg.start[0], y: cfg.start[1], w: 0 }, pal = { x: P.x - 40, y: P.y, on: true };
  const person = (x, y, c, h, w = 0) => { const s = Math.sin(w) * 3, R = (f, a, b, d, e, r) => { g.fillStyle = f; g.beginPath(); g.roundRect(a, b, d, e, r); g.fill(); }; g.fillStyle = "#0004"; g.beginPath(); g.ellipse(x + 4, y + 4, 11, 5, 0, 0, 7); g.fill(); R("#20303a", x - 6, y - 6 + s * .6, 5, 9, 0); R("#20303a", x + 1, y - 6 - s * .6, 5, 9, 0); R(c, x - 9, y - 22, 18, 18, 6); g.fillStyle = "#0002"; g.fillRect(x + 3, y - 22, 6, 18); g.fillStyle = "#a86b45"; g.beginPath(); g.arc(x, y - 28, 7.5, 0, 7); g.fill(); g.fillStyle = h; g.beginPath(); g.arc(x, y - 30, 7.8, Math.PI, 0); g.fill(); };
  const robot = (b, t) => { const y = b.y - Math.abs(Math.sin(t / 160)) * 2, R = (f, a, c, d, e, r) => { g.fillStyle = f; g.beginPath(); g.roundRect(a, c, d, e, r); g.fill(); }; g.fillStyle = "#0004"; g.beginPath(); g.ellipse(b.x + 4, b.y + 4, 15, 6, 0, 0, 7); g.fill(); g.fillStyle = "#24323a"; g.beginPath(); g.arc(b.x - 9, b.y, 5, 0, 7); g.arc(b.x + 9, b.y, 5, 0, 7); g.fill(); R("#7be0a4", b.x - 15, y - 28, 30, 26, 7); R("#082f3a", b.x - 10, y - 23, 20, 11, 4); R("#fff1d6", b.x - 6, y - 20, 4, 5, 0); R("#fff1d6", b.x + 3, y - 20, 4, 5, 0); R("#24323a", b.x - 1, y - 37, 2, 9, 0); g.fillStyle = "#ffc145"; g.beginPath(); g.arc(b.x, y - 38, 3, 0, 7); g.fill(); };

  /* ---- main loop ---- */
  let vw, vh, sc, dpr, view = { x: P.x - 400, y: P.y - 300 }, last = 0, keys = {}, hold = null, play = false; const api = { cam: null, night: 0 };
  const size = () => { dpr = Math.min(devicePixelRatio || 1, 1.5); vw = innerWidth; vh = innerHeight; cv.width = vw * dpr; cv.height = vh * dpr; sc = Math.max(.95, Math.min(1.7, Math.max(vw / 1050, vh / 760))); }; addEventListener("resize", size); size();
  const panels = ["dlg", "work", "book", "term"], busy = () => !play || panels.some(i => !$(i).hidden);
  const tick = t => {
    const dt = Math.min(.04, (t - last) / 1000 || 0); last = t;
    if (!busy()) {
      let dx = (keys.r ? 1 : 0) - (keys.l ? 1 : 0), dy = (keys.d ? 1 : 0) - (keys.u ? 1 : 0);
      if (hold) { dx = view.x + hold.x / sc - P.x; dy = view.y + hold.y / sc - P.y; if (Math.hypot(dx, dy) < 12) dx = dy = 0; }
      const m = Math.hypot(dx, dy);
      if (m) {
        const v = 215 * dt, px = P.x, py = P.y; dx = dx / m * v; dy = dy / m * v; P.w += dt * 13;
        if (!solid(P.x + dx, P.y)) P.x += dx; if (!solid(P.x, P.y + dy)) P.y += dy;
        if (Math.hypot(P.x - px, P.y - py) < v * .2) for (const e of [1, -1]) { const h = Math.abs(dx) >= Math.abs(dy); if (h ? !solid(P.x + Math.sign(dx) * 4, P.y + 22 * e) && !solid(P.x, P.y + v * e) : !solid(P.x + 22 * e, P.y + Math.sign(dy) * 4) && !solid(P.x + v * e, P.y)) { h ? P.y += v * e : P.x += v * e; break; } }
      }
      const q = Math.hypot(P.x - pal.x, P.y - pal.y); if (q > 46) { pal.x += (P.x - pal.x) * Math.min(1, dt * 2.6); pal.y += (P.y - pal.y) * Math.min(1, dt * 2.6); }
      if (target && Math.hypot(P.x - target.x, P.y - target.y) < 36) arrive();
    }
    const f = api.cam || (play ? P : { x: W / 2 + Math.sin(t / 9000) * 300, y: H * .62 });
    const tx = Math.max(0, Math.min(W - vw / sc, f.x - vw / sc / 2)), ty = Math.max(0, Math.min(H - vh / sc, f.y - vh / sc * (api.cam || !busy() ? .5 : .36))), k = Math.min(1, dt * 6);
    view.x += (tx - view.x) * k; view.y += (ty - view.y) * k;
    g.setTransform(dpr * sc, 0, 0, dpr * sc, -view.x * sc * dpr, -view.y * sc * dpr); g.fillStyle = "#12616f"; g.fillRect(view.x, view.y, vw / sc, vh / sc);
    if (CITY) g.drawImage(CITY, 0, 0, W, H);
    if (target) { const r = 23 + Math.sin(t / 250) * 4, by = target.y - 52 + Math.sin(t / 250) * 5; g.strokeStyle = "#ffc145"; g.lineWidth = 4; g.beginPath(); g.ellipse(target.x, target.y, r, r * .55, 0, 0, 7); g.stroke(); g.fillStyle = "#ffc14544"; g.fill(); g.fillStyle = "#ffc145"; g.beginPath(); g.moveTo(target.x - 9, by); g.lineTo(target.x + 9, by); g.lineTo(target.x, by + 13); g.fill(); }
    cfg.people.forEach(n => person(n[0], n[1], n[2], n[3])); cfg.draw(g, t, api, S);
    if (api.night && DARK) { g.globalAlpha = api.night; g.drawImage(DARK, 0, 0, W, H); g.globalAlpha = 1; }
    if (play) { if (pal.on) robot(pal, t); person(P.x, P.y, "#fff1d6", "#1f1511", P.w); }
    if (target && !busy() && Math.hypot(target.x - P.x, target.y - P.y) > 90) { const a = heading(); g.save(); g.translate(P.x + Math.cos(a) * 54, P.y - 12 + Math.sin(a) * 54); g.rotate(a); g.fillStyle = "#ffc145"; g.strokeStyle = "#082f3a"; g.lineWidth = 3; g.beginPath(); g.moveTo(15, 0); g.lineTo(-8, -10); g.lineTo(-3, 0); g.lineTo(-8, 10); g.closePath(); g.stroke(); g.fill(); g.restore(); }
    requestAnimationFrame(tick);
  };
  const K = { ArrowUp: "u", KeyW: "u", ArrowDown: "d", KeyS: "d", ArrowLeft: "l", KeyA: "l", ArrowRight: "r", KeyD: "r" };
  addEventListener("keydown", e => { if (/INPUT|TEXTAREA/.test(e.target.tagName) || !K[e.code]) return; keys[K[e.code]] = 1; if (!busy()) e.preventDefault(); });
  addEventListener("keyup", e => { if (K[e.code]) keys[K[e.code]] = 0; }); addEventListener("blur", () => { keys = {}; hold = null; });
  cv.onpointerdown = e => { hold = { x: e.clientX, y: e.clientY }; cv.setPointerCapture(e.pointerId); }; cv.onpointermove = e => { if (hold) hold = { x: e.clientX, y: e.clientY }; }; cv.onpointerup = cv.onpointercancel = () => hold = null;

  /* ---- sound ---- */
  let ac, snd = true; const beep = (fs, d = .09, ty = "triangle") => { if (snd && ac) fs.forEach((f, i) => { const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + i * d; o.type = ty; o.frequency.value = f; v.gain.setValueAtTime(.07, t); v.gain.exponentialRampToValueAtTime(.001, t + d * 1.7); o.connect(v).connect(ac.destination); o.start(t); o.stop(t + d * 1.8); }); };
  const GOOD = [523, 659, 784, 1047], BAD = [220, 175];
  $("snd").onclick = () => { snd = !snd; $("snd").textContent = snd ? "Sound on" : "Sound off"; $("snd").setAttribute("aria-pressed", snd); };

  /* ---- dialogue, goals, words ---- */
  const refresh = () => { const q = panels.some(i => !$(i).hidden); $("tools").hidden = !play || q; $("skip").hidden = !target; $("hud").classList.toggle("away", !$("work").hidden || !$("book").hidden); $("cash").textContent = S.cash; $("words").textContent = `Words I know (${S.words.length})`; };
  const show = (id, on = true) => { $(id).hidden = !on; refresh(); };
  const face = w => { const f = cfg.faces[w]; $("face").innerHTML = !f ? `<rect width="84" height="84" fill="#1b6470"/><path d="M42 20v-8" stroke="#ffc145" stroke-width="4"/><circle cx="42" cy="11" r="5" fill="#ffc145"/><rect x="16" y="22" width="52" height="46" rx="11" fill="#7be0a4"/><rect x="24" y="32" width="36" height="19" rx="6" fill="#082f3a"/><rect x="31" y="37" width="7" height="9" fill="#fff1d6"/><rect x="46" y="37" width="7" height="9" fill="#fff1d6"/>` : `<rect width="84" height="84" fill="${f[2] || "#ff9d6b"}"/><circle cx="64" cy="22" r="13" fill="#ffc145"/><path d="M10 84q4-26 32-26t32 26z" fill="${f[0]}"/><rect x="35" y="48" width="14" height="16" fill="#8f5836"/><circle cx="42" cy="38" r="18" fill="#a86b45"/><path d="M23 38q-2-22 19-22t19 22q-6-11-19-11t-19 11z" fill="${f[1]}"/><circle cx="35" cy="39" r="2.4"/><circle cx="49" cy="39" r="2.4"/><path d="M36 47q6 4 12 0" stroke="#5a2f1a" stroke-width="2" fill="none"/>${f[3] ? '<path d="M22 28h40l6 5H22zM27 16h30v12H27z" fill="#fff1d6"/><path d="M27 25h30v4H27z" fill="#082f3a"/>' : ""}`; };
  const speak = async (who, l, opts) => { face(who); $("who").textContent = who; $("say").textContent = l; $("reply").innerHTML = opts.map((o, i) => `<button class="${i ? "alt" : ""}" data-i="${i}">${esc(o)}</button>`).join(""); show("dlg"); beep([who == "Dabba" ? 880 : 480], .05, "square"); $("reply").firstChild.focus({ preventScroll: true }); return new Promise(r => $("reply").querySelectorAll("button").forEach(b => b.onclick = () => r(+b.dataset.i))); };
  const say = async (who, ...ls) => { for (const l of ls) await speak(who, l, ["Next"]); show("dlg", false); };
  const ask = async (who, l, opts) => { const i = await speak(who, l, opts); show("dlg", false); return i; };
  const flash = async (tx, ms = 1500) => { $("flash").firstChild.textContent = tx; $("flash").hidden = false; await wait(ms); $("flash").hidden = true; };
  const goal = t => { $("goaltx").textContent = t; $("goal").hidden = !t; };
  let arrive = () => {};
  const goTo = (x, y, t) => new Promise(r => { goal(t); target = { x, y }; field = null; arrive = () => { target = null; arrive = () => {}; beep([660, 880]); keys = {}; hold = null; refresh(); r(); }; refresh(); });
  $("skip").onclick = () => { if (target) { S.skips++; P.x = target.x; P.y = target.y; pal.x = P.x - 40; pal.y = P.y; arrive(); } };
  const learn = (...w) => { w.forEach(x => S.words.includes(x) || S.words.push(x)); refresh(); };
  $("words").onclick = () => { S.looked++; $("book").innerHTML = `<h2>Words I know</h2><dl>${S.words.map(w => `<dt>${w}</dt><dd>${cfg.words[w]}</dd>`).join("") || "<dd>Nothing yet. Words appear here as you meet them.</dd>"}</dl><button id="shutb">Back to the city</button>`; show("book"); $("shutb").onclick = () => show("book", false); $("shutb").focus({ preventScroll: true }); };
  const pay = n => { S.cash += n; refresh(); };
  const term = (t, c = "") => { const p = document.createElement("p"); p.className = c; p.textContent = t; $("term").append(p); show("term"); while ($("term").children.length > 4) $("term").firstChild.remove(); };
  const endTerm = () => { $("term").textContent = ""; show("term", false); api.cam = null; };

  /* ---- Python: Skulpt, a small Python that runs in the page ---- */
  const CDN = "https://cdn.jsdelivr.net/npm/skulpt@1.2.0/dist/"; let pyReady;
  const script = f => new Promise((ok, no) => { const s = document.createElement("script"); s.src = CDN + f; s.onload = ok; s.onerror = () => { s.remove(); no(new Error("load")); }; document.head.append(s); });
  // Skulpt runs its output with eval. Where the host blocks eval, use an inline script instead.
  const allowRun = () => { try { (0, eval)("1"); } catch { Sk.global = { eval: code => { const s = document.createElement("script"); s.textContent = code.replace(/([\w$]+);\s*$/, "window.__ran = $1;"); document.head.append(s); s.remove(); return window.__ran; } }; } };
  const loadPython = () => pyReady ??= script("skulpt.min.js").then(() => script("skulpt-stdlib.js")).then(allowRun).catch(e => { pyReady = null; throw e; });
  const clean = c => c.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\u00a0/g, " ").replace(/\t/g, "    ");
  // Runs code. With `probe`, a Python list expression, also returns its values.
  const python = async (code, probe) => {
    let out = ""; Sk.configure({ output: t => { if (out.length < 4000) out += t; }, read: f => { if (!Sk.builtinFiles?.files[f]) throw "missing " + f; return Sk.builtinFiles.files[f]; }, __future__: Sk.python3, execLimit: 1500 });
    try { const m = await Sk.misceval.asyncToPromise(() => Sk.importMainWithBody("<stdin>", false, clean(code) + (probe ? `\nchk_ = ${probe}\n` : "\n"), true)); return { out, val: probe ? Sk.ffi.remapToJs(m.$d.chk_) : null }; }
    catch (e) { return { out, err: { type: e.tp$name || "Error", text: String(e).replace(/\.?\s*on line \d+$/, ""), line: e.traceback?.[0]?.lineno } }; }
  };
  const explain = (e, code) => {
    const src = clean(code).split("\n"), ln = src[(e.line || 1) - 1] || "", name = (e.text.match(/name '([^']+)'/) || [])[1];
    if (e.type == "SyntaxError") {
      const odd = (ln.match(/"/g) || []).length % 2 || (ln.match(/'/g) || []).length % 2, open = (ln.match(/\(/g) || []).length - (ln.match(/\)/g) || []).length;
      if (/unindent|indent/.test(e.text)) return "The spaces at the start of this line don't match the lines around it.";
      if (odd) return "A quote mark is missing. Text needs one at each end.";
      if (open > 0) return "A closing bracket ) is missing."; if (open < 0) return "There is one closing bracket too many.";
      if (/^\s*(def|if|for|while|else|elif)\b/.test(ln) && !/:\s*(#.*)?$/.test(ln)) return "This line needs a colon : at the end.";
      const prev = src.slice(0, e.line - 1).filter(l => l.trim()).at(-1) || ""; if (/:\s*$/.test(prev) && ln.search(/\S/) <= prev.search(/\S/)) return "This line belongs inside the one above, so it needs 4 spaces in front.";
      if (/^\s*(print|return)\s+["']/.test(ln) && /print/.test(ln)) return "print needs brackets around the text."; if (/\bif\b[^=<>!]*[^=<>!]=[^=]/.test(ln)) return "To compare two things, use two equals signs: ==";
      return "Python couldn't read this line. If it contains ordinary words to show, they need quote marks around them.";
    }
    if (e.type == "NameError") return `Python has never heard of ${esc(name || "that name")}. Check the spelling, or put quotes around it if it is meant to be text.`;
    if (e.type == "TypeError" && /concatenate|unsupported/.test(e.text)) return "You mixed text and a number. \"5\" in quotes is text, and 5 without quotes is a number.";
    if (e.type == "TypeError" && /argument/.test(e.text)) return "The function was given the wrong number of values. Check what is inside its brackets.";
    if (e.type == "TimeLimitError") return "This code never finishes, so I stopped it."; if (e.type == "IndentationError") return "Check the spaces at the start of this line.";
    return "Something went wrong while this line was running.";
  };
  /* An editor. o: id, title, ask, start, hints[], check(code) -> {tests:[[label,ok,note]], msg, after}, giveUp */
  const edit = o => new Promise(done => {
    const w = $("work"); let hint = -1; goal(o.title); S.drafts[o.id] ??= o.start;
    w.innerHTML = `<h2>${o.title}</h2><div>${o.ask}</div><div class="ed"><pre aria-hidden="true"></pre><textarea id="code" aria-label="Your Python code" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" wrap="off"></textarea></div>
<div class="pad" role="group" aria-label="Insert a symbol">${(o.pad || ['"', "(", ")", "=", "*", "+", ":"]).map(c => `<button data-c="${esc(c)}">${esc(c)}</button>`).join("")}<button data-c="    ">4 spaces</button></div>
<div class="row"><button id="run">Run</button>${o.hints ? '<button class="alt" id="hint">Hint</button>' : ""}<button class="alt" id="reset">Undo my changes</button>${o.giveUp ? `<button class="alt" id="give">${o.giveUp}</button>` : ""}</div><div id="res" aria-live="polite"></div>`;
    const ta = $("code"), pre = w.querySelector(".ed pre"), sync = err => { const n = ta.value.split("\n").length; ta.rows = Math.max(n, 2); pre.innerHTML = Array.from({ length: Math.max(n, 2) }, (_, i) => i + 1 == err ? `<span class="err">${i + 1}</span>` : i + 1).join("\n"); S.drafts[o.id] = ta.value; };
    const put = t => { ta.focus({ preventScroll: true }); ta.setRangeText(t, ta.selectionStart, ta.selectionEnd, "end"); sync(); };
    const tell = h => { $("res").innerHTML = h; $("res").scrollIntoView({ block: "nearest" }); };
    ta.value = S.drafts[o.id]; ta.oninput = () => { sync(); store(); };
    ta.onkeydown = e => { if (e.key == "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $("run").click(); } else if (e.key == "Enter") { e.preventDefault(); const l = ta.value.slice(0, ta.selectionStart).split("\n").at(-1); put("\n" + l.match(/^ */)[0] + (/:\s*$/.test(l) ? "    " : "")); } };
    w.querySelectorAll("[data-c]").forEach(b => { b.onpointerdown = e => e.preventDefault(); b.onclick = () => put(b.dataset.c); });
    $("reset").onclick = () => { ta.value = o.start; sync(); tell(""); };
    if (o.hints) $("hint").onclick = () => { hint = Math.min(hint + 1, o.hints.length - 1); S.hints[o.id] = (S.hints[o.id] || 0) + 1; tell(`<div class="msg">${o.hints[hint]}</div>`); };
    if (o.giveUp) $("give").onclick = () => { show("work", false); done(null); };
    $("run").onclick = async () => {
      $("run").disabled = true; const code = ta.value; S.runs[o.id] = (S.runs[o.id] || 0) + 1; tell(pyReady ? "" : '<p class="msg">Fetching Python, about 0.2 MB. This happens once.</p>');
      try { await loadPython(); } catch { tell('<p class="msg bad">Python could not be downloaded. Check your connection, then press Run again. Your code is safe.</p>'); $("run").disabled = false; return; }
      const r = await python(code); let h = r.out ? `<div class="msg">Your program said:<pre class="out">${esc(r.out)}</pre></div>` : "";
      if (r.err) { S.errs[r.err.type] = (S.errs[r.err.type] || 0) + 1; sync(r.err.line); beep(BAD, .14); tell(h + `<div class="msg bad"><b>Line ${r.err.line || "?"}:</b> ${explain(r.err, code)}<pre class="out">${esc(r.err.type)}: ${esc(r.err.text.replace(/^\w+: /, ""))}</pre></div>`); $("run").disabled = false; store(); return; }
      sync(); const c = await o.check(code, r), ok = c.tests.every(t => t[1]);
      if (c.scene) { show("work", false); await c.scene(ok); endTerm(); show("work"); }
      h += `<div class="msg"><ul class="tests">${c.tests.map(t => `<li class="${t[1] ? "good" : "bad"}">${t[1] ? "Pass" : "Fail"}: ${t[0]}${t[1] || !t[2] ? "" : ". " + t[2]}</li>`).join("")}</ul>${!ok && c.msg ? `<p>${c.msg}</p>` : ""}${ok ? `<p>${c.good || "All tests pass."}</p>` : ""}</div>`;
      beep(ok ? GOOD : BAD, ok ? .09 : .14); if (ok) h += '<div class="row"><button id="on">Continue</button></div>'; tell(h); $("run").disabled = false; store();
      if (ok) { $("on").focus({ preventScroll: true }); $("on").onclick = () => { show("work", false); done(code); }; }
    };
    sync(); show("work"); w.scrollTop = 0; if (matchMedia("(pointer:fine)").matches) ta.focus({ preventScroll: true });
  });

  /* ---- running the story ---- */
  const G = Object.assign(api, { $, esc, wait, say, ask, goTo, goal, flash, learn, pay, term, endTerm, edit, python, loadPython, show, beep, GOOD, BAD, P, pal, store, heading, busy });
  // Live views: Object.assign would copy these once and go stale.
  Object.defineProperties(G, { S: { get: () => S }, target: { get: () => target } });
  const report = () => [`Lehar City ${cfg.name}, test report`, `Total time: about ${Math.max(1, Math.round(S.log.reduce((a, b) => a + b.s, 0) / 60))} min`, ...S.log.map(l => `- ${l.n}: ${l.s}s`), "Runs: " + (Object.entries(S.runs).map(e => e.join(" ")).join(", ") || "none"), "Hints: " + (Object.entries(S.hints).map(e => e.join(" ")).join(", ") || "none"), "Errors met: " + (Object.entries(S.errs).map(e => e.join(" ")).join(", ") || "none"), `Used Go there: ${S.skips}. Opened word list: ${S.looked}`, ...(cfg.report?.(S) || []), `Fun ${S.fb.fun || "-"}/5, clear ${S.fb.clear || "-"}/5, wants more ${S.fb.more || "-"}/5`, `Comments: ${S.fb.tx || "none"}`].join("\n");
  G.finish = top => {
    const w = $("work"), F = S.fb; w.innerHTML = top + `<h2 style="margin-top:22px">Now be honest with us</h2>${[["fun", "How much fun was it?"], ["clear", "How clear were the explanations?"], ["more", "How much do you want to play the next episode?"]].map(q => `<fieldset><legend>${q[1]} 1 is not at all, 5 is a lot.</legend><div class="five">${[1, 2, 3, 4, 5].map(n => `<button data-q="${q[0]}" data-n="${n}" aria-pressed="${F[q[0]] == n}">${n}</button>`).join("")}</div></fieldset>`).join("")}
<p style="margin-top:14px"><label for="fbtx">Where were you bored, lost or annoyed?</label><textarea class="plain" id="fbtx" rows="3"></textarea></p><div class="row"><button id="copy">Copy my test report</button><button class="alt" id="again">Play again</button></div><p id="cpm" aria-live="polite">The report shows time, runs, hints and errors. It doesn't include your code. Paste it into the chat with Claude.</p><textarea class="plain" id="rep" rows="8" readonly hidden aria-label="Your test report"></textarea>`;
    show("work"); w.scrollTop = 0; $("fbtx").value = F.tx; $("fbtx").oninput = e => { F.tx = e.target.value; store(); };
    w.querySelectorAll("[data-q]").forEach(b => b.onclick = () => { F[b.dataset.q] = +b.dataset.n; w.querySelectorAll(`[data-q=${b.dataset.q}]`).forEach(x => x.setAttribute("aria-pressed", x == b)); store(); });
    $("copy").onclick = async () => { $("rep").value = report(); $("rep").hidden = false; try { await navigator.clipboard.writeText($("rep").value); $("cpm").textContent = "Copied. Paste it into the chat with Claude."; } catch { $("rep").select(); $("cpm").textContent = "Copying was blocked. Select the text below and copy it."; } };
    $("again").onclick = () => { S = fresh(); store(); show("work", false); api.night = 0; cfg.reset(G); main(); };
    return new Promise(() => {});
  };
  let runId = 0;
  const main = async () => { const id = ++runId; play = true; $("title").hidden = true; $("hud").hidden = false; refresh(); while (S.stage < cfg.stages.length) { const st = cfg.stages[S.stage], t = performance.now(); store(); const jump = await st.f(G); if (id != runId) return; S.log.push({ n: st.n, s: Math.round((performance.now() - t) / 1000) }); S.stage = jump ?? S.stage + 1; } };
  const place = () => { const a = cfg.stages[S.stage]?.at || cfg.start; P.x = a[0]; P.y = a[1]; pal.x = P.x - 40; pal.y = P.y; cfg.restore?.(G); };
  const sound = () => { try { ac ??= new AudioContext; } catch {} };
  $("start").onclick = () => { sound(); S = fresh(); main(); }; $("resume").onclick = () => { sound(); place(); main(); };
  const boot = d => { try { const o = d?.S || JSON.parse(localStorage.getItem(cfg.key) || "null"); if (o && o.stage >= 0) S = { ...fresh(), ...o }; } catch {} if (S.stage > 0) { $("resume").hidden = false; $("start").textContent = "Start again"; $("start").className = "alt"; } if (d?.S && d.on) { place(); main(); } };
  paint(); document.fonts?.load("16px Bungee").then(paint).catch(() => {});
  const hot = window.claude?.hot; hot?.snapshot?.(() => ({ S, on: play })); hot?.ready ? hot.ready(boot) : boot(hot?.data);
  requestAnimationFrame(tick); return window.__g = G;
};
