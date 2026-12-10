import { firebaseConfig } from "./firebase-config.js";
import { tagTotals, topExpenses, monthSeries, monthDiff, buildCsv, renderTrend } from "./extras.js";

const FB = "https://www.gstatic.com/firebasejs/10.12.2/";

const $ = (id) => document.getElementById(id);
const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const rp = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("id-ID");
const money = (n) => rp.format(n).replace(/\s/g, " ");
const pad = (n) => String(n).padStart(2, "0");
const todayStr = () => { const d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
const newId = () => "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
let toastTimer = null;
function toast(t, ms) { const n = $("toast"); n.textContent = t; n.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { n.hidden = true; }, ms || 2800); }

function fatal(msg) {
  const b = $("boot");
  if (!b) return;
  b.hidden = false;
  $("bootmsg").textContent = msg;
}

const configured = firebaseConfig.apiKey && !String(firebaseConfig.apiKey).startsWith("ISI");
if (!configured) {
  $("boot").hidden = true;
  $("setup").hidden = false;
} else {
  start().catch((err) => {
    console.error(err);
    fatal("Aplikasi gagal dimuat: " + (err && err.message ? err.message : err));
  });
}

async function start() {
  const [appM, authM, fsM] = await Promise.all([
    import(FB + "firebase-app.js"),
    import(FB + "firebase-auth.js"),
    import(FB + "firebase-firestore.js")
  ]);
  const { initializeApp } = appM;
  const {
    getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup,
    createUserWithEmailAndPassword, signInWithEmailAndPassword, sendPasswordResetEmail, signOut
  } = authM;
  const { getFirestore, collection, doc, setDoc, deleteDoc, onSnapshot } = fsM;

  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  const db = getFirestore(app);

  const now = new Date();
  const view = { y: now.getFullYear(), m: now.getMonth() + 1, filter: "all", scope: "month" };
  try { if (localStorage.getItem("inout.scope") === "all") view.scope = "all"; } catch (e) {}
  let formType = "out", tx = [], loaded = false, uid = null, unsubs = [], armed = null, mode = "login";
  let editingId = null, budget = undefined, budgetEditing = false, budgetDelArmed = false;
  const MAIN = "main";
  let wallets = [], formWallet = MAIN, query = "", wsig = "", modalRender = null, modalFocus = null, resizeRaf = 0;

  /* ---------- login ---------- */
  const AUTH_ERR = {
    "auth/invalid-email": "Format email tidak valid.",
    "auth/missing-password": "Isi kata sandi.",
    "auth/user-not-found": "Email atau kata sandi salah.",
    "auth/wrong-password": "Email atau kata sandi salah.",
    "auth/invalid-credential": "Email atau kata sandi salah.",
    "auth/email-already-in-use": "Email ini sudah terdaftar. Coba masuk.",
    "auth/weak-password": "Kata sandi terlalu lemah. Pakai minimal 6 karakter.",
    "auth/too-many-requests": "Terlalu banyak percobaan. Tunggu beberapa menit lalu coba lagi.",
    "auth/network-request-failed": "Tidak ada koneksi internet.",
    "auth/popup-blocked": "Pop-up diblokir browser. Izinkan pop-up lalu coba lagi.",
    "auth/unauthorized-domain": "Domain ini belum diizinkan di Firebase (Authentication > Settings > Authorized domains).",
    "auth/operation-not-allowed": "Metode login ini belum diaktifkan di Firebase Console."
  };
  function authMsg(t, ok) { const m = $("authmsg"); m.textContent = t || ""; m.className = "authmsg" + (ok ? " ok" : ""); }
  function setMode(m) {
    mode = m;
    document.querySelectorAll("[data-mode]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.mode === m ? "true" : "false"));
    $("authtitle").textContent = m === "login" ? "Masuk ke akunmu" : "Buat akun baru";
    $("authsubmit").textContent = m === "login" ? "Masuk" : "Daftar";
    $("pass").autocomplete = m === "login" ? "current-password" : "new-password";
    $("forgot").hidden = m !== "login";
    authMsg("");
  }
  document.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));

  $("authform").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("email").value.trim(), pass = $("pass").value;
    if (!email) { authMsg("Isi email."); $("email").focus(); return; }
    if (!pass) { authMsg("Isi kata sandi."); $("pass").focus(); return; }
    if (mode === "signup" && pass.length < 6) { authMsg("Kata sandi minimal 6 karakter."); return; }
    const btn = $("authsubmit"); btn.disabled = true; authMsg("");
    try {
      if (mode === "login") await signInWithEmailAndPassword(auth, email, pass);
      else await createUserWithEmailAndPassword(auth, email, pass);
    } catch (err) {
      authMsg(AUTH_ERR[err.code] || "Gagal masuk. Coba lagi.");
    }
    btn.disabled = false;
  });

  $("google").addEventListener("click", async () => {
    authMsg("");
    try { await signInWithPopup(auth, new GoogleAuthProvider()); }
    catch (err) {
      if (err.code === "auth/popup-closed-by-user" || err.code === "auth/cancelled-popup-request") return;
      authMsg(AUTH_ERR[err.code] || "Login Google gagal. Coba lagi.");
    }
  });

  $("forgot").addEventListener("click", async () => {
    const email = $("email").value.trim();
    if (!email) { authMsg("Isi email dulu, lalu klik Lupa kata sandi."); $("email").focus(); return; }
    try { await sendPasswordResetEmail(auth, email); } catch (err) {
      if (err.code === "auth/invalid-email" || err.code === "auth/network-request-failed") { authMsg(AUTH_ERR[err.code]); return; }
    }
    authMsg("Jika email terdaftar, tautan untuk mengatur ulang kata sandi sudah dikirim.", true);
  });

  $("logout").addEventListener("click", () => signOut(auth));

  onAuthStateChanged(auth, (user) => {
    $("boot").hidden = true;
    unsubs.forEach((f) => f()); unsubs = [];
    if (user) {
      uid = user.uid; tx = []; loaded = false; budget = undefined; budgetEditing = false; editingId = null;
      wallets = []; formWallet = MAIN; query = ""; $("q").value = "";
      $("who").textContent = user.email || user.displayName || "Akunku";
      $("auth").hidden = true; $("app").hidden = false;
      resetForm();
      render();
      unsubs.push(onSnapshot(collection(db, "users", uid, "transactions"), (snap) => {
        tx = snap.docs.map((d) => d.data()); loaded = true; render();
      }, () => {
        loaded = true; render(); toast("Data tidak bisa dimuat. Periksa aturan Firestore.");
      }));
      unsubs.push(onSnapshot(doc(db, "users", uid, "settings", "budget"), (snap) => {
        const d = snap.exists() ? snap.data() : null;
        budget = d && typeof d.amount === "number" && d.amount > 0 ? d.amount : null;
        render();
      }, () => {
        budget = null; render();
        toast("Anggaran belum bisa dimuat. Perbarui aturan Firestore (lihat README).", 5000);
      }));
      unsubs.push(onSnapshot(collection(db, "users", uid, "wallets"), (snap) => {
        wallets = snap.docs.map((d) => d.data()).filter((w) => w && typeof w.name === "string");
        render();
      }, () => {
        wallets = []; render();
        toast("Dompet belum bisa dimuat. Perbarui aturan Firestore (lihat README).", 5000);
      }));
    } else {
      uid = null; tx = []; loaded = false; budget = undefined; wallets = []; query = "";
      closeModal();
      $("app").hidden = true; $("auth").hidden = false;
      $("pass").value = "";
    }
  });

  /* ---------- data ---------- */
  async function saveTx(t) {
    try { await setDoc(doc(db, "users", uid, "transactions", t.id), t); return true; }
    catch (e) { toast("Gagal menyimpan. Coba lagi."); return false; }
  }
  async function removeTx(id) {
    try { await deleteDoc(doc(db, "users", uid, "transactions", id)); }
    catch (e) { toast("Gagal menghapus. Coba lagi."); }
  }

  /* ---------- tampilan ---------- */
  const valid = (t) => t && (t.type === "in" || t.type === "out") && typeof t.amount === "number" && isFinite(t.amount) && typeof t.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t.date);
  const ymKey = () => view.y + "-" + pad(view.m);

  function render() {
    const monthly = view.scope === "month";
    $("mlabel").textContent = MONTHS[view.m - 1] + " " + view.y;
    $("mnav").hidden = !monthly;
    document.querySelectorAll("[data-scope]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.scope === view.scope ? "true" : "false"));
    $("blabel").textContent = monthly ? "Saldo bulan ini" : "Saldo semua waktu";
    const all = tx.filter(valid), key = ymKey();
    const month = all.filter((t) => t.date.slice(0, 7) === key);
    const scoped = monthly ? month : all;
    const period = monthly ? "bulan ini" : "sepanjang waktu";
    let tin = 0, tout = 0, tall = 0;
    scoped.forEach((t) => { if (t.type === "in") tin += t.amount; else tout += t.amount; });
    all.forEach((t) => { tall += t.type === "in" ? t.amount : -t.amount; });
    const totalInitial = walletList().reduce((s, w) => s + (w.initial || 0), 0);
    const tallAll = tall + totalInitial;
    const bal = monthly ? tin - tout : tin - tout + totalInitial, b = $("bal");
    b.textContent = (bal < 0 ? "−" : "") + money(Math.abs(bal));
    b.className = "v" + (bal < 0 ? " neg" : "");
    $("vin").textContent = money(tin); $("vout").textContent = money(tout);
    if (!all.length) $("all").textContent = totalInitial ? "Saldo awal dompet: " + money(totalInitial) : "";
    else if (monthly) $("all").textContent = "Saldo semua waktu: " + (tallAll < 0 ? "−" : "") + money(Math.abs(tallAll));
    else {
      const first = all.reduce((a, t) => (t.date < a ? t.date : a), all[0].date).split("-");
      $("all").textContent = all.length + " transaksi sejak " + MONTHS[+first[1] - 1] + " " + first[0] + (totalInitial ? ", termasuk saldo awal " + money(totalInitial) : "");
    }
    $("rbar").style.width = (tin > 0 ? Math.min(100, Math.round(tout / tin * 100)) : (tout > 0 ? 100 : 0)) + "%";
    const rt = $("rtxt");
    if (tin > 0) rt.textContent = tout > tin ? "Pengeluaran melebihi pemasukan " + period + "." : "Terpakai " + Math.round(tout / tin * 100) + "% dari pemasukan.";
    else if (tout > 0) rt.textContent = "Belum ada pemasukan " + period + ".";
    else rt.textContent = "Belum ada transaksi " + period + ".";
    renderBudget(monthly, tout);
    renderWallets();
    fillWalletSelect();
    renderList(all, scoped);
    renderTrendCard();
    renderInsight(scoped, monthly);
    $("samplebar").hidden = !all.some((t) => t.sample);
  }

  /* ---------- anggaran ---------- */
  const monthSpent = (key) => tx.filter((t) => valid(t) && t.type === "out" && t.date.slice(0, 7) === key).reduce((s, t) => s + t.amount, 0);

  function renderBudget(monthly, spent) {
    const card = $("budgetcard");
    card.hidden = !monthly || !loaded || budget === undefined;
    if (card.hidden) return;
    $("bedit").textContent = budget ? "Ubah" : "Tetapkan";
    $("bedit").hidden = budgetEditing;
    $("bform").hidden = !budgetEditing;
    $("bdel").hidden = !budget;
    const v = $("bview"); v.hidden = budgetEditing; v.textContent = "";
    if (budgetEditing) return;
    if (!budget) {
      v.appendChild(el("p", "muted", "Belum ada anggaran. Tetapkan batas pengeluaran bulanan supaya kamu tahu berapa sisa uangmu."));
      return;
    }
    const pct = spent / budget;
    const state = pct > 1 ? "over" : pct >= 0.8 ? "warn" : "ok";
    const label = { ok: "Aman", warn: "Hampir habis", over: "Terlampaui" }[state];
    const top = el("div", "bnum");
    const left = el("span", null, "Terpakai "); left.appendChild(el("b", null, money(spent)));
    top.appendChild(left); top.appendChild(el("span", "pill " + state, label));
    v.appendChild(top);
    const bar = el("div", "bbar " + state);
    bar.setAttribute("role", "progressbar"); bar.setAttribute("aria-label", "Anggaran terpakai");
    bar.setAttribute("aria-valuemin", "0"); bar.setAttribute("aria-valuemax", "100"); bar.setAttribute("aria-valuenow", String(Math.min(100, Math.round(pct * 100))));
    const fill = document.createElement("i"); fill.style.width = Math.min(100, pct * 100) + "%"; bar.appendChild(fill);
    v.appendChild(bar);
    const meta = el("div", "bmeta");
    meta.appendChild(el("span", null, "dari " + money(budget) + " · " + Math.round(pct * 100) + "%"));
    const rest = el("span"); rest.appendChild(document.createTextNode(state === "over" ? "Melebihi " : "Sisa "));
    rest.appendChild(el("b", null, money(Math.abs(budget - spent)))); meta.appendChild(rest);
    v.appendChild(meta);
    const today = new Date();
    if (view.y === today.getFullYear() && view.m === today.getMonth() + 1 && budget > spent) {
      const dim = new Date(view.y, view.m, 0).getDate(), left2 = dim - today.getDate() + 1;
      v.appendChild(el("p", "bhint", "Batas aman " + money(Math.floor((budget - spent) / left2)) + " per hari untuk " + left2 + " hari ke depan."));
    }
  }
  $("bamt").addEventListener("input", function () { const n = parseAmt(this.value); this.value = n ? num.format(n) : ""; });
  $("bedit").addEventListener("click", () => {
    budgetEditing = true; budgetDelArmed = false; $("bdel").textContent = "Hapus anggaran";
    $("bamt").value = budget ? num.format(budget) : ""; $("berr").textContent = "";
    render(); $("bamt").focus();
  });
  $("bcancel").addEventListener("click", () => { budgetEditing = false; render(); });
  $("bform").addEventListener("submit", async (e) => {
    e.preventDefault();
    const amount = parseAmt($("bamt").value);
    if (!amount) { $("berr").textContent = "Isi batas anggaran lebih dari nol."; $("bamt").focus(); return; }
    try { await setDoc(doc(db, "users", uid, "settings", "budget"), { amount, updatedAt: Date.now() }); }
    catch (err) { $("berr").textContent = "Gagal menyimpan. Pastikan aturan Firestore sudah diperbarui (lihat README)."; return; }
    budget = amount; budgetEditing = false; render(); toast("Anggaran disimpan");
  });
  $("bdel").addEventListener("click", async () => {
    if (!budgetDelArmed) {
      budgetDelArmed = true; $("bdel").textContent = "Yakin hapus?";
      setTimeout(() => { budgetDelArmed = false; $("bdel").textContent = "Hapus anggaran"; }, 3000);
      return;
    }
    budgetDelArmed = false;
    try { await deleteDoc(doc(db, "users", uid, "settings", "budget")); }
    catch (err) { $("berr").textContent = "Gagal menghapus. Coba lagi."; return; }
    budget = null; budgetEditing = false; render(); toast("Anggaran dihapus");
  });

  function budgetNudge(date, amount, before) {
    if (!budget) return null;
    const after = before + amount;
    const month = MONTHS[+date.slice(5, 7) - 1];
    if (before <= budget && after > budget) return "Pengeluaran tercatat. Anggaran " + month + " terlampaui.";
    if (before < budget * 0.8 && after >= budget * 0.8 && after <= budget) return "Pengeluaran tercatat. Anggaran " + month + " sudah " + Math.round(after / budget * 100) + "% terpakai.";
    return null;
  }

  /* ---------- dompet ---------- */
  function walletList() {
    const arr = wallets.filter((w) => w && typeof w.name === "string").slice().sort((a, b) => (a.ts || 0) - (b.ts || 0));
    const main = arr.find((w) => w.id === MAIN);
    return [main || { id: MAIN, name: "Dompet utama", initial: 0 }].concat(arr.filter((w) => w.id !== MAIN));
  }
  const txWallet = (t) => t.wallet || MAIN;
  function walletName(id) { const l = walletList(); return (l.find((w) => w.id === (id || MAIN)) || l[0]).name; }
  function balanceMap() {
    const m = new Map();
    walletList().forEach((w) => m.set(w.id, w.initial || 0));
    tx.filter(valid).forEach((t) => { const id = m.has(txWallet(t)) ? txWallet(t) : MAIN; m.set(id, m.get(id) + (t.type === "in" ? t.amount : -t.amount)); });
    return m;
  }
  const signed = (n) => (n < 0 ? "−" : "") + money(Math.abs(n));

  function renderWallets() {
    const card = $("walletcard");
    card.hidden = !loaded;
    if (!loaded) return;
    const v = $("wview"); v.textContent = "";
    const list = walletList(), bal = balanceMap();
    if (list.length === 1 && !(list[0].initial > 0)) {
      $("wmanage").textContent = "Atur";
      v.appendChild(el("p", "muted", "Tambahkan dompet (tunai, rekening, e-wallet) dan saldo awal supaya saldo di sini cocok dengan uang aslimu."));
      return;
    }
    $("wmanage").textContent = "Kelola";
    v.appendChild(el("p", "hint", "Saldo saat ini, semua waktu"));
    let total = 0;
    list.forEach((w) => {
      const b = bal.get(w.id) || 0; total += b;
      const r = el("div", "wrow"); r.appendChild(el("span", "n", w.name)); r.appendChild(el("span", "v", signed(b))); v.appendChild(r);
    });
    if (list.length > 1) { const r = el("div", "wrow total"); r.appendChild(el("span", "n", "Total")); r.appendChild(el("span", "v", signed(total))); v.appendChild(r); }
  }

  function fillWalletSelect() {
    const list = walletList(), sel = $("wsel");
    $("wfield").hidden = list.length < 2;
    const sig = list.map((w) => w.id + ":" + w.name).join("|");
    if (sig !== wsig) {
      wsig = sig; sel.textContent = "";
      list.forEach((w) => { const o = document.createElement("option"); o.value = w.id; o.textContent = w.name; sel.appendChild(o); });
    }
    if (!list.some((w) => w.id === formWallet)) formWallet = MAIN;
    sel.value = formWallet;
  }

  /* ---------- jendela (modal) ---------- */
  function openModal(title, fn) {
    modalRender = fn; modalFocus = document.activeElement;
    $("mtitle").textContent = title; $("modal").hidden = false; document.body.style.overflow = "hidden";
    fn($("mbody")); $("mpanel").focus();
  }
  function closeModal() {
    if ($("modal").hidden) return;
    $("modal").hidden = true; modalRender = null; document.body.style.overflow = "";
    if (modalFocus && modalFocus.focus) modalFocus.focus();
  }
  function refreshModal() { if (modalRender && !$("modal").hidden) modalRender($("mbody")); }

  function moneyField(label, id, value) {
    const wrap = el("div", "money"); wrap.appendChild(el("span", null, "Rp"));
    const i = document.createElement("input");
    i.id = id; i.inputMode = "numeric"; i.autocomplete = "off"; i.placeholder = "0"; i.value = value ? num.format(value) : "";
    i.addEventListener("input", () => { const n = parseAmt(i.value); i.value = n ? num.format(n) : ""; });
    wrap.appendChild(i);
    const f = el("div", "field"), l = el("label", null, label); l.htmlFor = id; f.appendChild(l); f.appendChild(wrap);
    return { field: f, input: i };
  }
  function textField(label, id, value, placeholder) {
    const i = document.createElement("input");
    i.id = id; i.maxLength = 24; i.autocomplete = "off"; i.value = value || ""; if (placeholder) i.placeholder = placeholder;
    const f = el("div", "field"), l = el("label", null, label); l.htmlFor = id; f.appendChild(l); f.appendChild(i);
    return { field: f, input: i };
  }
  async function saveWallet(w) {
    try { await setDoc(doc(db, "users", uid, "wallets", w.id), w); return true; }
    catch (e) { toast("Gagal menyimpan dompet. Pastikan aturan Firestore sudah diperbarui (lihat README).", 5000); return false; }
  }

  function buildWallets(body) {
    body.textContent = "";
    const list = walletList(), bal = balanceMap();
    body.appendChild(el("p", "wnote", "Saldo awal adalah uang yang sudah ada di dompet sebelum kamu mulai mencatat. Transaksi tanpa dompet masuk ke Dompet utama."));
    list.forEach((w) => {
      const blk = el("div", "wblock"), grid = el("div", "wgrid");
      const nm = textField("Nama", "wn_" + w.id, w.name), ini = moneyField("Saldo awal", "wi_" + w.id, w.initial || 0);
      grid.appendChild(nm.field); grid.appendChild(ini.field); blk.appendChild(grid);
      blk.appendChild(el("div", "wnote", "Saldo sekarang: " + signed(bal.get(w.id) || 0)));
      const btns = el("div", "wbtns");
      const save = el("button", "linkbtn", "Simpan"); save.type = "button";
      save.addEventListener("click", async () => {
        const name = nm.input.value.trim().slice(0, 24);
        if (!name) { toast("Nama dompet tidak boleh kosong."); nm.input.focus(); return; }
        if (walletList().some((x) => x.id !== w.id && x.name.toLowerCase() === name.toLowerCase())) { toast("Nama dompet sudah dipakai."); return; }
        if (await saveWallet({ id: w.id, name, initial: parseAmt(ini.input.value), ts: w.ts || Date.now() })) { toast("Dompet disimpan"); refreshModal(); }
      });
      btns.appendChild(save);
      if (w.id !== MAIN) {
        let armedDel = false;
        const del = el("button", "linkbtn danger", "Hapus"); del.type = "button";
        del.addEventListener("click", async () => {
          if (tx.some((t) => txWallet(t) === w.id)) { toast("Dompet ini masih punya transaksi, jadi tidak bisa dihapus."); return; }
          if (!armedDel) { armedDel = true; del.textContent = "Yakin hapus?"; setTimeout(() => { armedDel = false; del.textContent = "Hapus"; }, 3000); return; }
          try { await deleteDoc(doc(db, "users", uid, "wallets", w.id)); toast("Dompet dihapus"); refreshModal(); }
          catch (e) { toast("Gagal menghapus. Coba lagi."); }
        });
        btns.appendChild(del);
      }
      blk.appendChild(btns); body.appendChild(blk);
    });
    const add = el("div", "wblock"), grid = el("div", "wgrid");
    add.appendChild(el("strong", null, "Tambah dompet"));
    const nn = textField("Nama", "wn_new", "", "Contoh: Rekening BCA"), ni = moneyField("Saldo awal", "wi_new", 0);
    grid.appendChild(nn.field); grid.appendChild(ni.field); add.appendChild(grid);
    const addBtn = el("button", "linkbtn", "Tambah dompet"); addBtn.type = "button";
    addBtn.addEventListener("click", async () => {
      const name = nn.input.value.trim().slice(0, 24);
      if (!name) { toast("Isi nama dompet dulu."); nn.input.focus(); return; }
      if (walletList().length >= 10) { toast("Maksimal 10 dompet."); return; }
      if (walletList().some((x) => x.name.toLowerCase() === name.toLowerCase())) { toast("Nama dompet sudah dipakai."); return; }
      if (await saveWallet({ id: "w" + Date.now().toString(36), name, initial: parseAmt(ni.input.value), ts: Date.now() })) { toast("Dompet ditambahkan"); refreshModal(); }
    });
    const bw = el("div", "wbtns"); bw.appendChild(addBtn); add.appendChild(bw); body.appendChild(add);
  }

  /* ---------- grafik tren ---------- */
  function renderTrendCard() {
    const card = $("trendcard");
    card.hidden = !loaded;
    if (!loaded) return;
    const all = tx.filter(valid), monthly = view.scope === "month";
    const t = new Date(), nowKey = t.getFullYear() + "-" + pad(t.getMonth() + 1);
    let endKey, count;
    if (monthly) {
      endKey = ymKey(); count = 6;
      $("trendsub").textContent = "6 bulan sampai " + MONTHS[view.m - 1] + " " + view.y + ". Ketuk satu bulan untuk membukanya.";
    } else {
      const keys = all.map((x) => x.date.slice(0, 7)).sort();
      const firstKey = keys.length ? keys[0] : nowKey, lastKey = keys.length ? keys[keys.length - 1] : nowKey;
      endKey = lastKey > nowKey ? lastKey : nowKey;
      count = Math.min(12, Math.max(1, monthDiff(firstKey, endKey) + 1));
      $("trendsub").textContent = count + " bulan terakhir.";
    }
    renderTrend($("trend"), monthSeries(all, endKey, count), {
      focusKey: endKey,
      onPick: monthly ? (key) => { view.y = +key.slice(0, 4); view.m = +key.slice(5, 7); render(); } : null
    });
  }

  /* ---------- ke mana uangnya ---------- */
  function renderInsight(scoped, monthly) {
    const card = $("insightcard"), box = $("insight");
    const outs = scoped.filter((t) => t.type === "out");
    card.hidden = !loaded || !outs.length;
    if (card.hidden) return;
    box.textContent = ""; box.className = "ins";
    const total = outs.reduce((s, t) => s + t.amount, 0);
    const today = new Date(), curKey = today.getFullYear() + "-" + pad(today.getMonth() + 1);
    let days, isNow = false;
    if (monthly) {
      const key = ymKey();
      isNow = key === curKey;
      days = isNow ? today.getDate() : key < curKey ? new Date(view.y, view.m, 0).getDate() : 0;
    } else {
      const f = outs.reduce((a, t) => (t.date < a ? t.date : a), outs[0].date).split("-");
      days = Math.max(1, Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()) - new Date(+f[0], +f[1] - 1, +f[2])) / 86400000) + 1);
    }
    box.appendChild(el("p", "hint", monthly ? MONTHS[view.m - 1] + " " + view.y : "Semua waktu"));
    if (days > 0) {
      box.appendChild(el("h3", null, "Rata-rata per hari"));
      const p = el("p", "avg"); p.appendChild(el("b", null, money(Math.round(total / days))));
      p.appendChild(document.createTextNode(" selama " + days + " hari" + (isNow ? " (sampai hari ini)" : "")));
      box.appendChild(p);
    }
    box.appendChild(el("h3", null, "Per label"));
    const tt = tagTotals(outs);
    if (!tt.rows.length) {
      box.appendChild(el("p", "hint", "Tulis #label di catatan, misalnya “makan siang #makan”, untuk melihat pengeluaran per label."));
    } else {
      tt.rows.slice(0, 8).forEach((r) => {
        const pct = Math.round(r.total / tt.total * 100);
        const b = el("button", "tagrow"); b.type = "button"; b.setAttribute("aria-label", "Cari transaksi berlabel " + r.tag);
        const l = el("div", "l"); l.appendChild(el("span", null, r.tag)); l.appendChild(el("span", null, money(r.total) + " · " + pct + "%"));
        const tr = el("div", "track"), i = document.createElement("i"); i.style.width = Math.min(100, pct) + "%"; tr.appendChild(i);
        b.appendChild(l); b.appendChild(tr);
        b.addEventListener("click", () => { query = r.tag; $("q").value = r.tag; render(); $("q").scrollIntoView({ block: "center" }); });
        box.appendChild(b);
      });
      if (tt.untagged > 0) {
        const r = el("div", "tagrow"); r.style.cursor = "default";
        const l = el("div", "l"); l.appendChild(el("span", null, "Tanpa label")); l.appendChild(el("span", null, money(tt.untagged) + " · " + Math.round(tt.untagged / tt.total * 100) + "%"));
        r.appendChild(l); box.appendChild(r);
      }
    }
    box.appendChild(el("h3", null, "Pengeluaran terbesar"));
    topExpenses(outs, 5).forEach((t) => {
      const r = el("div", "toprow"), m = el("div");
      m.appendChild(el("div", "t", t.note || t.cat || "Tanpa catatan"));
      const p = t.date.split("-");
      m.appendChild(el("div", "d", new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })));
      r.appendChild(m); r.appendChild(el("b", null, money(t.amount))); box.appendChild(r);
    });
  }

  /* ---------- pencarian dan ekspor ---------- */
  function matchQuery(t, q) {
    const s = q.trim().toLowerCase();
    if (!s) return true;
    if ((t.note || t.cat || "").toLowerCase().includes(s)) return true;
    if (walletName(t.wallet).toLowerCase().includes(s)) return true;
    const digits = s.replace(/[.\s]/g, "");
    return /^\d+$/.test(digits) && String(t.amount).includes(digits);
  }
  function downloadCsv() {
    const all = tx.filter(valid);
    if (!all.length) { toast("Belum ada transaksi untuk diekspor."); return; }
    const blob = new Blob([buildCsv(all, (t) => walletName(t.wallet))], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = "inout-" + todayStr() + ".csv";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast("CSV diunduh: " + all.length + " transaksi");
  }

  function renderList(all, month) {
    const box = $("list"); box.textContent = "";
    if (!loaded) { box.appendChild(el("div", "empty", "Memuat transaksi…")); return; }
    if (!all.length) {
      const e = el("div", "empty");
      e.appendChild(el("strong", null, "Belum ada transaksi"));
      e.appendChild(el("span", null, "Catat pemasukan atau pengeluaran pertamamu lewat form, atau lihat dulu seperti apa tampilannya."));
      e.appendChild(document.createElement("br"));
      const sb = el("button", null, "Isi contoh data"); sb.type = "button"; sb.id = "sample";
      sb.addEventListener("click", addSamples);
      e.appendChild(sb); box.appendChild(e); return;
    }
    const searching = query.trim() !== "";
    const rows = (searching ? all.filter((t) => matchQuery(t, query)) : month).filter((t) => view.filter === "all" || t.type === view.filter);
    if (searching) {
      let si = 0, so = 0; rows.forEach((t) => { if (t.type === "in") si += t.amount; else so += t.amount; });
      const info = el("div", "qinfo");
      info.appendChild(el("span", null, rows.length + " hasil untuk “" + query.trim() + "” di semua waktu" + (rows.length ? " · masuk " + money(si) + " · keluar " + money(so) : "")));
      const clr = el("button", null, "Hapus pencarian"); clr.type = "button";
      clr.addEventListener("click", () => { query = ""; $("q").value = ""; render(); });
      info.appendChild(clr); box.appendChild(info);
    }
    if (!rows.length) {
      const e = el("div", "empty");
      e.appendChild(el("strong", null, "Tidak ada transaksi"));
      const where = view.scope === "all" ? "" : " bulan ini";
      e.appendChild(el("span", null, searching ? "Coba kata kunci lain." : view.filter === "all" ? "Belum ada transaksi" + where + "." : "Tidak ada transaksi dengan filter ini" + where + "."));
      box.appendChild(e); return;
    }
    const showWallet = walletList().length > 1;
    rows.sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : (b.ts || 0) - (a.ts || 0));
    let last = "";
    rows.forEach((t) => {
      if (t.date !== last) {
        last = t.date; const p = t.date.split("-");
        box.appendChild(el("div", "day", new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString("id-ID", Object.assign({ weekday: "long", day: "numeric", month: "short" }, (view.scope === "all" || searching) ? { year: "numeric" } : {}))));
      }
      const r = el("div", "row" + (editingId === t.id ? " editing" : "")), m = el("div");
      m.appendChild(el("div", "t", t.note || t.cat || "Tanpa catatan"));
      if (t.cat || t.sample || showWallet) {
        const s = el("div", "s");
        if (showWallet) s.appendChild(el("span", "tag", walletName(t.wallet)));
        if (t.cat) s.appendChild(el("span", null, t.cat));
        if (t.sample) s.appendChild(el("span", "tag", "contoh"));
        m.appendChild(s);
      }
      r.appendChild(m);
      const side = el("div", "side");
      side.appendChild(el("div", "amt " + t.type, (t.type === "in" ? "+" : "−") + money(t.amount)));
      const acts = el("div", "acts");
      const label = t.note || t.cat || "";
      const edit = el("button", "act", "Ubah");
      edit.type = "button"; edit.setAttribute("aria-label", "Ubah transaksi " + label);
      edit.addEventListener("click", () => startEdit(t));
      const del = el("button", "act" + (armed === t.id ? " armed" : ""), armed === t.id ? "Yakin?" : "Hapus");
      del.type = "button"; del.setAttribute("aria-label", "Hapus transaksi " + label);
      del.addEventListener("click", () => {
        if (armed === t.id) { armed = null; if (editingId === t.id) resetForm(); removeTx(t.id); render(); return; }
        armed = t.id; render();
        setTimeout(() => { if (armed === t.id) { armed = null; render(); } }, 3000);
      });
      acts.appendChild(edit); acts.appendChild(del); side.appendChild(acts);
      r.appendChild(side); box.appendChild(r);
    });
  }

  /* ---------- form ---------- */
  function setType(t) {
    formType = t; $("f").setAttribute("data-type", t);
    document.querySelectorAll("[data-t]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.t === t ? "true" : "false"));
    $("submit").textContent = editingId ? "Simpan perubahan" : (t === "in" ? "Catat pemasukan" : "Catat pengeluaran");
  }
  function resetForm() {
    editingId = null;
    $("amt").value = ""; $("note").value = ""; $("dt").value = todayStr();
    $("formtitle").textContent = "Catat transaksi";
    $("cancel").hidden = true; $("err").textContent = "";
    setType(formType);
  }
  function startEdit(t) {
    editingId = t.id; armed = null;
    $("formtitle").textContent = "Ubah transaksi";
    $("cancel").hidden = false; $("err").textContent = "";
    setType(t.type);
    $("amt").value = num.format(t.amount);
    $("note").value = t.note || t.cat || "";
    $("dt").value = t.date;
    formWallet = txWallet(t); fillWalletSelect();
    render();
    $("f").scrollIntoView({ block: "center" });
    $("amt").focus({ preventScroll: true });
  }
  $("cancel").addEventListener("click", () => { resetForm(); render(); });
  $("wsel").addEventListener("change", () => { formWallet = $("wsel").value; });
  $("q").addEventListener("input", () => { query = $("q").value; render(); });
  $("export").addEventListener("click", downloadCsv);
  $("wmanage").addEventListener("click", () => openModal("Kelola dompet", buildWallets));
  document.querySelectorAll("[data-mclose]").forEach((b) => b.addEventListener("click", closeModal));
  document.addEventListener("keydown", (e) => {
    if ($("modal").hidden) return;
    if (e.key === "Escape") { closeModal(); return; }
    if (e.key !== "Tab") return;
    const items = Array.from($("mpanel").querySelectorAll("button, input, select, a[href]")).filter((x) => !x.disabled && x.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === $("mpanel"))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  window.addEventListener("resize", () => {
    cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => { if (uid && loaded) renderTrendCard(); });
  });
  document.querySelectorAll("[data-t]").forEach((b) => b.addEventListener("click", () => setType(b.dataset.t)));
  document.querySelectorAll("[data-f]").forEach((b) => b.addEventListener("click", () => {
    view.filter = b.dataset.f;
    document.querySelectorAll("[data-f]").forEach((x) => x.setAttribute("aria-pressed", x === b ? "true" : "false"));
    render();
  }));
  const parseAmt = (v) => { const d = String(v).replace(/\D/g, "").slice(0, 13); return d ? Number(d) : 0; };
  $("amt").addEventListener("input", function () { const n = parseAmt(this.value); this.value = n ? num.format(n) : ""; });
  $("dt").value = todayStr();

  $("f").addEventListener("submit", async (e) => {
    e.preventDefault();
    const amount = parseAmt($("amt").value);
    if (!amount) { $("err").textContent = "Isi jumlah lebih dari nol."; $("amt").focus(); return; }
    const note = $("note").value.trim().slice(0, 80);
    if (!note) { $("err").textContent = "Isi catatan dulu, misalnya untuk apa uang ini."; $("note").focus(); return; }
    if (!loaded) { $("err").textContent = "Tunggu sebentar, data masih dimuat."; return; }
    $("err").textContent = "";
    const date = $("dt").value || todayStr();
    const existing = editingId ? tx.find((x) => x.id === editingId) : null;
    if (editingId && !existing) { resetForm(); render(); toast("Transaksi ini sudah tidak ada."); return; }
    const t = existing
      ? Object.assign({}, existing, { type: formType, amount, note, date, wallet: formWallet })
      : { id: newId(), type: formType, amount, note, date, wallet: formWallet, ts: Date.now() };
    if (existing) { delete t.sample; delete t.cat; }
    const before = !existing && formType === "out" ? monthSpent(date.slice(0, 7)) : 0;
    const btn = $("submit"); btn.disabled = true;
    const ok = await saveTx(t);
    btn.disabled = false;
    if (ok) {
      resetForm();
      const p = date.split("-"); view.y = +p[0]; view.m = +p[1];
      render();
      if (existing) { toast("Perubahan disimpan"); return; }
      const nudge = formType === "out" ? budgetNudge(date, amount, before) : null;
      toast(nudge || (formType === "in" ? "Pemasukan tercatat" : "Pengeluaran tercatat"), nudge ? 5000 : 0);
      $("amt").focus();
    }
  });
  document.querySelectorAll("[data-scope]").forEach((b) => b.addEventListener("click", () => {
    view.scope = b.dataset.scope;
    try { localStorage.setItem("inout.scope", view.scope); } catch (e) {}
    render();
  }));
  $("prev").addEventListener("click", () => { view.m--; if (view.m < 1) { view.m = 12; view.y--; } render(); });
  $("next").addEventListener("click", () => { view.m++; if (view.m > 12) { view.m = 1; view.y++; } render(); });

  /* ---------- data contoh ---------- */
  async function addSamples() {
    const base = new Date(), y = base.getFullYear(), m = base.getMonth() + 1, today = base.getDate();
    const S = [
      ["in", 6500000, "Gaji", "Gaji bulanan", 8], ["in", 1500000, "Usaha", "Proyek desain lepas", 5],
      ["out", 1200000, "Tagihan", "Sewa kos", 7], ["out", 385000, "Belanja", "Belanja mingguan", 6],
      ["out", 200000, "Tagihan", "Token listrik", 4], ["out", 25000, "Makan & minum", "Makan siang warteg", 3],
      ["out", 50000, "Transportasi", "Bensin motor", 2], ["out", 70000, "Hiburan", "Nonton bioskop", 1], ["out", 22000, "Makan & minum", "Kopi susu", 0]
    ];
    const btn = $("sample"); if (btn) btn.disabled = true;
    for (let i = 0; i < S.length; i++) {
      const s = S[i], day = Math.max(1, today - s[4]);
      const ok = await saveTx({ id: newId(), type: s[0], amount: s[1], note: s[3], date: y + "-" + pad(m) + "-" + pad(day), ts: Date.now() + i, sample: true });
      if (!ok) break;
    }
    view.y = y; view.m = m; render();
  }
  $("clearsample").addEventListener("click", async () => {
    const ids = tx.filter((t) => t.sample).map((t) => t.id);
    for (const id of ids) await removeTx(id);
    toast("Data contoh dihapus");
  });

  setType("out");
  setMode("login");
}
