# Catatan uji PPDB Online

Pengujian dilakukan pada 25 Desember 2026 di Windows, Node.js 22.22.3 dan Chrome 159, dengan data fiktif dan basis data sementara. [Keluaran 40 pengujian](bukti-uji/pengujian.txt) mencatat 40 lulus, 0 gagal, 0 dilewati. U01–U12 memiliki pemeriksaan otomatis yang dapat diulang menggunakan `npm test`. Sebagian alur juga diperiksa melalui Chrome.

## Hasil terhadap PRD

| Uji | Hasil dalam simulasi | Bukti |
| --- | --- | --- |
| U01 | Admin mengajukan mode portal dan kepala sekolah mengesahkan. Tautan HTTPS tujuan tiruan terbuka. Permintaan lokal ditolak, tanpa berkas tersimpan atau nomor baru. | [Usulan](bukti-uji/usulan1280.png) dan [portal](bukti-uji/portal360.png) |
| U02 | Ketika jaringan diputus, nama pada draf anak kedua tetap tampil dan tersedia tombol Coba lagi. Setelah tersambung, anak pertama tetap memiliki nomor semula, anak kedua tetap draf. | [Putus](bukti-uji/offline360.png) dan [pulih](bukti-uji/tersimpan360.png) |
| U03 | Pembuatan draf tanpa persetujuan ditolak. Format palsu dan ukuran melebihi batas ditolak. Berkas PNG serta PDF yang valid berhasil diproses. | [Pengujian berkas](test/applications.test.mjs) |
| U04 | Respons pengiriman diputus sesudah server memprosesnya. Percobaan ulang mengembalikan satu nomor dan isi PDF tetap sama. PDF juga dirender dan diperiksa secara visual. | [Halaman bukti](bukti-uji/diajukan360.png) dan [PDF](bukti-uji/bukti-pendaftaran.pdf) |
| U05 | Jam uji menolak pengajuan baru tepat pukul 15.00. Koreksi yang ditandai masih terbuka pukul 15.01 dan terkunci tepat pukul 17.00. | [Uji tenggat](test/applications.test.mjs) |
| U06 | Dua sesi verifikator memutuskan versi sama. Tindakan kedua ditolak dengan konflik versi. | [Antrean](bukti-uji/antrean1280.png) dan [uji HTTP](test/applications.test.mjs) |
| U07 | Wali lain tidak dapat mengakses pengajuan, gambar, tautan atau bukti. Tautan kedaluwarsa dalam 60 detik. Perubahan berkas yang belum dikirim ulang tidak terlihat oleh verifikator. | [Uji isolasi](test/applications.test.mjs) |
| U08 | Nilai seri di batas kuota tanpa dasar pemecah seri, identitas ganda, urutan ganda dan kelebihan kapasitas ditahan. | [Uji seleksi](test/selection.test.mjs) |
| U09 | Hasil belum muncul di akun wali sebelum jadwal. Mengubah daftar membatalkan pengesahan lama. Penyusun tidak dapat mengesahkan sendiri. | [Uji publikasi](test/selection.test.mjs) |
| U10 | Konfirmasi wali menghasilkan Menunggu pemeriksaan. Bukti daftar ulang baru tersedia setelah verifikator memeriksa dokumen asli. | [Uji daftar ulang](test/selection.test.mjs) |
| U11 | Dua sesi ketua mengajukan pelepasan dan penggantian kursi yang sama secara serentak. Satu berhasil, satu konflik. Hanya satu panggilan dengan tenggat baru. | [Uji konkurensi HTTP](test/selection.test.mjs) |
| U12 | Satu pengunduran diri dan satu pengganti mempertahankan 30 kursi aktif dari 30. Kedua tindakan tercatat. | [Rekap 30 kursi](test/selection.test.mjs) |

## Pemeriksaan tambahan

- [Beranda ponsel](bukti-uji/beranda360.png), [beranda komputer](bukti-uji/beranda1366.png), [formulir](bukti-uji/isian360.png), [ringkasan](bukti-uji/tinjau360.png) dan [pengaturan](bukti-uji/admin360.png). Beranda diuji pada lebar 320, 360, 390, 768, 1024 dan 1366 piksel. Tidak ditemukan luapan horizontal. Tab, spasi dan Enter dicoba pada langkah pendaftaran dan persetujuan.
- Pemulihan kontak memerlukan pemeriksaan identitas oleh petugas dan mencabut dua sesi lama. [Uji peran dan konfigurasi](test/platform.test.mjs) juga memeriksa pencabutan akses, kode sekali pakai, masa sesi dan persetujuan perubahan.
- Keberatan setelah publikasi dicoba sampai keputusan baru diterima wali di layar 360 piksel. Bukti peserta selesai, urutan cadangan dan riwayat kursi lama tetap terlindungi dalam uji regresi.
- HTTPS lokal dengan sertifikat uji, layanan OTP tiruan dan pemindai tiruan berhasil menguji penerimaan serta penolakan berkas, pembuatan cadangan dan unduhan PDF. Uji ini hanya memeriksa integrasi protokol.
- [Pemulihan SQLite](test/backup.test.mjs) memerlukan 17,3 milidetik pada sampel dua pengajuan di pengujian salinan akhir. Nomor pendaftaran, isi PDF, isi gambar dan draf kedua cocok. Uji skala sekolah, kegagalan disk dan pemulihan di infrastruktur tujuan masih diperlukan.

## Kinerja

Lihat [catatan pengukuran](bukti-uji/kinerja.txt). Simulasi mengirim permintaan serentak setiap 10 detik dari 100 akun lokal. Setiap gelombang terdiri dari 50 pembacaan status dan 50 penyimpanan draf. Waktu masuk dan unggah tidak dihitung.

## Sebelum peluncuran

Belum ada uji dengan 10 wali sungguhan, pengukuran waktu respons petugas selama hari kerja, perangkat fisik, pengiriman email nyata, mesin antivirus operasional atau verifikasi kewenangan sekolah. Petugas sekolah perlu menjalankan simulasi berdasarkan aturan yang disahkan, memeriksa hasil dan menyetujui pembukaan. Aplikasi masih berjalan lokal.
