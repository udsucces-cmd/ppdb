import {icon,esc as e,date,zones} from './ui.js'

export const roles={admin:'Admin sistem',kepala:'Kepala sekolah',ketua:'Ketua panitia',verifikator:'Verifikator',pendamping:'Petugas pendamping',wali:'Wali'}
export const panels={admin:'periode',kepala:'seleksi',ketua:'seleksi',verifikator:'antrean',pendamping:'loket',wali:'keluarga'}
const routes={
  domisili:['map-pin',''],afirmasi:['heart-handshake','teal'],prestasi:['trophy','amber'],mutasi:['briefcase-business','violet']
}
const tile=(name,tint='')=>`<span class="tile ${tint}">${icon(name,24)}</span>`
const trackIcon=t=>tile(...routes[t.id]||['book-open',''])
const block=(title,subtitle='')=>`<div class="section-head"><h2>${title}</h2>${subtitle?`<p>${e(subtitle)}</p>`:''}</div>`
const heading=(title,p)=>`<header class="page-head"><h1>${title}</h1><p>${e(p.school)} · Tahun ajaran ${e(p.year)}</p></header>`
const back=`<a class="link" href="#beranda">${icon('arrow-left',16)}Kembali ke beranda</a>`
function enter(ctx){
  const {p,user,now}=ctx
  if(p.mode==='portal')return `<a class="btn" href="${e(p.url)}" target="_blank" rel="noopener noreferrer">Buka portal resmi ${icon('external-link',18)}</a>`
  const open=now>=p.open&&now<p.close
  return `<a class="btn" href="#${user?panels[user.role]:open?'daftar':'masuk'}">${user?(user.role==='wali'?'Akun keluarga':'Ruang petugas'):open?'Daftar sekarang':'Cek status'} ${icon('arrow-right',19)}</a>`
}
function hero(ctx){
  const {p,now}=ctx
  const status=now<p.open?'Segera dibuka':now<p.close?'Pendaftaran dibuka':'Pendaftaran ditutup'
  return `<section class="hero">
    <div class="hero-copy">
      <span class="live ${now<p.open||now>=p.close?'closed':''}"><i></i>${status}</span>
      <h1>Penerimaan Peserta<br><span>Didik Baru</span></h1>
      <p><strong>${e(p.school)}</strong><span class="dot"></span>Tahun Ajaran ${e(p.year)}</p>
      <div class="actions">${enter(ctx)}<a class="btn secondary" href="#jadwal">${icon('calendar-days',18)}Lihat jadwal</a></div>
    </div>
    <img class="hero-art" src="school.png" alt="" fetchpriority="high" width="1536" height="1024">
  </section>`
}
function facts(p){
  const short=(ms,year=true)=>new Date(ms).toLocaleDateString('id-ID',{timeZone:p.zone,day:'numeric',month:'short',year:year?'numeric':undefined})
  const range=short(p.open,short(p.open).slice(-4)!==short(p.close).slice(-4))+' – '+short(p.close)
  const rows=[
    ['calendar-days','Periode pendaftaran',range,''],
    ['users','Daya tampung',p.capacity+' murid','violet'],
    ['route','Jalur masuk',p.tracks.length+' jalur','amber'],
    ['wallet','Biaya pendaftaran','Gratis (Rp0)','teal']
  ]
  return `<div class="facts card">${rows.map(([symbol,label,value,tint])=>`<div class="fact">${tile(symbol,tint)}<div><small>${label}</small><strong>${e(value)}</strong></div></div>`).join('')}</div>`
}
function choices(p){
  return `<div class="routes">${p.tracks.map(t=>`<article class="route card">
    <div class="between">${trackIcon(t)}<span class="badge">${t.quota} kursi</span></div>
    <h3>${e(t.name)}</h3><p>${e(t.requirements)}</p>
    <a class="link" href="#jalur/${e(t.id)}" aria-label="Lihat syarat ${e(t.name)}">Lihat syarat ${icon('chevron-right',16)}</a>
  </article>`).join('')}</div>`
}
function schedule({p,now}){
  const rows=[
    ['Pendaftaran dibuka',p.open],['Batas pendaftaran',p.close],['Pengumuman hasil',p.announce],
    ['Batas keberatan',p.appealClose],['Daftar ulang dibuka',p.regOpen],['Batas daftar ulang',p.regClose]
  ].sort((a,b)=>a[1]-b[1])
  const next=rows.find(r=>r[1]>now)
  return `<div class="card stack"><ol class="timeline">${rows.map(row=>`<li>${tile(row[1]<=now?'circle-check':'calendar-days',row[1]<=now?'teal':'')}<div>
    <strong>${row[0]}</strong> ${next===row?'<span class="badge">Terdekat</span>':''}<p class="muted small">${date(row[1],p.zone)}</p></div></li>`).join('')}</ol>
    <p class="notice">Kirim sebelum batas waktu yang tercantum. Semua jadwal menggunakan waktu sekolah (${zones[p.zone]}).${p.mode==='local'?' Tenggat perbaikan masing-masing berkas tersedia di kotak masuk wali.':''}</p></div>`
}
function guide(p,user){
  const q=p.mode==='portal'?[['Di mana saya harus mendaftar?','Gunakan portal resmi daerah. Sekolah tidak menerima berkas dan tidak menerbitkan nomor pendaftaran lokal.']]:
    [['Bagaimana cara mendaftar?','Pilih Daftar sekarang. Verifikasi email wali, tambahkan anak, lengkapi formulir dan unggah berkas. Periksa ringkasan sebelum mengirim.'],
    ['Bisakah saya mendaftarkan dua anak?','Bisa. Masuk dengan email yang sama dan pilih Tambah anak untuk membuat draf terpisah.'],
    ['Bagaimana jika identitas atau dokumen belum tersedia?','Simpan draf dan hubungi loket sekolah untuk mendapatkan arahan sesuai jalur. Jangan menggunakan nomor identitas pengganti.'],
    ['Apa arti Terverifikasi?','Berkas sudah lengkap. Keputusan penerimaan hanya tersedia setelah hasil resmi diumumkan.']]
  return `<div class="grid guide"><section class="card stack"><h2>Layanan bantuan</h2>
    ${[['map-pin',p.location],['clock',p.hours+' '+zones[p.zone]],['mail',p.contact]].map(([k,v])=>`<p class="row">${icon(k,18)}<span>${e(v)}</span></p>`).join('')}
    ${p.mode==='local'?user?'<p class="small muted">Untuk memulihkan akun lain, keluar dahulu dan pilih pemulihan akses di halaman masuk.</p>':'<div><a class="link" href="#pemulihan">Pulihkan akses akun '+icon('arrow-right',16)+'</a></div>':''}</section>
    <section class="card stack"><h2>Pertanyaan umum</h2>${q.map(([question,answer])=>`<details><summary>${question}</summary><p>${answer}</p></details>`).join('')}</section>
  </div>`
}
export function home(ctx){
  const {root,p,page,id}=ctx
  const t=p.tracks.find(t=>t.id===id)
  if(page==='jalur'&&t){
    root.innerHTML=`<div class="stack"><div><a class="link" href="#jalur">${icon('arrow-left',16)}Semua jalur</a></div>
      <section class="card stack"><div class="row">${trackIcon(t)}<h1>Jalur ${e(t.name)}</h1><span class="badge">${t.quota} kursi</span></div>
      <p>${e(t.requirements)}</p>
      <h2>Persyaratan</h2>
      ${t.docs.map(d=>`<div class="between divider"><span>${icon('file-text',17)} ${e(d.name)}</span><span class="badge">${d.required?'Wajib':'Opsional'}</span></div>`).join('')}
      ${p.mode==='local'?`<p class="notice">${p.nik?'Siapkan NIK. ':''}${p.nisn?'Siapkan NISN. ':''}Gunakan JPG, PNG atau PDF hingga 5 MB per berkas. <a href="#bantuan">Butuh bantuan?</a></p>`:''}
      <div class="actions">${enter(ctx)}<a class="btn secondary" href="#jadwal">Lihat jadwal</a></div></section></div>`
    return
  }
  if(page!=='beranda'){
    const [title,html]=page==='jalur'?['Jalur pendaftaran',choices(p)]:page==='jadwal'?['Jadwal penerimaan',schedule(ctx)]:['Pusat bantuan',guide(p,ctx.user)]
    root.innerHTML=`<div class="stack"><div>${back}</div><div class="between">${heading(title,p)}${enter(ctx)}</div>${html}
      ${page==='bantuan'&&p.mode==='local'?`<section class="card stack"><h2>Privasi keluarga</h2><p>${e(p.privacy)}</p><p>Berkas disimpan ${p.docRetention} hari, data pendaftaran ${p.retention} hari setelah layanan berakhir, dan cadangan ${p.backupRetention} hari. Untuk koreksi data, hubungi ${e(p.contact)}.</p></section>`:''}
    </div>`
    return
  }
  root.innerHTML=hero(ctx)+facts(p)+`<div class="sections">
    <section>${block('Jalur Pendaftaran','Pilih jalur yang sesuai dengan kondisi calon murid.')}${choices(p)}</section>
    <section>${block('Jadwal Penerimaan')}${schedule(ctx)}</section>
    ${guide(p,ctx.user)}
  </div>`
}
