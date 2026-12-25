import {api,esc as e,date,local,epoch,zones,icon,badge,toast} from './ui.js'
import {roles} from './home.js'

const schedule={open:'Buka pendaftaran',close:'Tutup pendaftaran',announce:'Pengumuman',appealClose:'Batas keberatan',regOpen:'Buka daftar ulang',regClose:'Tutup daftar ulang'}
const fields={school:'Nama sekolah',level:'Jenjang',year:'Tahun ajaran',mode:'Penyelenggara',url:'Portal resmi',zone:'Zona waktu',capacity:'Daya tampung',...schedule,nik:'NIK',nisn:'NISN',location:'Lokasi',contact:'Kontak',hours:'Jam layanan',originals:'Dokumen asli',privacy:'Privasi',retention:'Masa simpan data',docRetention:'Masa simpan dokumen',backupRetention:'Masa simpan cadangan',tracks:'Jalur dan persyaratan'}
const field=(name,label,value,type='text',more='required')=>`<label class="field">${label}<input type="${type}" name="${name}" value="${e(value)}" ${type==='number'?'min="1" step="1"':''} ${more}></label>`
const note=(name,label,value='',attr='required')=>`<label class="field">${label}<textarea rows="3" name="${name}" ${attr}>${e(value)}</textarea></label>`
const opt=(id,name,now)=>`<option value="${e(id)}" ${id===now?'selected':''}>${e(name)}</option>`
const select=(name,label,options,value)=>`<label class="field">${label}<select name="${name}">${Object.entries(options).map(([k,v])=>opt(k,v,value)).join('')}</select></label>`
const tick=(name,label,on=false)=>`<label class="tick"><input type="checkbox" name="${name}" ${on?'checked':''}>${label}</label>`
const error=' <p class="error" tabindex="-1" role="alert"></p>'
const button=(label,symbol='plus',attr='')=>`<button type="button" class="btn small secondary" ${attr}>${icon(symbol,15)}${label}</button>`
const submit=label=>`${error}<div class="actions"><button class="btn" type="submit">${icon('check',17)}${label}</button></div>`
const id=()=>'x'+crypto.randomUUID().slice(0,12)
const panel=(title,body)=>`<section class="card stack"><h2>${title}</h2>${body}</section>`
const display=p=>p.level+' · '+p.year+' · v'+p.version
const modes={local:'Pendaftaran di sekolah',portal:'Portal resmi daerah'}
function bind(ctx,form,fn){
  form.onsubmit=async event=>{
    event.preventDefault()
    const msg=form.querySelector('[role=alert]')
    msg.textContent=''
    const buttons=form.querySelectorAll('button[type=submit]')
    try{
      buttons.forEach(btn=>btn.disabled=true)
      const text=await fn(Object.fromEntries(new FormData(form)),event.submitter)
      toast(text)
      ctx.guard(null)
      await ctx.refresh()
    }catch(err){msg.textContent=err.message;msg.focus()}
    finally{buttons.forEach(btn=>btn.disabled=false)}
  }
}
function show(p,k){
  const v=p[k]
  if(!v&&typeof v!=='boolean')return '—'
  if(k==='mode')return e(modes[v])
  if(k in schedule)return date(v,p.zone)
  if(typeof v==='boolean')return v?'Wajib':'Tidak diminta'
  if(k==='tracks')return v.map(t=>`<p><strong>${e(t.name)} · ${t.quota} kursi</strong><br>${e(t.requirements)}<br>${t.docs.map(d=>e(d.name)+(d.required?' (wajib)':' (opsional)')).join(', ')}</p>`).join('<br>')
  return e(v)
}
function comparison(p,old){
  return `<dl class="stack">${Object.entries(fields).map(([k,label])=>{
    if(old&&JSON.stringify(old[k])===JSON.stringify(p[k]))return ''
    return `<div class="divider stack compact"><dt><b>${label}</b></dt><dd>${old?`<div class="muted small">Sebelumnya</div>${show(old,k)}<div class="small"><b>Usulan baru</b></div>`:''}${show(p,k)}</dd></div>`
  }).join('')}</dl>`
}
function approvals(ctx,config){
  const {user,periods}=ctx
  const proposals=config.proposals.slice().reverse().map(q=>{
    const old=periods.find(p=>p.id===q.p.id&&p.version===q.p.version-1)||
      config.revisions.find(r=>r.previous.id===q.p.id&&r.previous.version===q.p.version-1)?.previous
    const pending=q.state==='Menunggu'&&user.role==='kepala'
    return `<details class="card" ${pending?'open':''}><summary>${e(display(q.p))} · ${date(q.time,q.p.zone)} ${badge(q.state)}</summary>
      <div class="stack divider"><p>${e(q.reason)}</p>${comparison(q.p,old)}
      ${pending?`<form class="stack" data-decide="${e(q.id)}">${error}<div class="actions">
        <button type="submit" class="btn" value="yes">Setujui perubahan</button>
        <button type="submit" class="btn secondary" value="no">Tolak</button></div></form>`:''}</div></details>`
  }).join('')
  const history=config.revisions.slice().reverse().map(r=>`<details class="card"><summary>${e(display(r.previous))} · Diganti ${date(r.time,r.previous.zone)}</summary>
    <p>${e(r.reason)}</p>${comparison(r.previous)}</details>`).join('')
  return `<h2>Usulan perubahan</h2>${proposals||'<p class="muted">Belum ada perubahan yang diajukan.</p>'}${history?'<h2>Riwayat versi</h2>'+history:''}`
}
function docRow(d={id:id(),name:'',required:true}){
  return `<div class="row" data-doc="${e(d.id)}"><div class="fm-fill">${field('doc','Nama dokumen',d.name)}</div>
    ${tick('required','Wajib',d.required)}${button('Hapus','x','data-remove="doc"')}</div>`
}
function route(t={id:id(),name:'',quota:1,docs:[]}){
  return `<div class="card stack" data-track="${e(t.id)}">
    <div class="between"><h3>Jalur ${e(t.name||'baru')}</h3>${button('Hapus jalur','x','data-remove="track"')}</div>
    <div class="grid">${field('path','Nama jalur',t.name)}${field('quota','Kuota',t.quota,'number')}</div>
    ${note('requirements','Persyaratan',t.requirements)}
    <div class="stack compact" data-docs>${t.docs.map(docRow).join('')}</div>
    <div>${button('Tambah dokumen','plus','data-add-doc')}</div>
  </div>`
}
function editor(ctx,config,source,create=false){
  const {root,periods}=ctx
  const p=structuredClone(source)
  if(create){
    const years=periods.map(p=>Number(p.year.slice(0,4)))
    const y=Math.max(...years)+1
    const delta=(y-Number(p.year.slice(0,4)))*365*86400000
    p.year=y+'/'+(y+1)
    for(const k in schedule)p[k]+=delta
  }
  const ongoing=!create&&!p.setup&&(p.opened||ctx.now>=p.open)
  const menu=Object.fromEntries(periods.map(item=>[item.id,display(item)+(ctx.p.id===item.id?' · Ditampilkan':'')]))
  root.innerHTML=`<div class="stack">
    <div class="between"><h1>${create?'Periode baru':'Pengaturan periode'}</h1>
      ${button(create?'Batal':'Periode baru',create?'arrow-left':'plus','id="create"')}</div>
    ${create?'<p class="notice">Periksa seluruh isian salinan. Periode berikutnya akan tampil setelah pendaftaran saat ini ditutup.</p>':select('choose','Periode',menu,p.id)}
    ${p.setup?'<div class="warn">Konfigurasi awal berisi contoh. Ganti semua informasi dan pastikan kewenangan sekolah sebelum menyimpan. Situs akan tampil setelah disimpan.</div>':''}
    <form class="stack" data-config>
      ${panel('Informasi sekolah',`<div class="admin-grid">${field('school','Nama sekolah',p.school)}${field('level','Jenjang',p.level)}${field('year','Tahun ajaran',p.year)}</div>
        <div class="grid">${select('mode','Tempat pendaftaran',modes,p.mode)}${field('capacity','Daya tampung',p.capacity,'number')}</div>
        <div id="portal">${field('url','Alamat HTTPS portal daerah',p.url,'url','')}<p class="small muted">Formulir, unggahan, dan penerbitan nomor lokal akan dinonaktifkan.</p></div>
        <div class="row">${tick('nik','Wajib NIK',p.nik)}${tick('nisn','Wajib NISN',p.nisn)}</div>`)}
      ${panel('Jadwal layanan',`${select('zone','Zona waktu sekolah',zones,p.zone)}<div class="admin-grid">${Object.entries(schedule).map(([k,v])=>field(k,v,local(p[k],p.zone),'datetime-local')).join('')}</div>`)}
      <div class="between"><h2>Jalur dan berkas</h2><strong id="capacity"></strong></div>
      <div class="grid" data-tracks>${p.tracks.map(route).join('')}</div>
      <div>${button('Tambah jalur','plus','data-add-track')}</div>
      ${panel('Loket dan daftar ulang',`<div class="grid">${field('location','Lokasi layanan',p.location)}${field('hours','Jam layanan',p.hours)}</div>${field('contact','Kontak panitia',p.contact)}${note('originals','Dokumen asli yang perlu dibawa',p.originals)}`)}
      ${panel('Privasi dan masa simpan',`${note('privacy','Tujuan penggunaan, jenis data, dan penerima',p.privacy)}
        <p class="muted small">Masa simpan data dan berkas dihitung dari akhir layanan, termasuk tenggat perbaikan atau panggilan cadangan terakhir. Masa simpan cadangan dihitung sejak pencadangan.</p>
        <div class="admin-grid">${field('retention','Data (hari)',p.retention,'number')}${field('docRetention','Berkas (hari)',p.docRetention,'number')}${field('backupRetention','Cadangan (hari)',p.backupRetention,'number')}</div>`)}
      <div class="card stack">
        ${ongoing?`<p class="notice">Perubahan berlaku setelah persetujuan kepala sekolah. Wali yang terdampak akan mendapatkan pesan.</p>${note('reason','Alasan perubahan untuk wali')}`:''}
        ${submit(ongoing?'Ajukan perubahan':'Simpan periode')}
      </div>
    </form>
    ${approvals(ctx,config)}
  </div>`
  const form=root.querySelector('[data-config]')
  let dirty=false
  ctx.guard(()=>dirty)
  root.querySelector('#create').onclick=()=>{
    if(!dirty||confirm('Abaikan perubahan pada formulir ini?'))editor(ctx,config,create?ctx.p:source,!create)
  }
  if(!create)root.querySelector('[name=choose]').onchange=({target})=>{
    if(!dirty||confirm('Abaikan perubahan pada formulir ini?'))editor(ctx,config,periods.find(p=>p.id===target.value))
    else target.value=source.id
  }
  function sync(){
    const portal=form.elements.mode.value==='portal'
    form.querySelector('#portal').hidden=!portal
    form.elements.url.required=portal
    form.elements.url.disabled=!portal
    const total=[...form.querySelectorAll('[name=quota]')].reduce((n,el)=>n+Number(el.value),0)
    const box=form.querySelector('#capacity')
    box.textContent=total+' / '+form.elements.capacity.value+' kursi'
    box.className=total>Number(form.elements.capacity.value)?'error':''
  }
  sync()
  form.oninput=()=>{dirty=true;sync()}
  form.onclick=ev=>{
    const btn=ev.target.closest('button[type=button]')
    if(!btn)return
    if(btn.dataset.remove)btn.closest('[data-'+btn.dataset.remove+']').remove()
    if(btn.hasAttribute('data-add-doc')){
      const box=btn.closest('[data-track]').querySelector('[data-docs]')
      box.insertAdjacentHTML('beforeend',docRow())
      box.lastElementChild.querySelector('input').focus()
    }
    if(btn.hasAttribute('data-add-track')){
      const box=form.querySelector('[data-tracks]')
      box.insertAdjacentHTML('beforeend',route())
      box.lastElementChild.querySelector('input').focus()
    }
    dirty=true
    sync()
  }
  bind(ctx,form,async values=>{
    const config={id:p.id,version:p.version}
    for(const k of Object.keys(fields))config[k]=values[k]||''
    for(const k of ['capacity','retention','docRetention','backupRetention'])config[k]=Number(values[k])
    for(const k in schedule)config[k]=epoch(values[k],values.zone)
    for(const k of ['nik','nisn'])config[k]=values[k]==='on'
    const find=(el,name)=>el.querySelector('[name='+name+']')
    config.tracks=[...form.querySelectorAll('[data-track]')].map(t=>({
      id:t.dataset.track,name:find(t,'path').value,quota:Number(find(t,'quota').value),requirements:find(t,'requirements').value,
      docs:[...t.querySelectorAll('[data-doc]')].map(d=>({id:d.dataset.doc,name:find(d,'doc').value,required:find(d,'required').checked}))
    }))
    const r=await api('propose',{p:config,reason:values.reason,create})
    dirty=false
    return r.pending?'Usulan dikirim ke kepala sekolah.':'Pengaturan tersimpan.'
  })
}
async function accounts(ctx){
  const {root,user,p}=ctx
  const data=await api('accounts')
  const choices=Object.fromEntries(Object.entries(roles).filter(([k])=>k!=='wali'))
  const people=data.staff.map(u=>`<div class="between divider">
      <div><strong>${e(u.name)}</strong> ${badge(u.active?'Aktif':'Nonaktif')}<p class="muted small">${roles[u.role]} · ${e(u.contact)}</p></div>
      ${u.id===user.id?'<span class="muted">Anda</span>':button('Atur','pencil','data-person="'+e(u.id)+'"')}</div>`).join('')
  const recoveries=data.requests.map(r=>`<form class="stack divider" data-recover="${e(r.id)}">
    <p>${e(r.old)} → ${e(r.contact)}</p><p class="small muted">${date(r.time,p.zone)}</p>
    ${tick('checked','Identitas wali telah saya cocokkan secara langsung.')}
    ${error}<div class="actions"><button class="btn" type="submit" value="yes">Alihkan akses</button><button class="btn secondary" type="submit" value="no">Tolak</button></div>
    </form>`).join('')
  root.innerHTML=`<div class="stack"><h1>Akses petugas</h1>
    <div class="grid guide">${panel('Daftar petugas',people)}
    ${panel('Atur akun',`<form class="stack" data-staff>${field('name','Nama petugas','')}${field('contact','Email petugas','','email')}
      ${select('role','Peran',choices,'verifikator')}${field('password','Kata sandi baru','','password','minlength="12" autocomplete="new-password" required')}
      <p class="muted small">Minimal 12 karakter. Saat mengedit, biarkan kosong untuk mempertahankan kata sandi. Perubahan mencabut sesi lama.</p>
      ${tick('active','Akses aktif',true)}${submit('Simpan akses')}<button class="link" type="button" data-new>Tambah akun lain</button></form>`)}</div>
    ${panel('Pemulihan akses wali',recoveries||'<p class="muted">Tidak ada permintaan yang menunggu.</p>')}
    ${panel('Aktivitas sistem',`<div class="table-wrap"><table><thead><tr><th>Waktu</th><th>Peran</th><th>Tindakan</th><th>Alasan</th></tr></thead><tbody>
      ${data.logs.map(l=>`<tr><td>${date(l.time,p.zone)}</td><td>${e(l.role)}</td><td>${e(l.action)}</td><td>${e(l.reason)}</td></tr>`).join('')}</tbody></table></div>`)}
  </div>`
  const form=root.querySelector('[data-staff]')
  for(const button of root.querySelectorAll('[data-person]'))button.onclick=()=>{
    const u=data.staff.find(u=>u.id===button.dataset.person)
    for(const k of ['name','contact','role'])form.elements[k].value=u[k]
    form.contact.readOnly=true
    form.password.value=''
    form.password.required=false
    form.active.checked=u.active
    form.elements.name.focus()
  }
  form.querySelector('[data-new]').onclick=()=>{
    form.reset()
    form.contact.readOnly=false
    form.password.required=true
    form.elements.name.focus()
  }
  bind(ctx,form,async values=>{await api('staff',{...values,active:form.active.checked});return 'Akses petugas diperbarui.'})
  for(const f of root.querySelectorAll('[data-recover]'))bind(ctx,f,async(v,btn)=>{
    await api('recover',{id:f.dataset.recover,approve:btn.value==='yes',checked:v.checked==='on'})
    return 'Permintaan pemulihan diproses.'
  })
}
export async function admin(ctx){
  const {root,user,page}=ctx
  if(user.role==='admin'&&page==='akses')return accounts(ctx)
  const config=await api('config')
  if(user.role==='admin')return editor(ctx,config,ctx.p)
  root.innerHTML=`<div class="stack"><h1>Perubahan periode</h1>${approvals(ctx,config)}</div>`
  for(const f of root.querySelectorAll('[data-decide]'))bind(ctx,f,async(v,btn)=>{
    await api('decide',{id:f.dataset.decide,approve:btn.value==='yes'})
    return 'Keputusan disimpan.'
  })
}
