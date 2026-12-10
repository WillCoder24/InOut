import { firebaseConfig } from "./firebase-config.js";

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
function toast(t) { const n = $("toast"); n.textContent = t; n.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { n.hidden = true; }, 2800); }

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
  let formType = "out", tx = [], loaded = false, uid = null, unsub = null, armed = null, mode = "login";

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
    if (unsub) { unsub(); unsub = null; }
    if (user) {
      uid = user.uid; tx = []; loaded = false;
      $("who").textContent = user.email || user.displayName || "Akunku";
      $("auth").hidden = true; $("app").hidden = false;
      render();
      unsub = onSnapshot(collection(db, "users", uid, "transactions"), (snap) => {
        tx = snap.docs.map((d) => d.data()); loaded = true; render();
      }, () => {
        loaded = true; render(); toast("Data tidak bisa dimuat. Periksa aturan Firestore.");
      });
    } else {
      uid = null; tx = []; loaded = false;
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
    const bal = tin - tout, b = $("bal");
    b.textContent = (bal < 0 ? "−" : "") + money(Math.abs(bal));
    b.className = "v" + (bal < 0 ? " neg" : "");
    $("vin").textContent = money(tin); $("vout").textContent = money(tout);
    if (!all.length) $("all").textContent = "";
    else if (monthly) $("all").textContent = "Saldo semua waktu: " + (tall < 0 ? "−" : "") + money(Math.abs(tall));
    else {
      const first = all.reduce((a, t) => (t.date < a ? t.date : a), all[0].date).split("-");
      $("all").textContent = all.length + " transaksi sejak " + MONTHS[+first[1] - 1] + " " + first[0];
    }
    $("rbar").style.width = (tin > 0 ? Math.min(100, Math.round(tout / tin * 100)) : (tout > 0 ? 100 : 0)) + "%";
    const rt = $("rtxt");
    if (tin > 0) rt.textContent = tout > tin ? "Pengeluaran melebihi pemasukan " + period + "." : "Terpakai " + Math.round(tout / tin * 100) + "% dari pemasukan.";
    else if (tout > 0) rt.textContent = "Belum ada pemasukan " + period + ".";
    else rt.textContent = "Belum ada transaksi " + period + ".";
    renderList(all, scoped);
    $("samplebar").hidden = !all.some((t) => t.sample);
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
    const rows = month.filter((t) => view.filter === "all" || t.type === view.filter);
    if (!rows.length) {
      const e = el("div", "empty");
      e.appendChild(el("strong", null, "Tidak ada transaksi"));
      const where = view.scope === "all" ? "" : " bulan ini";
      e.appendChild(el("span", null, view.filter === "all" ? "Belum ada transaksi" + where + "." : "Tidak ada transaksi dengan filter ini" + where + "."));
      box.appendChild(e); return;
    }
    rows.sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : (b.ts || 0) - (a.ts || 0));
    let last = "";
    rows.forEach((t) => {
      if (t.date !== last) {
        last = t.date; const p = t.date.split("-");
        box.appendChild(el("div", "day", new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString("id-ID", Object.assign({ weekday: "long", day: "numeric", month: "short" }, view.scope === "all" ? { year: "numeric" } : {}))));
      }
      const r = el("div", "row"), m = el("div");
      m.appendChild(el("div", "t", t.note || t.cat || "Tanpa catatan"));
      if (t.cat || t.sample) {
        const s = el("div", "s");
        if (t.cat) s.appendChild(el("span", null, t.cat));
        if (t.sample) s.appendChild(el("span", "tag", "contoh"));
        m.appendChild(s);
      }
      r.appendChild(m);
      r.appendChild(el("div", "amt " + t.type, (t.type === "in" ? "+" : "−") + money(t.amount)));
      const del = el("button", "del" + (armed === t.id ? " armed" : ""), armed === t.id ? "Yakin?" : "Hapus");
      del.type = "button"; del.setAttribute("aria-label", "Hapus transaksi " + (t.note || t.cat || ""));
      del.addEventListener("click", () => {
        if (armed === t.id) { armed = null; removeTx(t.id); render(); return; }
        armed = t.id; render();
        setTimeout(() => { if (armed === t.id) { armed = null; render(); } }, 3000);
      });
      r.appendChild(del); box.appendChild(r);
    });
  }

  /* ---------- form ---------- */
  function setType(t) {
    formType = t; $("f").setAttribute("data-type", t);
    document.querySelectorAll("[data-t]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.t === t ? "true" : "false"));
    $("submit").textContent = t === "in" ? "Catat pemasukan" : "Catat pengeluaran";
  }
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
    const t = { id: newId(), type: formType, amount, note, date, ts: Date.now() };
    const btn = $("submit"); btn.disabled = true;
    const ok = await saveTx(t);
    btn.disabled = false;
    if (ok) {
      $("amt").value = ""; $("note").value = "";
      const p = date.split("-"); view.y = +p[0]; view.m = +p[1];
      render(); toast(formType === "in" ? "Pemasukan tercatat" : "Pengeluaran tercatat"); $("amt").focus();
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
