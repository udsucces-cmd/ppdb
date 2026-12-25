# PPDB Online untuk satu sekolah

## Simulasi di Vercel

Deployment Vercel memakai konfigurasi `vercel.json`. Perintah `node tools/build-vercel.mjs` menyiapkan aset di `dist`. Fungsi `api/ppdb.js` menjalankan alur penerimaan yang sama dengan server lokal, dengan mode simulasi tetap aktif. Alur ini hanya untuk data fiktif.

- Gunakan satu alamat situs dan satu profil peramban untuk mencoba wali dan petugas secara bergantian. Pilih **Keluar**, lalu buka **Masuk petugas**. Profil peramban, perangkat, atau domain lain memiliki simulasi sendiri.
- Status simulasi disimpan di IndexedDB dalam bentuk terenkripsi, dengan kunci pada cookie profil tersebut. Berkas contoh divalidasi di peramban dan disimpan lokal. Fungsi menerima isian simulasi dan metadata dokumen. Kode uji muncul di layar.
- Menghapus data situs atau kehilangan cookie bisa menghilangkan akses ke simulasi ini. Cadangan SQLite, pemindaian antivirus eksternal dan pengiriman kode email hanya berlaku untuk server sekolah yang dikonfigurasi terpisah. Situs Vercel ini tidak dapat menjadi tempat pengumpulan data anak sungguhan.
- Jalankan `npm test` untuk memeriksa logika bersama dan isolasi simulasi. Panduan server Node dan basis data di bawah berlaku untuk instalasi mandiri.

**Status saat ini — simulasi lokal.** Hanya gunakan data fiktif. Identitas SMP Nusantara, alamat, kontak, 120 kursi, empat jalur, waktu WITA, tahun ajaran dan persyaratan adalah contoh. Berkas dan akun sekolah sebenarnya harus menggunakan lingkungan terpisah.

## Mencoba di komputer ini

Buka [beranda](http://127.0.0.1:4173/) atau jalankan **Buka PPDB.cmd** jika server belum aktif. Peramban dan server harus berada di komputer yang sama. Untuk menjalankan dari terminal, gunakan `npm start` dari folder ini. Node.js 22.22.3 digunakan dalam pengujian. Salinan Windows ini sudah memiliki pustaka yang diperlukan. Pada salinan sumber baru, jalankan `npm ci` terlebih dahulu.

1. **Wali** memilih Daftar sekarang. Gunakan nama dan email fiktif seperti `wali@contoh.example`. Masukkan kode enam digit yang muncul pada layar simulasi. Masuk ulang dengan email yang sama untuk membuka draf dan kotak masuk.
2. **Petugas** menggunakan [Masuk petugas](http://127.0.0.1:4173/#petugas) di bagian bawah halaman. Pilih peran simulasi, minta kode uji, lalu masukkan kode. Pakai profil peramban terpisah untuk dua akun bersamaan. Jika menggunakan satu profil, keluar sebelum berpindah akun.
3. **Admin sistem** mengelola periode, jalur dan berkas, kuota, jadwal layanan, kontak, pemberitahuan privasi, masa simpan serta akses petugas. Mode portal daerah memerlukan tautan HTTPS resmi. Setelah dibuka, perubahan periode harus memiliki alasan dan persetujuan kepala sekolah. Buka menu Perubahan periode pada akun kepala sekolah.
4. **Verifikator** membuka Antrean, menilai tiap berkas, lalu menetapkan keputusan. Kode pendampingan di detail draf hanya berlaku 15 menit. Petugas pendamping tidak dapat mengirim atas nama wali.
5. **Ketua panitia** memilih jalur dalam Seleksi, mengunci peserta terverifikasi, mengisi urutan, nilai, keputusan, dasar urutan dan berita acara. **Kepala sekolah** memeriksa usulan dan mencatat nomor keputusan. Publikasi mengikuti jam server. Tidak ada pemeringkatan otomatis.
6. **Daftar ulang** dimulai dengan konfirmasi wali. Verifikator memeriksa dokumen asli sebelum bukti kedua diterbitkan. Kursi yang ditinggalkan menunggu pemeriksaan ketua. Hanya cadangan teratas yang bisa dipanggil. Laporan CSV tersedia untuk ketua dan kepala sekolah.

Untuk mencoba seluruh tahapan tanpa menunggu tanggal contoh, kirim pengajuan selama masih buka, lalu gunakan akun admin untuk mengusulkan jadwal simulasi yang lebih dekat dan sahkan menggunakan akun kepala sekolah. Perubahan jadwal membatalkan usulan seleksi yang belum terbit. Gunakan waktu sekolah dan pastikan penutupan mendahului atau bersamaan dengan pengumuman. Uji otomatis memakai jam uji terpisah dan tidak mengubah jam komputer.

## Batasan simulasi dan keputusan sekolah

- Simulasi hanya mendengarkan `127.0.0.1`. Kode uji terlihat di layar dan akun petugas contoh tersedia untuk siapa pun yang dapat membuka simulasi. Pemindai eksternal tidak aktif secara bawaan di simulasi.
- Sekolah menentukan penyelenggara, jenjang, petunjuk teknis daerah, aturan seri, masa simpan, kebijakan keberatan, kontak, tempat dan jam layanan. Sebelum dipakai, ganti seluruh contoh dan verifikasi akses petugas. Portal daerah menonaktifkan draf, unggahan dan pengiriman lokal.
- Satu periode publik ditampilkan pada satu waktu. Periode berikutnya mengambil alih setelah pendaftaran lama tutup. Draf yang sudah memakai suatu jalur mempertahankan persyaratan dokumennya. Identitas wajib dikunci setelah ada draf. Uji aturan sekolah sebelum membuka periode.
- Keberatan tepat waktu dapat membuka pemeriksaan baru. Setelah publikasi, versi resmi tetap berlaku sampai keputusan baru disahkan. Kursi aktif, daftar ulang selesai, riwayat kursi yang dilepas dan urutan cadangan dilindungi. Penggantian melalui keberatan tidak dapat mencabut kursi yang sudah diberikan. Setelah berkas dihapus karena masa simpan, panitia hanya dapat menjawab aduan layanan.
- Pengajuan dengan nomor identitas yang sama ditahan jika sekolah mewajibkan NIK atau NISN. Tanpa pengenal unik, peninjauan manusia atas kemiripan sangat penting. Tidak ada penggabungan otomatis.
- PDF menggunakan font Latin bawaan. Uji nama dengan aksara lain sebelum digunakan karena karakter yang tidak didukung akan menjadi tanda tanya. Batas dokumen berupa JPG, PNG, atau PDF hingga 5 MB, gambar hingga 32 megapiksel dan PDF hingga 100 halaman tanpa skrip, lampiran atau kata sandi.

## Mengoperasikan mode sekolah

Mode sekolah tidak diterbitkan dari komputer ini. Siapkan satu proses Node pada lingkungan khusus dengan akses disk privat. Tetapkan variabel berikut melalui pengelola rahasia atau lingkungan server. Jangan menyimpan kunci atau kata sandi di berkas sumber.

| Variabel | Keperluan |
| --- | --- |
| `PPDB_MODE` | `sekolah`. Gunakan `npm start`. Peluncur Windows selalu membuka simulasi. |
| `PPDB_ORIGIN`, `PPDB_HOST`, `PORT` | Asal HTTPS persis tanpa garis miring akhir, alamat bind dan port. Host bawaan hanya loopback. Pertahankan header Host dan Origin yang benar. |
| `PPDB_CERT`, `PPDB_TLS_KEY` | Lokasi sertifikat TLS dan kunci privat dalam format PEM. |
| `PPDB_KEY` | Kunci acak 32 byte dalam base64. Simpan terpisah dari basis data dan cadangan. Kunci lama diperlukan untuk pemulihan. |
| `PPDB_ADMIN`, `PPDB_PASSWORD` | Email dan kata sandi admin pertama, minimal 12 karakter. Hanya diperlukan saat inisialisasi. |
| `PPDB_OTP_URL`, `PPDB_OTP_TOKEN` | Layanan pengiriman yang dikendalikan sekolah. Menerima POST HTTPS dengan token Bearer dan JSON berisi `contact`, `code`, `expiresIn` (300 detik). Respons sukses harus 2xx. Jangan catat isi permintaan ini. |
| `PPDB_CLAMD_PORT` | Pemindai ClamAV lokal protokol INSTREAM. Port bawaan 3310. Tanpa hasil pemeriksaan bersih, unggahan sekolah ditolak. |
| `PPDB_BACKUP_DIR` | Direktori privat, sebaiknya pada volume cadangan terpisah. Bawaan `backups`. Jangan letakkan kunci di direktori ini. |

Halaman publik mode sekolah berada dalam tahap persiapan sampai admin menyimpan konfigurasi awal. Pastikan pengaturan telah disetujui sekolah sebelum penyimpanan awal. OTP wali dikirim ke email. Petugas memakai kata sandi ditambah OTP. Gunakan tombol Keluar saat selesai di loket. Sesi petugas berakhir setelah 15 menit tanpa permintaan dan wali setelah 60 menit. Sesi serta kode aktif berada di memori dan hilang ketika proses berhenti.

Data simulasi menggunakan `data-demo` dan kunci lokal `demo.key`. Mode sekolah memakai `data` dan kunci dari lingkungan. SQLite menyimpan keadaan penerimaan, log dan berkas yang dienkripsi dengan AES-256-GCM. Jangan memublikasikan isi direktori proyek sebagai berkas statis. Jalankan server yang disediakan. Keadaan aplikasi dibaca dan ditulis sebagai satu dokumen per transaksi, berkas disimpan terpisah. Uji volume nyata dan pertumbuhan data sebelum rilis.

### Pencadangan dan pemeriksaan pemulihan

Pada mode sekolah, server membuat salinan otomatis setiap 10 menit serta saat pengiriman dan penyelesaian daftar ulang. Hanya salinan otomatis terbaru per hari yang dipertahankan, sesuai masa simpan yang dipilih. Periksa kegagalan pencadangan dan kapasitas disk. Berkas cadangan mencakup dokumen yang belum melewati masa simpan.

- Jalankan `npm run backup -- create` untuk membuat salinan manual terenkripsi dari mode yang sedang dipilih.
- Jalankan `npm run backup -- restore "lokasi-cadangan.sqlite" "direktori-baru-kosong"`. Pemulihan menolak direktori berisi dan cadangan dari mode lain.
- Uji salinan di instalasi terpisah. Gunakan `PPDB_KEY` asli untuk mode sekolah atau salin `demo.key` asal secara terpisah untuk simulasi. Cocokkan nomor, bukti PDF, berkas, draf, keputusan dan alokasi kursi sebelum berpindah ke hasil pemulihan. Pertahankan data utama sampai pemeriksaan selesai.

## Pemeriksaan proyek

Jalankan `npm test` untuk pengujian otomatis, `npm run simulasi` untuk pengukuran 100 akun selama 15 menit dan `npm run simulasi -- 20` untuk percobaan pendek 20 detik. Semua memakai data sementara. Lihat [hasil pengujian](HASIL-UJI.md) dan direktori `bukti-uji`.

Struktur inti ada di `server.mjs` dan `lib`. Antarmuka berada di `public`, alat operasional di `tools` dan pengujian di `test`. Dua pustaka aplikasi digunakan untuk memeriksa gambar dan memproses PDF, yaitu sharp dan pdf-lib. Font Plus Jakarta Sans dan ikon Lucide disertakan lokal beserta lisensinya. Ilustrasi sekolah dibuat khusus untuk simulasi.
