import { FIREBASE_CONFIG, ADMIN_EMAILS, NAMA_APLIKASI, BATAS_MB } from './config.js?v=3';
import {
  initializeApp, getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
  onAuthStateChanged, signOut, signInAnonymously, updateProfile, signInWithCredential, connectAuthEmulator,
  initializeFirestore, collection, doc, onSnapshot, writeBatch, serverTimestamp, getDoc, getDocs, setDoc,
  deleteDoc, updateDoc, query, where, orderBy, limit, connectFirestoreEmulator, Timestamp, Bytes
} from '../lib/firebase.js?v=1';

// ---------------------------------------------------------------- utilitas
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ms = v => v instanceof Timestamp ? v.toMillis() : (v && v.seconds ? v.seconds * 1000 : (typeof v === 'number' ? v : 0));
const POTONGAN = 750000;           // byte per potongan file
const HURUF = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const acak = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => HURUF[b % HURUF.length]).join('');
const idAcak = () => Date.now().toString(36) + acak(8).toLowerCase();
const ukuranTeks = b => b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(0) + ' KB' : (b / 1048576).toFixed(1) + ' MB';
const jam = t => new Date(t).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
const tglPanjang = t => new Date(t).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
async function sidik(kode, sandi) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(kode + ':' + sandi));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
function linkify(teks) {
  return esc(teks).replace(/\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]/g, u => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
}
function toast(pesan, lama = 2600) {
  const t = $('#toast'); t.textContent = pesan; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => t.hidden = true, lama);
}
function dialog(html, { lebar } = {}) {
  const d = $('#dialog');
  d.innerHTML = `<div class="kartu-dialog"${lebar ? ` style="max-width:${lebar}px"` : ''}>${html}</div>`;
  d.hidden = false;
  d.onclick = e => { if (e.target === d) tutupDialog(); };
  d.querySelectorAll('[data-tutup]').forEach(b => b.onclick = tutupDialog);
  const f = d.querySelector('input,textarea'); if (f) setTimeout(() => f.focus(), 50);
  return d;
}
function tutupDialog() { S.matikanKamera?.(); const d = $('#dialog'); d.hidden = true; d.innerHTML = ''; }
function pesanGalat(e) {
  const c = e?.code || '';
  if (c.includes('permission-denied')) return 'Tidak diizinkan.';
  if (c.includes('unavailable')) return 'Tidak ada koneksi internet.';
  if (c.includes('resource-exhausted')) return 'Kuota gratis Firebase hari ini habis. Coba lagi besok.';
  if (c.includes('popup-closed')) return 'Jendela login ditutup.';
  return e?.message || String(e);
}

// ---------------------------------------------------------------- Firebase
document.title = NAMA_APLIKASI;
$('#judulApp').textContent = NAMA_APLIKASI;
$('#judulLogin').textContent = NAMA_APLIKASI;

if (!FIREBASE_CONFIG || !FIREBASE_CONFIG.projectId) {
  $('#layarLogin').hidden = false;
  $('#tombolLogin').hidden = true;
  $('#formTamu').hidden = true;
  $('#belumPasang').hidden = false;
  throw new Error('config.js belum diisi');
}

const app = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db = initializeFirestore(app, {});
const emuQ = new URLSearchParams(location.search).get('emulator');
const EMU = ['localhost', '127.0.0.1'].includes(emuQ) && ['localhost', '127.0.0.1'].includes(location.hostname) ? emuQ : null;
if (EMU) {
  connectAuthEmulator(auth, `http://${EMU}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, EMU, 8080);
  // hanya untuk uji di komputer sendiri
  window.__ujiLoginGoogle = (email, nama) => signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true, name: nama })));
}

const S = {
  user: null, admin: false,
  grupUmum: [], grupku: [],            // daftar beranda
  grup: null, kode: null, saya: null,  // grup yang sedang dibuka
  pesan: [], batas: 60, anggota: [],
  unsubBeranda: [], unsubGrup: [],
  blobCache: new Map(), belumDibaca: 0,
};

const namaSaya = () => (localStorage.getItem('namaSaya') || S.user?.displayName || 'Tanpa nama').slice(0, 40);

// ---------------------------------------------------------------- login
$('#tombolLogin').onclick = async () => {
  const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
  try { await signInWithPopup(auth, p); }
  catch (e) {
    if (['auth/popup-blocked', 'auth/operation-not-supported-in-environment', 'auth/cancelled-popup-request'].includes(e.code)) await signInWithRedirect(auth, p);
    else toast(pesanGalat(e));
  }
};
getRedirectResult(auth).catch(e => toast(pesanGalat(e)));
$('#formTamu').onsubmit = async e => {
  e.preventDefault();
  const nama = $('#namaTamu').value.trim().slice(0, 40);
  if (!nama) return toast('Tulis nama dulu.');
  try {
    const c = await signInAnonymously(auth);
    await updateProfile(c.user, { displayName: nama });
    localStorage.setItem('namaSaya', nama);
    S.user = c.user; renderProfil();
  } catch (err) {
    toast(err.code === 'auth/admin-restricted-operation' ? 'Masuk sebagai tamu belum diaktifkan di Firebase.' : pesanGalat(err));
  }
};
$('#tombolKeluar').onclick = async () => {
  if (S.user?.isAnonymous && !confirm('Akun tamu akan hilang setelah keluar (grup yang Anda buat tidak bisa Anda kelola lagi). Tetap keluar?')) return;
  tutupGrup(); localStorage.removeItem('namaSaya'); await signOut(auth);
};

onAuthStateChanged(auth, u => {
  S.user = u;
  S.unsubBeranda.forEach(f => f()); S.unsubBeranda = [];
  if (!u) {
    $('#layarLogin').hidden = false; $('#layarUtama').hidden = true;
    return;
  }
  const email = (u.email || '').toLowerCase();
  S.admin = !u.isAnonymous && ADMIN_EMAILS.map(x => x.toLowerCase()).includes(email);
  $('#layarLogin').hidden = true; $('#layarUtama').hidden = false;
  renderProfil();
  mulaiBeranda();
  bukaDariAlamat();
});

function renderProfil() {
  $('#profilNama').textContent = namaSaya() + (S.admin ? ' (admin)' : S.user?.isAnonymous ? ' (tamu)' : '');
}
$('#profilNama').onclick = () => {
  const d = dialog(`<h3>Nama saya</h3>
    <p class="kecil">Nama ini tampil di setiap pesan yang Anda kirim.</p>
    <input id="dNama" maxlength="40" value="${esc(namaSaya())}">
    <div class="tombol-baris"><button data-tutup class="sekunder">Batal</button><button id="dSimpan">Simpan</button></div>`);
  $('#dSimpan', d).onclick = async () => {
    const n = $('#dNama', d).value.trim().slice(0, 40); if (!n) return;
    localStorage.setItem('namaSaya', n);
    try { await updateProfile(S.user, { displayName: n }); } catch { }
    renderProfil(); tutupDialog(); toast('Nama disimpan.');
  };
};

// ---------------------------------------------------------------- beranda
function mulaiBeranda() {
  const q = S.admin ? collection(db, 'grup') : query(collection(db, 'grup'), where('sembunyi', '==', false));
  S.unsubBeranda.push(onSnapshot(q, snap => {
    const hilang = snap.docChanges().some(c => c.type === 'removed');
    S.grupUmum = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    if (hilang) segarkanGrupku(); else renderBeranda();
  }, e => console.error('grup', e)));
  S.unsubBeranda.push(onSnapshot(collection(db, 'pengguna', S.user.uid, 'grupku'), snap => {
    S.idGrupku = snap.docs.map(d => d.id);
    segarkanGrupku();
  }, e => console.error('grupku', e)));
}
async function segarkanGrupku() {
    const ids = S.idGrupku || [];
    const hasil = await Promise.all(ids.map(async id => {
      try { const g = await getDoc(doc(db, 'grup', id)); return g.exists() ? { id, ...g.data() } : { id, hilang: true }; }
      catch { return { id, hilang: true }; }
    }));
    hasil.filter(g => g.hilang).forEach(g => deleteDoc(doc(db, 'pengguna', S.user.uid, 'grupku', g.id)).catch(() => { }));
    S.grupku = hasil.filter(g => !g.hilang);
    renderBeranda();
}

function itemGrup(g, milikSaya) {
  const bisaHapus = S.admin || g.pembuat === S.user.uid;
  return `<li class="item-grup" data-kode="${esc(g.id)}">
    <div class="avatar">${esc((g.nama || '?').trim().charAt(0).toUpperCase())}</div>
    <div class="isi"><b>${esc(g.nama)}</b>${g.sembunyi ? ' <span class="lencana">tersembunyi</span>' : ''}
      <div class="kecil">${g.deskripsi ? esc(g.deskripsi) + ' · ' : ''}dibuat ${esc(g.pembuatNama || '')}${milikSaya ? '' : ' · 🔒 perlu kata sandi'}</div></div>
    ${bisaHapus ? `<button class="ikon hapus-grup" title="Hapus grup" data-hapus="${esc(g.id)}">🗑</button>` : ''}
  </li>`;
}
function renderBeranda() {
  const saya = new Set(S.grupku.map(g => g.id));
  const urut = a => a.sort((x, y) => ms(y.terakhir) - ms(x.terakhir));
  const ku = urut([...S.grupku]);
  const lain = urut(S.grupUmum.filter(g => !saya.has(g.id)));
  $('#daftarGrupku').innerHTML = ku.length ? ku.map(g => itemGrup(g, true)).join('') : '<li class="kosong">Belum ada. Buat grup baru atau masuk ke grup yang ada.</li>';
  $('#daftarGrupUmum').innerHTML = lain.length ? lain.map(g => itemGrup(g, false)).join('') : '<li class="kosong">Tidak ada grup lain.</li>';
  $('#judulUmum').textContent = S.admin ? 'Semua grup lain (admin)' : 'Grup lain';
}
$('#layarUtama').addEventListener('click', e => {
  const h = e.target.closest('[data-hapus]');
  if (h) { e.stopPropagation(); return hapusGrup(h.dataset.hapus); }
  const it = e.target.closest('.item-grup');
  if (it) location.hash = '#/g/' + it.dataset.kode;
});
$('#formKode').onsubmit = e => {
  e.preventDefault();
  const k = $('#inputKode').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (k.length < 6) return toast('Kode grup 6 huruf/angka.');
  $('#inputKode').value = '';
  location.hash = '#/g/' + k;
};

// ---------------------------------------------------------------- buat grup
$('#tombolBuat').onclick = () => {
  const d = dialog(`<h3>Buat grup baru</h3>
    <label>Nama grup<input id="bNama" maxlength="60" placeholder="contoh: Keluarga Besar"></label>
    <label>Keterangan (boleh kosong)<input id="bDesk" maxlength="300"></label>
    <label>Kata sandi grup<input id="bSandi" type="password" minlength="4" placeholder="minimal 4 karakter"></label>
    <label>Ulangi kata sandi<input id="bSandi2" type="password"></label>
    <label class="centang"><input type="checkbox" id="bSembunyi"> Sembunyikan dari daftar (hanya bisa masuk lewat kode/tautan)</label>
    <div class="tombol-baris"><button data-tutup class="sekunder">Batal</button><button id="bBuat">Buat grup</button></div>`);
  $('#bBuat', d).onclick = async () => {
    const nama = $('#bNama', d).value.trim(), desk = $('#bDesk', d).value.trim();
    const s1 = $('#bSandi', d).value, s2 = $('#bSandi2', d).value;
    if (!nama) return toast('Isi nama grup.');
    if (s1.length < 4) return toast('Kata sandi minimal 4 karakter.');
    if (s1 !== s2) return toast('Kata sandi tidak sama.');
    const btn = $('#bBuat', d); btn.disabled = true; btn.textContent = 'Membuat...';
    try {
      const kode = acak(6);
      const b = writeBatch(db);
      b.set(doc(db, 'grup', kode), {
        nama, deskripsi: desk, pembuat: S.user.uid, pembuatNama: namaSaya(),
        dibuat: serverTimestamp(), terakhir: serverTimestamp(), sembunyi: $('#bSembunyi', d).checked
      });
      b.set(doc(db, 'grup', kode, 'kunci', 'sandi'), { hash: await sidik(kode, s1) });
      b.set(doc(db, 'grup', kode, 'anggota', S.user.uid), { nama: namaSaya(), masuk: serverTimestamp() });
      b.set(doc(db, 'pengguna', S.user.uid, 'grupku', kode), { waktu: serverTimestamp() });
      await b.commit();
      tutupDialog();
      location.hash = '#/g/' + kode;
      setTimeout(() => tampilkanBagikan(), 400);
    } catch (e) { toast('Gagal membuat grup: ' + pesanGalat(e)); btn.disabled = false; btn.textContent = 'Buat grup'; }
  };
};

// ---------------------------------------------------------------- buka / masuk grup
window.addEventListener('hashchange', bukaDariAlamat);
function bukaDariAlamat() {
  if (!S.user) return;
  const m = location.hash.match(/^#\/g\/([A-Za-z0-9]{6,12})/);
  if (m) bukaGrup(m[1].toUpperCase()); else tutupGrup();
}

async function bukaGrup(kode) {
  if (S.kode === kode && S.grup) return;
  tutupGrup(false);
  S.kode = kode;
  let g;
  try { g = await getDoc(doc(db, 'grup', kode)); }
  catch (e) { toast(pesanGalat(e)); location.hash = ''; return; }
  if (!g.exists()) { toast('Grup dengan kode ' + kode + ' tidak ditemukan.'); location.hash = ''; return; }
  let anggota = false;
  try { anggota = (await getDoc(doc(db, 'grup', kode, 'anggota', S.user.uid))).exists(); } catch { anggota = false; }
  if (!anggota && !S.admin) return mintaSandi(kode, g.data());
  masukRuang(kode, anggota);
}

function mintaSandi(kode, g) {
  const d = dialog(`<h3>Masuk ke "${esc(g.nama)}"</h3>
    <p class="kecil">Kode grup: <b>${esc(kode)}</b>. Minta kata sandi kepada pembuat grup (${esc(g.pembuatNama || '')}).</p>
    <input id="mSandi" type="password" placeholder="Kata sandi grup">
    <div class="tombol-baris"><button data-tutup class="sekunder">Batal</button><button id="mMasuk">Masuk</button></div>`);
  const kembali = () => { if (location.hash.includes(kode)) location.hash = ''; };
  d.querySelectorAll('[data-tutup]').forEach(b => b.onclick = () => { tutupDialog(); kembali(); });
  d.onclick = e => { if (e.target === d) { tutupDialog(); kembali(); } };
  const coba = async () => {
    const btn = $('#mMasuk', d); btn.disabled = true;
    try {
      const b = writeBatch(db);
      b.set(doc(db, 'grup', kode, 'anggota', S.user.uid), { nama: namaSaya(), masuk: serverTimestamp(), hash: await sidik(kode, $('#mSandi', d).value) });
      b.set(doc(db, 'pengguna', S.user.uid, 'grupku', kode), { waktu: serverTimestamp() });
      await b.commit();
      tutupDialog(); masukRuang(kode, true);
    } catch (e) {
      btn.disabled = false;
      toast(e.code?.includes('permission-denied') ? 'Kata sandi salah.' : pesanGalat(e));
    }
  };
  $('#mMasuk', d).onclick = coba;
  $('#mSandi', d).onkeydown = e => { if (e.key === 'Enter') coba(); };
}

function masukRuang(kode, anggota) {
  S.kode = kode; S.saya = { anggota }; S.batas = 60; S.pesan = []; S.anggota = [];
  $('#beranda').hidden = true; $('#ruang').hidden = false;
  $('#daftarPesan').innerHTML = '<div class="kosong">Memuat pesan...</div>';
  $('#komposer').hidden = !anggota;
  $('#gabungAdmin').hidden = anggota;
  S.unsubGrup.push(onSnapshot(doc(db, 'grup', kode), snap => {
    if (!snap.exists()) { toast('Grup ini sudah dihapus.'); location.hash = ''; return; }
    S.grup = { id: snap.id, ...snap.data() };
    $('#ruangNama').textContent = S.grup.nama;
    $('#ruangInfo').textContent = 'Kode ' + kode + (S.grup.deskripsi ? ' · ' + S.grup.deskripsi : '');
  }, () => { }));
  S.unsubGrup.push(onSnapshot(collection(db, 'grup', kode, 'anggota'), snap => {
    S.anggota = snap.docs.map(d => ({ uid: d.id, ...d.data() }));
    const aku = S.anggota.some(a => a.uid === S.user.uid);
    if (S.saya.anggota && !aku && !snap.metadata.hasPendingWrites) {
      toast('Anda dikeluarkan dari grup ini, atau grup sudah dihapus.'); location.hash = ''; return;
    }
    $('#ruangJumlah').textContent = S.anggota.length + ' anggota';
  }, () => { }));
  dengarPesan();
  if (anggota) setTimeout(() => $('#teksPesan').focus(), 100);
}

function dengarPesan() {
  S.unsubPesan?.();
  const q = query(collection(db, 'grup', S.kode, 'pesan'), orderBy('waktu', 'desc'), limit(S.batas));
  let pertama = true;
  S.unsubPesan = onSnapshot(q, { includeMetadataChanges: false }, snap => {
    const baru = snap.docChanges().filter(c => c.type === 'added' && c.doc.data().uid !== S.user.uid).length;
    S.pesan = snap.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }), tunda: d.metadata.hasPendingWrites })).reverse();
    S.adaLebihLama = snap.size >= S.batas;
    renderPesan(pertama);
    if (!pertama && baru) beriTahu(baru);
    pertama = false;
  }, e => { $('#daftarPesan').innerHTML = `<div class="kosong">Tidak bisa memuat pesan: ${esc(pesanGalat(e))}</div>`; });
}

function tutupGrup(ubahLayar = true) {
  S.unsubGrup.forEach(f => f()); S.unsubGrup = [];
  S.unsubPesan?.(); S.unsubPesan = null;
  S.grup = null; S.kode = null;
  for (const u of S.blobCache.values()) URL.revokeObjectURL(u);
  S.blobCache.clear();
  if (ubahLayar) { $('#beranda').hidden = false; $('#ruang').hidden = true; if (S.user) segarkanGrupku(); }
}
$('#tombolKembali').onclick = () => { location.hash = ''; };

$('#tombolGabungAdmin').onclick = async () => {
  try {
    const b = writeBatch(db);
    b.set(doc(db, 'grup', S.kode, 'anggota', S.user.uid), { nama: namaSaya(), masuk: serverTimestamp() });
    b.set(doc(db, 'pengguna', S.user.uid, 'grupku', S.kode), { waktu: serverTimestamp() });
    await b.commit();
    S.saya.anggota = true; $('#komposer').hidden = false; $('#gabungAdmin').hidden = true;
  } catch (e) { toast(pesanGalat(e)); }
};

// ---------------------------------------------------------------- tampilan pesan
const pengelola = () => S.admin || (S.grup && S.grup.pembuat === S.user.uid);

function htmlBerkas(p) {
  const f = p.berkas || {};
  if (p.jenis === 'gambar' && f.thumb) {
    return `<button class="gambar" data-buka="${esc(p.id)}"><img src="${esc(f.thumb)}" alt="${esc(f.nama)}" loading="lazy"
      ${f.lebar ? `width="${Math.min(260, f.lebar)}"` : ''}></button>`;
  }
  const ik = (f.tipe || '').startsWith('video/') ? '🎬' : (f.tipe || '').startsWith('audio/') ? '🎵' : (f.tipe || '').includes('pdf') ? '📕' : (f.tipe || '').startsWith('image/') ? '🖼' : '📄';
  return `<button class="berkas" data-buka="${esc(p.id)}"><span class="ik">${ik}</span>
    <span><b>${esc(f.nama)}</b><span class="kecil">${ukuranTeks(f.ukuran || 0)} · ketuk untuk membuka</span></span></button>`;
}

function renderPesan(gulirBawah) {
  const el = $('#daftarPesan');
  const dekatBawah = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  const tinggiLama = el.scrollHeight, atasLama = el.scrollTop;
  let html = S.adaLebihLama ? '<button id="muatLama" class="sekunder kecil-btn">Muat pesan lebih lama</button>' : '';
  if (!S.pesan.length) html += '<div class="kosong">Belum ada pesan. Mulai obrolan!</div>';
  let hariLalu = '', uidLalu = '';
  for (const p of S.pesan) {
    const t = ms(p.waktu) || Date.now();
    const hari = new Date(t).toDateString();
    if (hari !== hariLalu) { html += `<div class="pemisah"><span>${tglPanjang(t)}</span></div>`; hariLalu = hari; uidLalu = ''; }
    const aku = p.uid === S.user.uid;
    const bisaHapus = aku || pengelola();
    html += `<div class="pesan ${aku ? 'aku' : ''} ${uidLalu === p.uid ? 'lanjut' : ''}" data-id="${esc(p.id)}">
      <div class="gelembung">
        ${!aku && uidLalu !== p.uid ? `<div class="pengirim" style="color:${warna(p.uid)}">${esc(p.nama)}</div>` : ''}
        ${p.jenis !== 'teks' ? htmlBerkas(p) : ''}
        ${p.teks ? `<div class="teks">${linkify(p.teks)}</div>` : ''}
        <div class="meta">${jam(t)}${p.tunda ? ' · ⏳' : ''}${p.teks ? ` <button class="hapus-pesan" data-salin="${esc(p.id)}" title="Salin teks">⧉</button>` : ''}${bisaHapus ? ` <button class="hapus-pesan" data-hapuspesan="${esc(p.id)}" title="Hapus pesan">✕</button>` : ''}</div>
      </div></div>`;
    uidLalu = p.uid;
  }
  el.innerHTML = html;
  if (gulirBawah || dekatBawah) el.scrollTop = el.scrollHeight;
  else el.scrollTop = atasLama + (el.scrollHeight - tinggiLama) * (atasLama < 50 ? 1 : 0);
  el.querySelectorAll('img').forEach(i => i.addEventListener('load', () => { if (gulirBawah || dekatBawah) el.scrollTop = el.scrollHeight; }, { once: true }));
}
function warna(uid) {
  let h = 0; for (const c of uid) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `hsl(${h} 55% 38%)`;
}

$('#daftarPesan').addEventListener('click', e => {
  if (e.target.id === 'muatLama') { S.batas += 60; return dengarPesan(); }
  const h = e.target.closest('[data-hapuspesan]'); if (h) return hapusPesan(h.dataset.hapuspesan);
  const sl = e.target.closest('[data-salin]'); if (sl) return salinTeks(S.pesan.find(p => p.id === sl.dataset.salin)?.teks || '');
  const b = e.target.closest('[data-buka]'); if (b) return bukaBerkas(S.pesan.find(p => p.id === b.dataset.buka));
});

async function salinTeks(t) {
  try { await navigator.clipboard.writeText(t); }
  catch { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove(); }
  toast('Teks disalin.');
}

// ---------------------------------------------------------------- kirim pesan
const teksEl = $('#teksPesan');
teksEl.addEventListener('input', () => { teksEl.style.height = 'auto'; teksEl.style.height = Math.min(140, teksEl.scrollHeight) + 'px'; });
teksEl.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && !matchMedia('(pointer:coarse)').matches) { e.preventDefault(); kirimTeks(); }
});
$('#tombolKirim').onclick = kirimTeks;

async function tulisPesan(data, potongan = []) {
  const kode = S.kode;
  for (const pt of potongan) await pt(kode);
  const b = writeBatch(db);
  b.set(doc(collection(db, 'grup', kode, 'pesan')), { uid: S.user.uid, nama: namaSaya(), waktu: serverTimestamp(), ...data });
  b.update(doc(db, 'grup', kode), { terakhir: serverTimestamp() });
  await b.commit();
}
async function kirimTeks() {
  const teks = teksEl.value.trim();
  if (!teks || !S.kode) return;
  if (teks.length > 4000) return toast('Pesan terlalu panjang (maks 4000 huruf).');
  teksEl.value = ''; teksEl.style.height = 'auto'; teksEl.focus();
  try { await tulisPesan({ jenis: 'teks', teks }); }
  catch (e) { toast('Pesan gagal terkirim: ' + pesanGalat(e)); teksEl.value = teks; }
}

// Tombol 📷: HP/tablet langsung membuka aplikasi kamera bawaan (label → input capture).
// Laptop/PC: kamera web ditampilkan di halaman ini.
const diHP = () => matchMedia('(pointer:coarse)').matches || /Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(navigator.userAgent);
$('#tombolKamera').addEventListener('click', e => {
  // Kamera selalu dibuka langsung di halaman ini (HP & laptop), supaya tidak muncul
  // lembar pilihan aplikasi Android (mis. Xiaomi dengan "Kamera" ganda).
  // Bila browser tidak mendukung, label membuka kamera bawaan seperti biasa.
  if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) return;
  e.preventDefault(); bukaKamera();
});
$('#pilihKamera').onchange = e => { kirimBanyak([...e.target.files], true); e.target.value = ''; };

async function bukaKamera(arahAwal) {
  let arah = arahAwal || (diHP() ? 'environment' : 'user'), stream = null;
  const d = dialog(`<h3>Ambil foto</h3>
    <div class="kamera"><video id="kVideo" autoplay playsinline muted></video></div>
    <p id="kStatus" class="kecil">Membuka kamera... (izinkan akses kamera bila diminta)</p>
    <div class="tombol-baris"><button data-tutup class="sekunder">Batal</button>
      <button id="kGanti" class="sekunder">🔄 Ganti kamera</button><button id="kJepret" disabled>📸 Jepret & kirim</button></div>`, { lebar: 720 });
  const v = $('#kVideo', d);
  const matikan = () => { stream?.getTracks().forEach(t => t.stop()); stream = null; };
  S.matikanKamera = () => { matikan(); S.matikanKamera = null; };
  async function mulai() {
    matikan();
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: arah, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      if ($('#dialog').hidden) return matikan();
      v.srcObject = stream; $('#kStatus', d).textContent = ''; $('#kJepret', d).disabled = false;
    } catch (e) {
      tutupDialog();
      if (e.name === 'NotAllowedError') toast('Izin kamera ditolak. Ketuk ikon di kiri alamat website → Izin → Kamera → Izinkan, lalu coba lagi.', 6000);
      else if (diHP()) $('#pilihKamera').click();   // cadangan: aplikasi kamera bawaan
      else toast('Kamera tidak ditemukan. Silakan pilih foto dari galeri.', 5000);
    }
  }
  $('#kGanti', d).onclick = () => { arah = arah === 'user' ? 'environment' : 'user'; mulai(); };
  $('#kJepret', d).onclick = async () => {
    if (!v.videoWidth) { await new Promise(r => { v.onloadedmetadata = r; setTimeout(r, 1500); }); }
    if (!v.videoWidth) return toast('Kamera belum siap, coba tekan lagi.');
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9));
    const nama = 'foto_' + new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '') + '.jpg';
    tutupDialog();
    kirimBanyak([new File([blob], nama, { type: 'image/jpeg' })], true);
  };
  mulai();
}
$('#pilihFoto').onchange = e => { kirimBanyak([...e.target.files], true); e.target.value = ''; };
$('#pilihFile').onchange = e => { kirimBanyak([...e.target.files], false); e.target.value = ''; };
teksEl.addEventListener('paste', e => {
  const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); kirimBanyak(f, true); }
});
const ruangEl = $('#ruang');
ruangEl.addEventListener('dragover', e => { if (S.saya?.anggota) { e.preventDefault(); ruangEl.classList.add('seret'); } });
ruangEl.addEventListener('dragleave', e => { if (e.target === ruangEl || !ruangEl.contains(e.relatedTarget)) ruangEl.classList.remove('seret'); });
ruangEl.addEventListener('drop', e => {
  ruangEl.classList.remove('seret');
  if (!S.saya?.anggota) return; e.preventDefault();
  kirimBanyak([...e.dataTransfer.files], true);
});

async function kirimBanyak(files, kompresFoto) {
  if (!files.length || !S.kode) return;
  const keterangan = teksEl.value.trim().slice(0, 4000);
  if (keterangan) { teksEl.value = ''; teksEl.style.height = 'auto'; }
  for (let i = 0; i < files.length; i++) {
    try { await kirimSatu(files[i], kompresFoto, i === 0 ? keterangan : '', `${i + 1}/${files.length}`); }
    catch (e) { console.error(e); toast(`Gagal mengirim ${files[i].name}: ${pesanGalat(e)}`, 4000); }
  }
  $('#kemajuan').hidden = true;
}

async function gambarKeKanvas(blob, maks, mutu, tipe = 'image/jpeg') {
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, maks / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const x = c.getContext('2d');
  if (tipe === 'image/jpeg') { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); }
  x.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  const hasil = await new Promise(r => c.toBlob(r, tipe, mutu));
  return { blob: hasil, lebar: c.width, tinggi: c.height };
}
const keDataURL = blob => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });

async function kirimSatu(file, kompresFoto, keterangan, urutan) {
  const prog = $('#kemajuan');
  prog.hidden = false; prog.querySelector('span').textContent = `Menyiapkan ${file.name} (${urutan})...`;
  prog.querySelector('i').style.width = '0%';
  let data = file, jenis = 'berkas', thumb = null, lebar = 0, tinggi = 0, nama = file.name || 'berkas', tipe = file.type || 'application/octet-stream';
  const bisaGambar = /^image\/(jpeg|png|webp|bmp|gif|avif)$/.test(tipe);
  if (bisaGambar) {
    try {
      const t = await gambarKeKanvas(file, 360, 0.7);
      thumb = await keDataURL(t.blob); lebar = t.lebar; tinggi = t.tinggi; jenis = 'gambar';
      if (kompresFoto && tipe !== 'image/gif') {
        const besar = await gambarKeKanvas(file, 1920, 0.85);
        if (besar.blob.size < file.size) { data = besar.blob; tipe = 'image/jpeg'; nama = nama.replace(/\.\w+$/, '') + '.jpg'; }
      }
    } catch { jenis = 'berkas'; thumb = null; }
  }
  if (data.size > BATAS_MB * 1048576) throw new Error(`ukuran ${ukuranTeks(data.size)} melebihi batas ${BATAS_MB} MB`);
  if (data.size === 0) throw new Error('file kosong');
  const bytes = new Uint8Array(await data.arrayBuffer());
  const id = idAcak();
  const jumlah = Math.ceil(bytes.length / POTONGAN);
  const tugas = [];
  for (let i = 0; i < jumlah; i++) {
    tugas.push(async kode => {
      prog.querySelector('span').textContent = `Mengirim ${nama} (${urutan}) ${Math.round(i / jumlah * 100)}%`;
      await setDoc(doc(db, 'grup', kode, 'potongan', `${id}_${i}`), {
        uid: S.user.uid, berkas: id, i, data: Bytes.fromUint8Array(bytes.subarray(i * POTONGAN, (i + 1) * POTONGAN))
      });
      prog.querySelector('i').style.width = Math.round((i + 1) / jumlah * 100) + '%';
    });
  }
  const berkas = { id, nama: nama.slice(0, 200), ukuran: bytes.length, tipe, jumlah };
  if (thumb) Object.assign(berkas, { thumb, lebar, tinggi });
  await tulisPesan({ jenis, teks: keterangan, berkas }, tugas);
  S.blobCache.set(id, URL.createObjectURL(new Blob([bytes], { type: tipe })));
}

// ---------------------------------------------------------------- buka / hapus berkas
async function ambilBlob(f) {
  if (S.blobCache.has(f.id)) return S.blobCache.get(f.id);
  const bagian = [];
  for (let i = 0; i < f.jumlah; i++) {
    const d = await getDoc(doc(db, 'grup', S.kode, 'potongan', `${f.id}_${i}`));
    if (!d.exists()) throw new Error('isi file tidak lengkap / sudah dihapus');
    bagian.push(d.data().data.toUint8Array());
  }
  const url = URL.createObjectURL(new Blob(bagian, { type: f.tipe }));
  S.blobCache.set(f.id, url);
  return url;
}
async function bukaBerkas(p) {
  if (!p?.berkas) return;
  const f = p.berkas;
  const d = dialog(`<div class="penampil"><div id="isiPenampil" class="kosong">Memuat ${esc(f.nama)} (${ukuranTeks(f.ukuran)})...</div>
    <div class="tombol-baris"><button data-tutup class="sekunder">Tutup</button><a id="unduh" class="tombol" hidden>⬇ Unduh</a></div></div>`, { lebar: 900 });
  try {
    const url = await ambilBlob(f);
    if ($('#dialog').hidden) return;
    const isi = $('#isiPenampil', d); isi.className = '';
    const t = f.tipe || '';
    if (t.startsWith('image/') && t !== 'image/svg+xml') isi.innerHTML = `<img src="${url}" alt="">`;
    else if (t.startsWith('video/')) isi.innerHTML = `<video src="${url}" controls autoplay playsinline></video>`;
    else if (t.startsWith('audio/')) isi.innerHTML = `<audio src="${url}" controls autoplay></audio>`;
    else isi.innerHTML = `<div class="kosong">📄 ${esc(f.nama)}<br>${ukuranTeks(f.ukuran)}<br><br>Tekan Unduh untuk menyimpan file ini.</div>`;
    const a = $('#unduh', d); a.href = url; a.download = f.nama; a.hidden = false;
  } catch (e) { $('#isiPenampil', d).textContent = 'Gagal memuat: ' + pesanGalat(e); }
}

async function hapusPesan(id) {
  const p = S.pesan.find(x => x.id === id); if (!p) return;
  if (!confirm('Hapus pesan ini untuk semua anggota?')) return;
  try {
    const b = writeBatch(db);
    if (p.berkas?.id) for (let i = 0; i < (p.berkas.jumlah || 0); i++) b.delete(doc(db, 'grup', S.kode, 'potongan', `${p.berkas.id}_${i}`));
    b.delete(doc(db, 'grup', S.kode, 'pesan', id));
    await b.commit();
  } catch (e) { toast('Gagal menghapus: ' + pesanGalat(e)); }
}

// ---------------------------------------------------------------- info grup
function tautanGrup(kode) { return location.origin + location.pathname + '#/g/' + kode; }
async function tampilkanBagikan() {
  if (!S.grup) return;
  const url = tautanGrup(S.kode);
  const teks = `Ayo gabung grup chat "${S.grup.nama}".\nBuka: ${url}\nKode grup: ${S.kode}\nKata sandi: minta ke saya.`;
  const d = dialog(`<h3>Bagikan grup</h3>
    <p>Kode grup: <b class="kode-besar">${esc(S.kode)}</b></p>
    <p class="kecil">Kirim tautan di bawah ke teman. Mereka juga perlu <b>kata sandi grup</b> — beri tahu secara terpisah.</p>
    <textarea id="teksBagi" rows="4" readonly>${esc(teks)}</textarea>
    <div class="tombol-baris"><button data-tutup class="sekunder">Tutup</button>
      ${navigator.share ? '<button id="bagiHP">Bagikan...</button>' : ''}<button id="salinBagi">Salin</button></div>`);
  $('#salinBagi', d).onclick = async () => {
    try { await navigator.clipboard.writeText(teks); } catch { $('#teksBagi', d).select(); document.execCommand('copy'); }
    toast('Tersalin. Tempel di WhatsApp atau aplikasi lain.');
  };
  if (navigator.share) $('#bagiHP', d).onclick = () => navigator.share({ title: S.grup.nama, text: teks }).catch(() => { });
}
$('#tombolBagikan').onclick = tampilkanBagikan;

$('#tombolInfo').onclick = () => {
  if (!S.grup) return;
  const kelola = pengelola();
  const daftar = [...S.anggota].sort((a, b) => ms(a.masuk) - ms(b.masuk)).map(a => `<li>
      <span>${esc(a.nama)}${a.uid === S.grup.pembuat ? ' <span class="lencana">pembuat</span>' : ''}${a.uid === S.user.uid ? ' (saya)' : ''}</span>
      ${kelola && a.uid !== S.user.uid && a.uid !== S.grup.pembuat ? `<button class="sekunder kecil-btn" data-keluarkan="${esc(a.uid)}">Keluarkan</button>` : ''}
    </li>`).join('');
  const d = dialog(`<h3>${esc(S.grup.nama)}</h3>
    <p class="kecil">Kode <b>${esc(S.kode)}</b> · dibuat oleh ${esc(S.grup.pembuatNama || '')}${S.grup.sembunyi ? ' · tersembunyi dari daftar' : ''}</p>
    ${S.grup.deskripsi ? `<p>${esc(S.grup.deskripsi)}</p>` : ''}
    <h4>Anggota (${S.anggota.length})</h4><ul class="daftar-anggota">${daftar}</ul>
    <div class="tombol-kolom">
      <button id="iNotif" class="sekunder">🔔 Aktifkan notifikasi</button>
      ${kelola ? `<button id="iUbah" class="sekunder">✏️ Ubah nama / keterangan</button>
                   <button id="iSandi" class="sekunder">🔑 Ganti kata sandi grup</button>
                   <button id="iHapus" class="bahaya">🗑 Hapus grup</button>` : ''}
      ${S.saya.anggota && S.grup.pembuat !== S.user.uid ? '<button id="iKeluar" class="bahaya">Keluar dari grup</button>' : ''}
      <button data-tutup>Tutup</button>
    </div>`);
  d.querySelectorAll('[data-keluarkan]').forEach(b => b.onclick = async () => {
    const a = S.anggota.find(x => x.uid === b.dataset.keluarkan);
    if (!confirm(`Keluarkan ${a?.nama} dari grup? (Ganti kata sandi grup agar ia tidak bisa masuk lagi.)`)) return;
    try { await deleteDoc(doc(db, 'grup', S.kode, 'anggota', b.dataset.keluarkan)); b.closest('li').remove(); toast('Anggota dikeluarkan.'); }
    catch (e) { toast(pesanGalat(e)); }
  });
  $('#iNotif', d).onclick = async () => {
    if (!('Notification' in window)) return toast('Browser ini tidak mendukung notifikasi.');
    const r = await Notification.requestPermission();
    toast(r === 'granted' ? 'Notifikasi aktif selama halaman ini terbuka.' : 'Izin notifikasi ditolak.');
  };
  if (kelola) {
    $('#iUbah', d).onclick = ubahGrup;
    $('#iSandi', d).onclick = gantiSandi;
    $('#iHapus', d).onclick = () => hapusGrup(S.kode);
  }
  const k = $('#iKeluar', d);
  if (k) k.onclick = async () => {
    if (!confirm('Keluar dari grup ini? Untuk masuk lagi perlu kata sandi.')) return;
    try {
      const b = writeBatch(db);
      b.delete(doc(db, 'grup', S.kode, 'anggota', S.user.uid));
      b.delete(doc(db, 'pengguna', S.user.uid, 'grupku', S.kode));
      S.saya.anggota = false;
      await b.commit(); tutupDialog(); location.hash = '';
    } catch (e) { toast(pesanGalat(e)); }
  };
};

function ubahGrup() {
  const g = S.grup;
  const d = dialog(`<h3>Ubah grup</h3>
    <label>Nama grup<input id="uNama" maxlength="60" value="${esc(g.nama)}"></label>
    <label>Keterangan<input id="uDesk" maxlength="300" value="${esc(g.deskripsi || '')}"></label>
    <label class="centang"><input type="checkbox" id="uSembunyi" ${g.sembunyi ? 'checked' : ''}> Sembunyikan dari daftar</label>
    <div class="tombol-baris"><button data-tutup class="sekunder">Batal</button><button id="uSimpan">Simpan</button></div>`);
  $('#uSimpan', d).onclick = async () => {
    const nama = $('#uNama', d).value.trim(); if (!nama) return toast('Nama grup tidak boleh kosong.');
    try { await updateDoc(doc(db, 'grup', S.kode), { nama, deskripsi: $('#uDesk', d).value.trim(), sembunyi: $('#uSembunyi', d).checked }); tutupDialog(); toast('Tersimpan.'); }
    catch (e) { toast(pesanGalat(e)); }
  };
}
function gantiSandi() {
  const d = dialog(`<h3>Ganti kata sandi grup</h3>
    <p class="kecil">Anggota yang sudah masuk tetap bisa chat. Kata sandi baru hanya dipakai untuk yang akan masuk.</p>
    <input id="gS1" type="password" placeholder="Kata sandi baru (min. 4)"><input id="gS2" type="password" placeholder="Ulangi">
    <div class="tombol-baris"><button data-tutup class="sekunder">Batal</button><button id="gSimpan">Simpan</button></div>`);
  $('#gSimpan', d).onclick = async () => {
    const a = $('#gS1', d).value, b = $('#gS2', d).value;
    if (a.length < 4) return toast('Minimal 4 karakter.'); if (a !== b) return toast('Kata sandi tidak sama.');
    try { await setDoc(doc(db, 'grup', S.kode, 'kunci', 'sandi'), { hash: await sidik(S.kode, a) }); tutupDialog(); toast('Kata sandi grup diganti.'); }
    catch (e) { toast(pesanGalat(e)); }
  };
}

async function hapusGrup(kode) {
  let nama = kode;
  try { nama = (await getDoc(doc(db, 'grup', kode))).data()?.nama || kode; } catch { }
  if (!confirm(`Hapus grup "${nama}" beserta SEMUA pesan, foto dan file-nya? Tidak bisa dibatalkan.`)) return;
  toast('Menghapus grup...', 60000);
  try {
    for (const sub of ['potongan', 'pesan', 'anggota', 'kunci']) {
      while (true) {
        const snap = await getDocs(query(collection(db, 'grup', kode, sub), limit(sub === 'potongan' ? 20 : 400)));
        if (snap.empty) break;
        const b = writeBatch(db); snap.docs.forEach(x => b.delete(x.ref)); await b.commit();
      }
    }
    const b = writeBatch(db);
    b.delete(doc(db, 'grup', kode));
    b.delete(doc(db, 'pengguna', S.user.uid, 'grupku', kode));
    await b.commit();
    tutupDialog();
    if (S.kode === kode) location.hash = '';
    toast('Grup dihapus.');
  } catch (e) { toast('Gagal menghapus grup: ' + pesanGalat(e), 5000); }
}

// ---------------------------------------------------------------- notifikasi
function beriTahu(n) {
  if (!document.hidden) return;
  S.belumDibaca += n;
  document.title = `(${S.belumDibaca}) ${NAMA_APLIKASI}`;
  if ('Notification' in window && Notification.permission === 'granted') {
    const p = S.pesan[S.pesan.length - 1];
    try { new Notification(`${p?.nama || 'Pesan baru'} · ${S.grup?.nama || ''}`, { body: p?.teks || (p?.berkas ? '📎 ' + p.berkas.nama : ''), tag: S.kode }); } catch { }
  }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { S.belumDibaca = 0; document.title = NAMA_APLIKASI; } });
