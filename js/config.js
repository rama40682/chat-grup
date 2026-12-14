// =====================================================================
//  PENGATURAN CHAT GRUP  (satu-satunya file yang perlu Ibu ubah)
// =====================================================================

// 1) Tempel "firebaseConfig" dari Firebase Console di antara kurung kurawal.
//    Catatan: isi firebaseConfig BUKAN kata sandi. Boleh ada di GitHub publik;
//    keamanan dijaga oleh "Aturan Keamanan" Firestore (file firestore.rules).
export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyB30SWlfJE0fO5sajKUyPKI6dITpnG-x50",
  authDomain: "chat-grup-97e1d.firebaseapp.com",
  projectId: "chat-grup-97e1d",
  storageBucket: "chat-grup-97e1d.firebasestorage.app",
  messagingSenderId: "874745469837",
  appId: "1:874745469837:web:7639b1b9f71797b264bbc4"
};

// 2) Email Google ADMIN (boleh menghapus semua grup & pesan). Huruf kecil semua.
//    Email yang sama juga harus ditulis di Aturan Keamanan Firestore.
export const ADMIN_EMAILS = ["alifgithub3@gmail.com", "aliframadhani772@gmail.com"];

// 3) Nama yang tampil di aplikasi.
export const NAMA_APLIKASI = "Chat Grup";

// 4) Batas ukuran satu file/foto yang boleh dikirim (MB).
//    Kuota gratis Firebase = 1 GB untuk SEMUA data, jadi jangan terlalu besar.
export const BATAS_MB = 15;
