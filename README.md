# InOut

Aplikasi pencatat pemasukan dan pengeluaran. Situs statis, siap dihosting di GitHub Pages. Login email dan Google memakai Firebase Authentication, data tersimpan di Cloud Firestore dan terpisah untuk tiap akun.

## Isi folder

- `index.html`, `style.css`, `app.js`: aplikasi
- `firebase-config.js`: tempat mengisi konfigurasi Firebase (wajib diisi)
- `firestore.rules`: aturan keamanan database

## 1. Buat proyek Firebase

1. Buka https://console.firebase.google.com lalu klik **Add project**. Paket gratis (Spark) cukup.
2. Di halaman proyek, klik ikon web `</>` untuk menambah aplikasi web. Beri nama bebas, tidak perlu mengaktifkan Firebase Hosting.
3. Salin nilai `apiKey`, `authDomain`, `projectId`, dan `appId` ke `firebase-config.js`.

## 2. Aktifkan login

1. Buka **Build > Authentication > Get started > Sign-in method**.
2. Aktifkan **Email/Password**.
3. Aktifkan **Google**, pilih email dukungan proyek, lalu simpan.
4. Buka **Authentication > Settings > Authorized domains**, lalu tambahkan `USERNAME.github.io` (ganti dengan nama akun GitHub-mu). `localhost` sudah ada secara bawaan.

## 3. Buat database dan pasang aturan

1. Buka **Build > Firestore Database > Create database**. Pilih mode produksi dan lokasi terdekat (misalnya `asia-southeast2` Jakarta).
2. Buka tab **Rules**, tempel isi `firestore.rules`, lalu klik **Publish**.

Aturan itu membuat setiap pengguna hanya bisa membaca dan menulis transaksinya sendiri.

## 4. Coba di komputer

Skrip modul tidak jalan jika file dibuka langsung. Jalankan server lokal:

```
python3 -m http.server 8000
```

Lalu buka http://localhost:8000.

## 5. Hosting di GitHub Pages

1. Buat repositori baru di GitHub dan unggah semua file di folder ini.
2. Buka **Settings > Pages**, pilih **Deploy from a branch**, branch `main`, folder `/ (root)`, lalu simpan.
3. Situs aktif di `https://USERNAME.github.io/NAMA-REPO/` setelah beberapa menit.

## Catatan

- `apiKey` Firebase untuk web memang terlihat publik. Yang melindungi data adalah aturan Firestore, jadi jangan lewati langkah 3.
- Jika login Google gagal dengan pesan domain tidak diizinkan, cek lagi langkah 2 nomor 4.
- Reset kata sandi memakai email bawaan Firebase, yang kadang masuk ke folder spam.
