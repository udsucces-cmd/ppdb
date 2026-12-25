import {api,esc as e,icon,toast,go} from './ui.js'
import {home,panels,roles} from './home.js'
import {family} from './family.js'
import {selection} from './selection.js'

const top=document.querySelector('#top'),main=document.querySelector('main'),bottom=document.querySelector('footer')
const names={
  beranda:'Beranda',jalur:'Jalur pendaftaran',jadwal:'Jadwal',bantuan:'Bantuan',
  keluarga:'Keluarga',pesan:'Kotak masuk',antrean:'Antrean',aduan:'Aduan',loket:'Layanan loket',seleksi:'Seleksi',
  daftarulang:'Daftar ulang',laporan:'Laporan',periode:'Periode',akses:'Akses petugas',usulan:'Perubahan periode',
  masuk:'Masuk',daftar:'Daftar',petugas:'Masuk petugas',pemulihan:'Pemulihan akun',form:'Formulir',detail:'Detail anak',periksa:'Periksa berkas'
}
const menus={
  public:['beranda','jalur','jadwal','bantuan'],wali:['keluarga','pesan','jadwal','bantuan'],admin:['periode','akses'],
  ketua:['seleksi','daftarulang','aduan','laporan'],kepala:['seleksi','usulan','laporan'],verifikator:['antrean','daftarulang','laporan'],pendamping:['loket']
}
let guard=null,oldHash=location.hash,sequence=0
const leave=()=>!guard?.()||confirm('Ada perubahan yang belum tersimpan. Tinggalkan halaman ini?')
async function logout(){
  if(!leave())return
  try{
    await api('logout')
    guard=null
    for(const k of Object.keys(sessionStorage))if(k.startsWith('ppdb-'))sessionStorage.removeItem(k)
    location.replace('/#beranda')
    if(location.hash==='#beranda')await refresh()
  }catch(err){toast(err.message,'error')}
}
function chrome(ctx){
  const {user,p,demo,page}=ctx
  const current=({form:'keluarga',detail:'keluarga',periksa:'antrean'})[page]||page
  const menu=menus[user?.role||'public']
  const nav=menu.map(key=>`<a href="#${key}" ${current===key?'aria-current="page"':''}>${names[key]}</a>`).join('')
  top.innerHTML=`<div class="wrap topbar">
    <a href="#beranda" class="brand"><img width="41" height="41" src="logo.svg" alt=""><span>PPDB <b>Online</b></span></a>
    <nav aria-label="Menu utama" id="menu" class="topnav">${nav}</nav>
    <div class="userbar">${user?
      `<span class="small muted">${roles[user.role]}</span><button id="out" class="btn secondary">${icon('log-out',17)}Keluar</button>`:
      `<a class="btn" href="#${ctx.setup?'petugas':'masuk'}">${icon('user-round',18)}Masuk</a>`}
      <button class="navtoggle" aria-expanded="false" aria-controls="menu" aria-label="Buka menu">${icon('menu',23)}</button>
    </div>
  </div>`
  bottom.innerHTML=`<div class="wrap between"><span>${e(p?.school||'PPDB Online')} ${demo?' · Simulasi lokal dengan data fiktif':' · PPDB Online'}</span>
    <div class="actions"><a href="#bantuan">Pusat bantuan</a>${!user?'<a href="#petugas">Masuk petugas</a>':''}</div></div>`
  if(user)top.querySelector('#out').onclick=logout
  const toggle=top.querySelector('.navtoggle')
  toggle.onclick=()=>{
    const open=top.querySelector('nav').classList.toggle('open')
    toggle.setAttribute('aria-expanded',open)
    toggle.setAttribute('aria-label',open?'Tutup menu':'Buka menu')
    toggle.innerHTML=icon(open?'x':'menu',23)
  }
  top.querySelector('nav').onclick=()=>{if(toggle.getAttribute('aria-expanded')==='true')toggle.click()}
  top.onkeydown=event=>{if(event.key==='Escape'&&toggle.getAttribute('aria-expanded')==='true'){toggle.click();toggle.focus()}}
  document.title=(names[page]||'PPDB')+' · '+(p?.school||'PPDB Online')
}
function login(ctx){
  const {root,demo,page,p}=ctx
  const staff=page==='petugas',recovery=page==='pemulihan',enroll=page==='daftar'
  const title=staff?'Masuk petugas':recovery?'Pulihkan akses':enroll?'Mulai pendaftaran':'Masuk akun wali'
  const desc=staff?'Gunakan akun yang diberikan admin sekolah.':recovery?'Verifikasi email baru, lalu tunjukkan identitas di loket sekolah untuk mengalihkan akses.':p.mode==='portal'?'Masuk untuk memantau pengajuan lama. Pendaftaran baru dilayani melalui portal resmi daerah.':'Satu email wali bisa digunakan untuk mendaftarkan dan memantau beberapa anak.'
  const prompt=`<div class="auth stack"><div><a class="link" href="#beranda">${icon('arrow-left',16)}Beranda</a></div>
    <section class="card stack">
      <div>${icon(staff?'shield-check':'circle-user-round',33)}</div>
      <h1>${title}</h1><p class="muted">${desc}</p>
      ${demo?'<div class="sim">Simulasi lokal. Gunakan data fiktif saja. Kode uji akan tampil di layar.</div>':''}
      <form class="stack">
        ${staff&&demo?`<label class="field">Akun simulasi<select id="role">${Object.keys(roles).filter(k=>k!=='wali').map(k=>`<option value="${k}">${roles[k]}</option>`).join('')}</select></label>`:''}
        ${enroll?'<label class="field">Nama wali<input required name="name" autocomplete="name" maxlength="100" placeholder="Nama lengkap wali"></label>':''}
        ${recovery?'<label class="field">Email lama<input required type="email" name="old" maxlength="150"></label>':''}
        <label class="field">${recovery?'Email baru':staff?'Email petugas':'Email wali'}<input name="contact" required type="email" placeholder="${staff?'nama@sekolah.sch.id':'nama@contoh.id'}" autocomplete="username" maxlength="150"></label>
        ${staff?'<label class="field">Kata sandi<input name="password" required type="password" autocomplete="current-password" maxlength="128"></label>':''}
        <div class="error" role="alert"></div>
        <button class="btn" type="submit">${demo?'Dapatkan kode uji':'Kirim kode verifikasi'} ${icon('arrow-right',17)}</button>
      </form>
      ${staff||recovery?'<a class="link" href="#masuk">Masuk sebagai wali</a>':'<a class="link" href="#pemulihan">Tidak bisa mengakses email?</a><a class="link" href="#petugas">Masuk sebagai petugas</a>'}
    </section></div>`
  root.innerHTML=prompt
  const select=root.querySelector('#role')
  const form=root.querySelector('form')
  if(select){
    select.onchange=()=>{form.contact.value=select.value+'@sekolah.example';form.password.value='Simulasi-PPDB'}
    select.onchange()
  }
  const wire=(f,fn)=>{
    f.onsubmit=async ev=>{
      ev.preventDefault()
      const button=f.querySelector('button[type=submit]')
      const alert=f.querySelector('[role=alert]')
      alert.textContent=''
      button.disabled=true
      try{await fn(Object.fromEntries(new FormData(f)))}
      catch(err){alert.textContent=err.message}
      finally{button.disabled=false}
    }
  }
  wire(form,async values=>{
    const {challenge,demoCode}=await api('otp',{...values,staff,recovery})
    root.querySelector('section').innerHTML=`<h1>Verifikasi email</h1>
      <p class="muted">Gunakan kode enam digit untuk <strong>${e(values.contact)}</strong>. Kode berlaku selama lima menit.</p>
      ${demoCode?`<p class="sim">Kode simulasi <b class="otpcode">${demoCode}</b></p>`:''}
      <form class="stack"><label class="field">Kode verifikasi<input name="code" class="otp" required maxlength="6" pattern="[0-9]{6}" inputmode="numeric" autocomplete="one-time-code"></label>
      <div role="alert" class="error"></div>
      <button type="submit" class="btn">Verifikasi dan lanjutkan</button></form>
      <button class="link" id="repeat">Ubah email atau minta kode baru</button>`
    root.querySelector('#repeat').onclick=()=>login(ctx)
    const verify=root.querySelector('form')
    verify.code.focus()
    wire(verify,async({code})=>{
      const result=await api('verify',{challenge,code})
      if(result.recovery){
        root.querySelector('section').innerHTML=`<h1>Email baru terverifikasi</h1><p>Jika akun dapat dipulihkan, petugas akan memeriksa identitas Anda di loket. Bawa identitas asli ke ${e(p.location)}.</p><a class="btn" href="#bantuan">Lihat layanan bantuan</a>`
        return
      }
      go(enroll&&result.user.role==='wali'?'form':panels[result.user.role])
    })
  })
}
async function refresh(){
  const seq=++sequence
  const [raw,uid]=location.hash.slice(1).split('/')
  const page=Object.hasOwn(names,raw)?raw:'beranda'
  const root=document.createElement('div')
  try{
    const data=await api('context')
    if(seq!==sequence)return
    const ctx={...data,page,id:uid,root,logout,refresh,guard:fn=>{if(seq===sequence)guard=fn}}
    const {user,setup}=ctx
    guard=null
    chrome(ctx)
    main.replaceChildren(root)
    if(setup&&page!=='petugas'){root.innerHTML='<div class="card stack"><h1>Sekolah sedang menyiapkan layanan</h1><a href="#petugas">Masuk petugas</a></div>';return}
    if(menus.public.includes(page))return home(ctx)
    if(page==='daftar'&&ctx.p?.mode==='portal'){go('beranda');return}
    if(['masuk','petugas','daftar','pemulihan'].includes(page)){
      if(user){go(panels[user.role]);return}
      return login(ctx)
    }
    if(!user){go('masuk');return}
    if(['periode','akses','usulan'].includes(page)){
      const {admin}=await import('./admin.js')
      await admin(ctx)
    }else if(['seleksi','daftarulang','laporan'].includes(page))await selection(ctx)
    else await family(ctx)
  }catch(err){
    if(seq!==sequence)return
    root.innerHTML=`<div class="card stack"><h1>Halaman belum bisa dibuka</h1><p class="error" role="alert">${e(err.message)}</p><div class="actions"><button class="btn">Coba lagi</button><a href="#beranda">Beranda</a></div></div>`
    root.querySelector('button').onclick=refresh
    main.replaceChildren(root)
  }
}
window.addEventListener('hashchange',()=>{
  if(location.hash==='#isi'){history.replaceState(null,'',oldHash||'/');main.focus();return}
  if(!leave()){history.replaceState(null,'',oldHash||'/');return}
  oldHash=location.hash
  window.scrollTo(0,0)
  main.focus({preventScroll:true})
  refresh()
})
window.addEventListener('beforeunload',ev=>{if(guard?.()){ev.preventDefault();ev.returnValue=''}})
window.addEventListener('pageshow',event=>{if(event.persisted)refresh()})
refresh()
