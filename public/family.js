import {api, esc as e, date, epoch, zones, toast, go, icon, badge, upload, download} from './ui.js'

const labels = {
  guardian:'Nama wali', relation:'Hubungan dengan anak', name:'Nama lengkap anak',
  birth:'Tanggal lahir', nik:'NIK', nisn:'NISN', school:'Sekolah asal',
  address:'Alamat tempat tinggal', track:'Jalur pendaftaran'
}
const statuses = ['Diajukan','Perlu perbaikan','Terverifikasi','Tidak memenuhi syarat']
const fields = p => Object.keys(labels).filter(key => !['nik','nisn'].includes(key) || p[key])
const period = (ctx,a) => ctx.periods.find(p=>p.id===a.period) || ctx.p
const track = (p,a) => p.tracks.find(t=>t.id===a.track)
const stamp = (p,t) => t ? e(date(t,p.zone)) : '—'
const path = a => encodeURIComponent(a.id)
const revision = a => ({id:a.id,version:a.version})
const alertBox = '<div class="error" role="alert"></div>'
const btn = (text, glyph='', cls='', attrs='') =>
  `<button class="btn ${cls}" ${attrs}>${glyph?icon(glyph,17):''}${e(text)}</button>`
const link = (href,text,glyph='',cls='') =>
  `<a class="btn ${cls}" href="#${href}">${glyph?icon(glyph,17):''}${e(text)}</a>`
const back = (href,text) => `<a class="fm-back" href="#${href}">${icon('arrow-left',16)}${text}</a>`
const title = (text,sub='') => `<div class="fm-tight"><h1 tabindex="-1">${e(text)}</h1>${sub?`<p class="muted">${e(sub)}</p>`:''}</div>`
const info = (label,value,wide=false) => `<div class="${wide?'fm-span':''}"><dt>${e(label)}</dt><dd>${value || '—'}</dd></div>`
const pairs = entries => `<dl class="fm-summary">${entries.join('')}</dl>`
const option = (value,text,current) => `<option value="${e(value)}" ${value===current?'selected':''}>${e(text)}</option>`
const select = (key,label,options,attrs='') => `<label class="field">${e(label)}<select name="${key}" ${attrs}>${options}</select></label>`
const check = (name,label,attrs='required') => `<label class="fm-check"><input type="checkbox" name="${name}" ${attrs}><span>${e(label)}</span></label>`
const note = (name,label,required=true) => `<label class="field">${e(label)}<textarea name="${name}" rows="3" maxlength="${name==='reason'?500:2000}" ${required?'required':''}></textarea></label>`
const fileBtn = (a,kind,text,doc='',label='') => btn(text,doc?'eye':'download','secondary small',
  `type="button" data-file="${kind}" data-id="${e(a.id)}" data-doc="${e(doc)}" ${label?`aria-label="${e(text+' '+label)}"`:''}`)
const help = p => `<aside class="card stack"><h2>Perlu bantuan?</h2><p class="fm-read">${e(p.contact)}</p>
  <p class="small muted">${e(p.location)}<br>${e(p.hours)} ${e(zones[p.zone])}</p><a href="#bantuan">Layanan bantuan ${icon('arrow-right',15)}</a></aside>`

function render(ctx,html,focus=false) {
  ctx.root.innerHTML = `<div class="fm stack">${html}</div>`
  ctx.root.querySelectorAll('[data-file]').forEach(button=>{
    button.onclick=async()=>{
      button.disabled=true
      try { await download(button.dataset.file,button.dataset.id,button.dataset.doc) }
      catch(err) { toast(err.message,'error') }
      finally { button.disabled=false }
    }
  })
  if(focus) {
    ctx.root.querySelector('h1')?.focus({preventScroll:true})
    window.scrollTo(0,0)
  }
}
function inputError(control,message,focus=true) {
  if(control.hasAttribute('aria-errormessage')) {
    document.getElementById(control.getAttribute('aria-errormessage'))?.remove()
  }
  const box=document.createElement('small')
  box.id='error-'+crypto.randomUUID()
  box.className='fm-inline-error'
  box.setAttribute('role','alert')
  box.textContent=message
  control.setAttribute('aria-invalid','true')
  control.setAttribute('aria-errormessage',box.id)
  const anchor=control.closest('.fm-check,.fm-choose') || control
  anchor.after(box)
  control.addEventListener('input',()=>{
    control.removeAttribute('aria-invalid')
    control.removeAttribute('aria-errormessage')
    box.remove()
  },{once:true})
  if(focus) requestAnimationFrame(()=>control.focus())
}
function bind(form,callback,onError) {
  form.addEventListener('invalid',event=>{
    event.preventDefault()
    const control=event.target
    const message=control.validity.valueMissing ?
      (control.type==='checkbox'?'Centang untuk melanjutkan.':control.tagName==='SELECT'?'Pilih salah satu.':'Lengkapi isian ini.') :
      (control.title||'Periksa format isian ini.')
    inputError(control,message,control===form.querySelector('input:invalid,select:invalid,textarea:invalid'))
  },true)
  form.onsubmit=async event=>{
    event.preventDefault()
    if(form.hasAttribute('aria-busy')) return
    const error=form.querySelector('[role="alert"].error')
    error?.replaceChildren()
    form.querySelectorAll('.fm-inline-error').forEach(el=>el.remove())
    form.querySelectorAll('[aria-errormessage]').forEach(el=>{
      el.removeAttribute('aria-invalid')
      el.removeAttribute('aria-errormessage')
    })
    const values=Object.fromEntries(new FormData(form))
    const action=event.submitter?.value
    const controls=Array.from(form.elements).filter(el=>!el.disabled && el.tagName!=='FIELDSET')
    form.setAttribute('aria-busy','true')
    for (const el of controls) el.disabled=true
    try { await callback(values,action) }
    catch (err) {
      for(const el of controls) el.disabled=false
      if (!form.isConnected) return
      if (error) {
        error.textContent=err.message
        if(err.status===409 && err.message.includes('pemulihan')) {
          const assistance=document.createElement('a')
          assistance.href='#bantuan'
          assistance.textContent='Lihat bantuan pemulihan'
          error.append(' ',assistance)
        } else if(err.status===409) {
          const refresh=document.createElement('button')
          refresh.className='btn secondary small'
          refresh.type='button'
          refresh.textContent='Muat ulang'
          refresh.onclick=()=>location.reload()
          error.append(' ',refresh)
        }
        error.scrollIntoView({block:'nearest'})
      } else toast(err.message,'error')
      onError?.(err,action)
    } finally {
      form.removeAttribute('aria-busy')
      for(const el of controls) el.disabled=false
    }
  }
}

function summary(p,a) {
  const rows=fields(p).map(key=>{
    let value=a[key]
    if (key==='track') value=track(p,a)?.name
    if (key==='birth' && value) value=new Date(value+'T00:00:00Z').toLocaleDateString('id-ID',{dateStyle:'long',timeZone:'UTC'})
    return info(labels[key],e(value||''),key==='address')
  })
  rows.splice(2,0,info('Kontak terverifikasi',e(a.contact||'')))
  return pairs(rows)
}
function history(p,a) {
  return a.history?.length ? `<details class="card">
    <summary>Riwayat pengajuan</summary>
    <ol class="fm-events">${[...a.history].reverse().map(h=>`<li class="fm-tight">
      <strong>${e(h.status)} · Versi ${e(h.version)}</strong>
      <span class="muted small">${stamp(p,h.time)}</span>
      ${h.reason?`<p class="fm-read">${e(h.reason)}</p>`:''}
      ${Object.entries(h.reviews||{}).map(([id,r])=>{
        const name=track(p,a)?.docs.find(d=>d.id===id)?.name || id
        return r?`<span class="small">${e(name)} · ${e(r.status)}${r.reason?' — '+e(r.reason):''}</span>`:''
      }).join('')}
    </li>`).join('')}</ol>
  </details>`:''
}
function documentRow(a,d,editable=false) {
  const doc=a.docs?.[d.id]
  const review=doc?.review
  return `<div class="fm-view stack">
    <div class="between">
      <div class="fm-tight fm-fill"><strong>${e(d.name)} · ${d.required?'Wajib':'Opsional'}</strong>
        <span class="small muted">${doc ? e(doc.fileName)+' · '+Math.ceil(doc.size/1024)+' KB':'Belum diunggah'}</span>
      </div>
      ${doc ? fileBtn(a,'doc','Pratinjau',d.id,d.name):''}
    </div>
    ${review?`<div class="fm-tight"><strong>${e(review.status)}</strong><p class="fm-read">${e(review.reason||'')}</p></div>`:''}
    ${editable?`<label class="field">${doc?'Ganti':'Unggah'} ${e(d.name)}
      <span class="fm-choose"><span class="fm-select">${icon('upload',15)} Pilih berkas</span>
        <span class="muted small" data-name>Belum dipilih</span>
        <input type="file" name="doc-${e(d.id)}" aria-label="${e('Pilih berkas '+d.name)}" accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf">
      </span></label>`:''}
  </div>`
}
function docList(p,a,editing=false) {
  if(a.documentsPurgedAt) return `<p class="muted">Masa simpan dokumen berakhir pada ${stamp(p,a.documentsPurgedAt)}.</p>`
  const docs=track(p,a)?.docs || []
  return docs.map(d=>documentRow(a,d,editing && (a.status==='Draf' || a.correction?.docs.includes(d.id)))).join('') ||
    '<p class="muted">Tidak ada berkas yang diminta.</p>'
}
function corrections(p,a) {
  if(!a.correction || a.status!=='Perlu perbaikan') return ''
  const c=a.correction
  const requested=[...c.fields.map(k=>labels[k]),...c.docs.map(id=>track(p,a)?.docs.find(d=>d.id===id)?.name)].filter(Boolean)
  return `<section class="warn fm-tight"><strong>Perbaiki ${e(requested.join(', '))}</strong>
    <p class="fm-read">${e(c.reason)}</p>
    ${a.reason&&a.reason!==c.reason?`<p class="fm-read">${e(a.reason)}</p>`:''}
    <span class="small">Batas perbaikan · ${stamp(p,c.deadline)}</span></section>`
}
function editable(ctx,p,a) {
  if(p.mode!=='local' || ctx.p.mode!=='local') return false
  return a.status==='Draf' ? ctx.now>=p.open && ctx.now < p.close : a.status==='Perlu perbaikan' && ctx.now<a.correction?.deadline
}
function nextAction(ctx,p,a) {
  const registration=a.registration
  const status=registration?.status || a.result?.status || a.status
  const detail='detail/'+path(a)
  if(editable(ctx,p,a)) return [a.status==='Draf'?'Lanjutkan draf':'Perbaiki berkas','form/'+path(a),
    a.status==='Draf'?'Batas pengiriman':'Batas perbaikan',a.correction?.deadline || p.close]
  switch(status) {
    case 'Draf': return ['Lihat draf',detail,'Pendaftaran ditutup',p.close]
    case 'Diajukan': return ['Lihat bukti',detail,'Dikirim pada',a.submittedAt]
    case 'Terverifikasi': return ['Lihat jadwal',detail,'Pengumuman',p.announce]
    case 'Perlu perbaikan': return ['Lihat status',detail,'Ditinjau panitia sejak',a.correction?.deadline]
    case 'Menunggu konfirmasi': return ctx.now<p.regOpen?['Lihat hasil',detail,'Mulai daftar ulang',p.regOpen]:['Daftar ulang',detail,'Batas konfirmasi',registration.deadline]
    case 'Menunggu pemeriksaan': return ['Lihat petunjuk',detail,'Batas daftar ulang',registration.deadline]
    case 'Lewat tenggat': case 'Mengundurkan diri': return ['Lihat status',detail,'Tenggat daftar ulang',registration.deadline]
    case 'Selesai': return ['Lihat bukti',detail,'Daftar ulang selesai',registration.completedAt]
    case 'Cadangan': return ['Lihat hasil',detail,'Pembaruan daftar ulang',p.regClose]
    default: return [a.result?'Lihat hasil':'Lihat alasan',detail,'Batas keberatan',p.appealClose]
  }
}

function messages(ctx,apps,limit) {
  const items=[...(ctx.inbox||[])].sort((a,b)=>b.time-a.time).slice(0,limit)
  return items.map(m=>{
    const a=apps.find(a=>a.id===m.appId)
    const p=a?period(ctx,a):ctx.p
    const href=a ? (a.status==='Perlu perbaikan' && editable(ctx,p,a)?'form/':'detail/')+path(a) : 'bantuan'
    return `<a class="fm-message" href="#${href}">
      <time>${stamp(p,m.time)}</time>
      <strong>${e(a?.name || 'Pemberitahuan')} ${icon('chevron-right',15)}</strong>
      <span class="fm-read">${e(m.message)}</span>
      ${m.deadline?`<span class="small muted">Tenggat · ${stamp(p,m.deadline)}</span>`:''}
    </a>`
  }).join('') || '<p class="muted">Belum ada pemberitahuan.</p>'
}
function dashboard(ctx,apps) {
  const p=ctx.p
  const allow=p.mode==='local' && ctx.now>=p.open && ctx.now<p.close
  const add=allow?link('form','Tambah anak','plus'):''
  const cards=apps.map(a=>{
    const p=period(ctx,a)
    const [action,href,hint,t]=nextAction(ctx,p,a)
    return `<article class="card stack">
      <div class="between">
        <div class="fm-tight fm-fill"><h2>${e(a.name||'Draf tanpa nama')}</h2>
          <span class="muted small">${e(a.number||'Nomor terbit setelah dikirim')} · ${e(p.year)}</span>
        </div>
        ${badge(a.result?.status||a.status)}
      </div>
      ${a.status==='Terverifikasi'&&!a.result?'<p>Menunggu hasil seleksi</p>':''}
      ${a.registration?`<p>Daftar ulang · <strong>${e(a.registration.status)}</strong></p>`:''}
      <div class="fm-status">${icon('clock',16)}${e(hint)} · ${stamp(p,t)}</div>
      <div class="actions fm-wide">${link(href,action,'arrow-right')}
        ${href.startsWith('form/')?link('detail/'+path(a),a.status==='Draf'?'Detail & bantuan loket':'Lihat detail','','secondary'):''}
      </div>
    </article>`
  }).join('')
  render(ctx,`<div class="between">${title('Pendaftaran anak',p.school+' · '+p.year)}${apps.length?add:''}</div>
    ${allow?'':`<p class="notice">${p.mode==='portal'?'Pendaftaran baru dilayani melalui portal daerah.':ctx.now<p.open?'Pendaftaran baru dibuka '+stamp(p,p.open)+'.':'Pendaftaran baru sudah ditutup.'} <a href="#bantuan">Lihat bantuan</a></p>`}
    <div class="fm-layout">
      <div class="stack">${cards||`<section class="card"><div class="fm-empty">
        <div class="fm-medallion">${icon('users',24)}</div>
        <h2>Belum ada pengajuan</h2>
        <p class="muted">${allow?'Tambahkan satu anak untuk memulai. Setiap anak punya draf dan nomor pendaftaran sendiri.':'Anda belum memiliki pengajuan di akun ini.'}</p>
        ${add}</div></section>`}</div>
      <div class="stack">
        <aside class="card stack"><div class="between"><h2>Kotak masuk</h2><a href="#pesan" class="small">Lihat semua</a></div>
        <div>${messages(ctx,apps,3)}</div></aside>${help(p)}
      </div>
    </div>`)
}
function consent(ctx) {
  const p=ctx.p
  if(p.mode!=='local'||ctx.now<p.open||ctx.now>=p.close) {
    render(ctx,back('keluarga','Kembali ke keluarga')+'<p class="notice">Pendaftaran lokal sedang tidak tersedia.</p>')
    return
  }
  const requestId=crypto.randomUUID()
  render(ctx,`${back('keluarga','Kembali ke keluarga')}${title('Tambah anak','Baca pemberitahuan privasi sebelum mengisi data anak.')}
    <div class="fm-layout">
      <form class="card stack">
        <div class="row">${icon('shield-check',22)}<h2>Persetujuan wali</h2></div>
        <p class="fm-read">${e(p.privacy)}</p>
        <p>Setelah layanan berakhir, masa simpan data pengajuan ${e(p.retention)} hari, dokumen ${e(p.docRetention)} hari, dan cadangan ${e(p.backupRetention)} hari.</p>
        <p class="small muted">Versi ${e(p.version)} · ${e(p.school)} · ${e(p.contact)}</p>
        ${check('consent','Saya adalah wali yang berwenang dan menyetujui pengolahan data anak sesuai pemberitahuan ini.')}
        ${alertBox}<div class="actions fm-wide">${btn('Mulai pengisian','arrow-right')}</div>
      </form>${help(p)}
    </div>`)
  const form=ctx.root.querySelector('form')
  bind(form,async()=>{
    const {app}=await api('consent',{consent:true,privacyVersion:p.version,requestId})
    if(form.isConnected) go('form/'+path(app))
  })
}

function field(key,a,p,attrs='required') {
  const value=e(a[key]||'')
  if(key==='track') return select(key,labels[key],option('','Pilih jalur',a.track)+p.tracks.map(t=>option(t.id,t.name,a.track)).join(''),attrs)
  if(key==='address') return `<label class="field fm-span">${labels[key]}<textarea rows="2" name="address" maxlength="500" ${attrs}>${value}</textarea></label>`
  const digits=key==='nik'?16:key==='nisn'?10:0
  const type=key==='birth'?'date':'text'
  const extra=digits?`inputmode="numeric" minlength="${digits}" maxlength="${digits}" pattern="[0-9]{${digits}}" title="${digits} digit angka"`:
    key==='birth'?'':`maxlength="${key==='relation'?80:150}"`
  return `<label class="field">${labels[key]}${digits?' ('+digits+' digit)':''}
    <input type="${type}" name="${key}" value="${value}" ${extra} ${attrs}></label>`
}
function trackInfo(p,a,tid) {
  const t=p.tracks.find(t=>t.id===tid)
  if(!t) return a.track?'<p class="warn">Pilih jalur sebelum menyimpan agar berkas yang ada tetap tersedia.</p>':''
  const old=track(p,a)?.docs || []
  const removed=Object.keys(a.docs||{}).some(id=>!t.docs.some(d=>d.id===id && old.some(o=>o.id===id&&d.name===o.name)))
  return `<div class="notice fm-tight">
    <strong>${e(t.name)} · ${e(t.quota)} kursi</strong>
    <p class="fm-read">${e(t.requirements)}</p>
    ${t.docs.map(d=>`<div class="small">${e(d.name)} · ${d.required?'Wajib':'Opsional'}</div>`).join('')}
  </div>
  ${a.track && a.track!==tid ? `<div class="warn fm-tight">Syarat berkas bisa berubah jika jalur diganti.
    ${removed?check('change','Saya memahami berkas yang tidak sesuai jalur baru akan dilepas dari draf ini.'):''}
  </div>`:''}`
}
const stepLabels=['Data diri','Pilihan','Berkas','Tinjau']
const personal=['guardian','relation','name','birth','nik','nisn']
const choice=['school','address','track']
function stepKeys(a,p,index) {
  const group=index===0?personal:choice
  return fields(p).filter(k=>group.includes(k) && (a.status==='Draf'||a.correction?.fields.includes(k)))
}
function needsFile(a,d) {
  return (d.required&&!a.docs[d.id]) || (a.correction?.docs.includes(d.id)&&a.docs[d.id]?.review?.status==='Perbaiki')
}
function remaining(a,p) {
  const missing=fields(p).filter(k=>!a[k] || (k==='nik'&&a.nik.length!==16) || (k==='nisn'&&a.nisn.length!==10)).map(k=>labels[k])
  const docs=track(p,a)?.docs || []
  for(const d of docs) if(needsFile(a,d)) missing.push(d.name)
  if(!missing.length || a.correction) return ''
  return `<div class="fm-tight"><strong>Belum lengkap</strong><p class="small muted">${e(missing.join(', '))}</p></div>`
}
function firstStep(a,p) {
  if(a.status==='Perlu perbaikan') return stepKeys(a,p,0).length?0:stepKeys(a,p,1).length?1:2
  for(const idx of [0,1]) if(stepKeys(a,p,idx).some(k=>!a[k])) return idx
  if(track(p,a)?.docs.some(d=>needsFile(a,d))) return 2
  return 3
}
function formContent(a,p,step) {
  if(step===2) return `<p class="muted">JPG, PNG, atau PDF hingga 5 MB per berkas. Simpan untuk membuka pratinjau.</p>
    ${docList(p,a,true)}`
  if(step===3) return `${summary(p,a)}<h3>Berkas pendukung</h3>${docList(p,a)}
    ${check('confirmed','Saya telah memeriksa semua isian dan berkas. Data yang saya kirim benar dan dapat dipertanggungjawabkan.')}`
  const keys=stepKeys(a,p,step)
  const html=keys.map(k=>field(k,a,p)).join('')
  return `${step===0?`<p class="muted">Kontak terverifikasi · ${e(a.contact)}</p>`:''}
    <div class="grid">${html}</div>
    ${keys.includes('track')?`<div class="stack" data-track aria-live="polite">${trackInfo(p,a,a.track)}</div>`:''}
    ${keys.some(k=>k==='nik'||k==='nisn')?'<p class="small">Identitas belum tersedia? Simpan draf dan <a href="#bantuan">hubungi loket bantuan</a>.</p>':''}`
}
function wizard(ctx,initial) {
  let a=initial
  const p=period(ctx,a)
  const correction=a.status==='Perlu perbaikan'
  let dirty=false
  ctx.guard(()=>dirty)
  const steps=[0,1,2,3].filter(idx=>!correction||idx===3||(idx===2?a.correction.docs.length:stepKeys(a,p,idx).length))
  function draw(step,focus=false) {
    const idx=steps.indexOf(step)
    const submit=step===3
    const canSend=correction||ctx.now>=p.open
    const main=submit?(correction?'Kirim perbaikan':'Kirim pendaftaran'):'Simpan & lanjutkan'
    render(ctx,`${back('keluarga','Kembali ke keluarga')}
      <div class="between">${title(correction?'Perbaikan pengajuan':'Formulir pendaftaran',p.school+' · '+p.year)}
        ${badge(a.status)}
      </div>
      <div class="fm-layout">
        <form class="card stack" autocomplete="off">
          <ol class="fm-steps" aria-label="Langkah formulir">${steps.map((n,i)=>`<li class="fm-step ${i<idx?'fm-done':''}" ${n===step?'aria-current="step"':''}>
            <span>${i<idx?'✓':i+1+'.'}</span>${stepLabels[n]}</li>`).join('')}</ol>
          ${corrections(p,a)}
          <div class="fm-tight"><h2>${['Data wali dan calon murid','Pilihan dan asal sekolah','Berkas pendukung','Tinjau pengajuan'][step]}</h2>
            <div class="fm-status" data-saved role="status">${icon('check',15)} Tersimpan · ${stamp(p,a.updatedAt)}</div>
          </div>
          ${formContent(a,p,step)}
          ${submit&&!canSend?`<div class="notice">Pengiriman dibuka ${stamp(p,p.open)}.</div>`:''}
          ${alertBox}
          <div class="actions fm-wide">
            ${!submit||canSend?btn(main,submit?'send':'arrow-right','','value="next"'):''}
            ${submit?'':btn('Simpan draf','','secondary','value="save" formnovalidate')}
            ${idx?btn('Kembali','arrow-left','secondary','value="back" formnovalidate'):''}
          </div>
        </form>
        <div class="stack">
          <aside class="card stack">
            <h2>${e(a.name||'Pengajuan baru')}</h2>
            <p class="small muted">${e(a.number||'Nomor terbit setelah dikirim')}</p>
            <div class="fm-tight"><strong>${correction?'Batas perbaikan':'Batas pengiriman'}</strong>
            <span>${stamp(p,correction?a.correction.deadline:p.close)}</span></div>
            ${remaining(a,p)}
            ${!correction?`<a href="#detail/${path(a)}">Minta bantuan di loket</a>`:''}
          </aside>${help(p)}
        </div>
      </div>`,focus)
    const form=ctx.root.querySelector('form')
    const saved=form.querySelector('[role="status"]')
    const requests=new Map()
    const key=name=>{
      if(!requests.has(name)) requests.set(name,crypto.randomUUID())
      return requests.get(name)
    }
    form.oninput=event=>{
      requests.delete(event.target.type==='file'?event.target.name:'fields')
      if(submit) return
      if(event.target.type==='file') {
        event.target.closest('.fm-choose').querySelector('[data-name]').textContent=event.target.files[0]?.name || 'Belum dipilih'
      }
      dirty=true
      saved.removeAttribute('data-saved')
      saved.textContent='Perubahan belum tersimpan'
    }
    if(form.elements.track) form.elements.track.onchange=event=>{
      form.querySelector('[data-track]').innerHTML=trackInfo(p,a,event.target.value)
    }
    bind(form,async (values,action)=>{
      if(submit) {
        if(action==='back') {draw(steps[idx-1],true);return}
        await api('submit',{...revision(a),confirmed:!!values.confirmed,requestId:key('submit')})
        if(!form.isConnected) return
        toast(correction?'Perbaikan berhasil dikirim.':'Pendaftaran berhasil dikirim.')
        go('detail/'+path(a))
        return
      }
      if(form.elements.track && a.track && !values.track) {
        inputError(form.elements.track,'Pilih jalur untuk melanjutkan.')
        return
      }
      if(form.elements.change&&!values.change) {
        inputError(form.elements.change,'Setujui perubahan berkas sebelum melanjutkan.')
        return
      }
      if(step<2) {
        const changes={}
        for(const name of stepKeys(a,p,step)) {
          const value=values[name].trim()
          if(!value && action==='next') {inputError(form.elements[name],'Lengkapi '+labels[name].toLowerCase()+'.');return}
          if(value!==(a[name]||'')) changes[name]=value
        }
        if(Object.keys(changes).length) {
          saved.textContent='Menyimpan…'
          a=(await api('save',{...revision(a),fields:changes,requestId:key('fields')})).app
        }
      } else {
        const files=[]
        for(const d of track(p,a)?.docs||[]) {
          const name='doc-'+d.id
          const control=form.elements[name]
          const file=values[name]
          if(!control) continue
          if(!file?.name) {
            if(action==='next'&&needsFile(a,d)) {inputError(control,'Unggah '+d.name+' untuk melanjutkan.');return}
            continue
          }
          if(!file.size||file.size>5*1024*1024||!(/\.(jpe?g|png|pdf)$/i.test(file.name))) {
            inputError(control,'Pilih JPG, PNG, atau PDF berukuran hingga 5 MB.')
            return
          }
          files.push({d,name,file,control})
        }
        for(const {d,name,file,control} of files) {
          if(!form.isConnected) return
          saved.textContent='Mengunggah '+d.name+'…'
          try {
            a=(await upload({...revision(a),doc:d.id,requestId:key(name)},file)).app
            control.value=''
            control.closest('.fm-choose').querySelector('[data-name]').textContent='Belum dipilih'
            control.closest('.fm-view').querySelector('.muted').textContent=file.name+' · Tersimpan'
            requests.delete(name)
            saved.textContent=d.name+' tersimpan · '+date(a.updatedAt,p.zone)
          } catch(err) { inputError(control,err.message); throw err }
        }
      }
      dirty=false
      if(!form.isConnected) return
      if(action==='save') {toast('Draf tersimpan.');draw(step)}
      else draw(steps[idx+(action==='back'?-1:1)],true)
    },(err,action)=>{
      saved.removeAttribute('data-saved')
      saved.textContent=submit?'Pengiriman belum dikonfirmasi.': 'Perubahan belum tersimpan.'
      if(step===2 && err.status===400 && form.querySelector('.fm-inline-error')) {
        form.querySelector('.error').replaceChildren()
      }
      if(!err.status||err.status>=500) {
        const retry=form.querySelector('button[value="'+action+'"]')
        if(retry) retry.textContent='Coba lagi'
      } else if(!submit && err.status!==409) {
        const key=stepKeys(a,p,step).find(k=>err.message.toLowerCase().includes((k==='birth'?'tanggal':labels[k]).toLowerCase()))
        if(key&&form.elements[key]) inputError(form.elements[key],err.message)
      }
    })
  }
  draw(firstStep(a,p))
}

function outcome(ctx,a,p) {
  const result=a.result
  const r=a.registration
  if(!result) {
    if(a.status==='Terverifikasi') return `<div class="notice fm-tight"><strong>Menunggu hasil seleksi</strong>
      <p>Jadwal pengumuman · ${stamp(p,p.announce)}</p><p>Buka kembali halaman ini setelah hasil resmi terbit.</p></div>`
    if(a.status==='Diajukan') return '<p class="notice">Pengajuan menunggu pemeriksaan. Kami akan mengirim kabar ke kotak masuk akun ini.</p>'
    if(a.status==='Perlu perbaikan') return corrections(p,a)+(ctx.now>=a.correction.deadline?
      '<p class="notice">Tenggat perbaikan telah lewat. Ketua panitia akan meninjau pengajuan ini.</p>':'')
    if(a.status==='Tidak memenuhi syarat') return `<div class="warn fm-tight"><strong>Alasan keputusan</strong><p class="fm-read">${e(a.reason)}</p></div>`
    return ''
  }
  const details=`<div class="fm-tight">
    ${a.rechecking?`<p class="notice">Pemeriksaan ulang · ${e(a.status)}. Hasil resmi tetap berlaku sampai ada penetapan ulang.</p>${corrections(p,a)}
      ${a.status==='Tidak memenuhi syarat'?`<p class="warn">${e(a.reason)}</p>`:''}`:''}
    <div class="between"><h2>Hasil seleksi</h2>${badge(result.status)}</div>
    <p class="small muted">Keputusan ${e(result.decree)} · ${stamp(p,result.publishedAt)}</p>
    ${result.promotedAt?`<p>Panggilan cadangan · ${stamp(p,result.promotedAt)}</p>`:''}
    ${result.reason?`<p class="fm-read">${e(result.reason)}</p>`:''}
  </div>`
  if(result.status==='Cadangan') return details+`<p class="notice">Anda di urutan ${e(result.rank)} dan belum mendapat kursi.
    Periksa <a href="#pesan">kotak masuk</a> untuk panggilan selama daftar ulang, ${stamp(p,p.regOpen)} hingga ${stamp(p,p.regClose)}. Jika ada kursi yang dilepas setelah tenggat, panitia dapat mengirim panggilan baru.</p>`
  if(!r) return details+`<p>Hubungi panitia untuk informasi penyaluran atau sampaikan keberatan di bawah.</p>`
  const waiting=r.status==='Menunggu konfirmasi'
  const checking=r.status==='Menunggu pemeriksaan'
  const done=r.status==='Selesai'
  return details+`
    <div class="fm-section stack">
      <div class="between"><h2>Daftar ulang</h2>${badge(r.status)}</div>
      ${waiting||checking?`${pairs([info('Mulai',stamp(p,p.regOpen)),info('Batas daftar ulang',stamp(p,r.deadline)),
        info('Lokasi',e(p.location),true),info('Dokumen asli yang perlu dibawa',e(p.originals),true)])}
        ${checking?`<p class="notice">Kehadiran dikonfirmasi pada ${stamp(p,r.confirmedAt)}. Tunjukkan dokumen asli di loket. Bukti tersedia setelah pemeriksaan selesai.</p>`:''}
        ${waiting && ctx.now>=p.regOpen && ctx.now<r.deadline?`<form class="stack" data-do="confirmAttendance">
          ${check('present','Saya akan hadir membawa dokumen asli sesuai jadwal.')}${alertBox}
          <div class="actions fm-wide">${btn('Konfirmasi kehadiran','check')}</div></form>`:''}
        ${waiting && ctx.now<p.regOpen?'<p class="notice">Konfirmasi kehadiran tersedia saat daftar ulang dibuka.</p>':''}
        <details><summary>Ajukan pengunduran diri</summary>
          <form class="stack" data-do="withdraw">
            ${note('reason','Alasan pengunduran diri')}
            ${check('withdraw','Saya memahami bahwa panitia dapat mengalihkan kursi ini kepada peserta cadangan.')}
            ${alertBox}<div class="actions fm-wide">${btn('Ajukan pengunduran diri','','danger')}</div>
          </form>
        </details>`:done?`<p>Dokumen asli sudah diperiksa pada ${stamp(p,r.completedAt)}.</p>
          <div class="actions fm-wide">${fileBtn(a,'registration','Unduh bukti daftar ulang')}</div>`:
          `<p>${r.releasedAt?'Kursi dilepas oleh panitia pada '+stamp(p,r.releasedAt)+'.':'Panitia akan meninjau status kursi ini.'}</p>`}
    </div>`
}
function complaint(p,c) {
  return `<div class="fm-tight"><div class="between"><strong>${e(c.number)}</strong>${badge(c.status)}</div>
    <span class="small muted">${stamp(p,c.time)}</span>
    <p class="fm-read">${e(c.message)}</p></div>
    ${c.answer?`<div class="notice fm-tight"><span class="small">${e(c.officer)} · ${stamp(p,c.answeredAt)}</span><p class="fm-read">${e(c.answer)}</p></div>`:''}`
}
function detail(ctx,a,complaints) {
  const p=period(ctx,a)
  const draft=a.status==='Draf'
  const canEdit=editable(ctx,p,a)
  const allow=p.mode==='local' && ctx.p.mode==='local'
  const canObject=ctx.now<p.appealClose
  const code=a.assist&&ctx.now<a.assist.until
  const submitted=!draft&&a.number
  render(ctx,`${back('keluarga','Kembali ke keluarga')}
    <div class="between">${title(a.name||'Draf tanpa nama',p.school+' · '+p.year)}
      ${!a.result?badge(a.status):''}
    </div>
    <div class="fm-layout">
      <div class="stack">
        <section class="card stack">
          ${pairs([info('Nomor pendaftaran',e(a.number||'Belum dikirim')),info('Jalur',e(track(p,a)?.name||'')),
            info(submitted?'Dikirim':'Terakhir disimpan',stamp(p,a.submittedAt||a.updatedAt),true)])}
          ${outcome(ctx,a,p)}
          <div class="actions fm-wide">
            ${canEdit?link('form/'+path(a),draft?'Lanjutkan draf':'Perbaiki pengajuan','arrow-right'):''}
            ${submitted?fileBtn(a,'proof','Unduh bukti pendaftaran'):''}
          </div>
        </section>
        ${draft&&canEdit?`<form class="card stack" data-do="assist">
          <h2>Bantuan di loket</h2>
          <p>Tunjukkan kode hanya kepada pendamping di loket sekolah. Kode berlaku 15 menit. Periksa sendiri isian sebelum mengirim.</p>
          ${code?`<div class="notice fm-tight"><strong>Kode loket · ${e(a.assist.code)}</strong><span>Berlaku hingga ${stamp(p,a.assist.until)}</span></div>`:''}
          ${alertBox}<div class="actions fm-wide">${btn(code?'Cabut akses loket':'Buat kode loket','','secondary')}</div>
        </form>`:''}
        <details class="card" ${a.correction?'open':''}><summary>Data dan berkas</summary>
          <div class="stack">${summary(p,a)}${docList(p,a)}</div>
        </details>
        ${history(p,a)}
        ${submitted?`<section class="card stack">
          <h2>Aduan dan keberatan</h2>
          <p class="small muted">${canObject?'Batas pengajuan keberatan':'Masa keberatan berakhir'} · ${stamp(p,p.appealClose)}. Kontak panitia · ${e(p.contact)}</p>
          ${complaints.filter(c=>c.appId===a.id).map(c=>`<div class="fm-section stack">${complaint(p,c)}</div>`).join('')}
          ${allow?`<form class="fm-section stack" data-do="complaint">
            ${note('message',canObject?'Isi aduan atau keberatan':'Isi aduan layanan')}
            ${alertBox}<div class="actions fm-wide">${btn('Kirim aduan','send','secondary')}</div>
          </form>`:''}
        </section>`:''}
      </div>
      <div class="stack">${help(p)}
        <aside class="card stack"><h2>Kotak masuk</h2><a href="#pesan">Lihat pemberitahuan</a></aside>
      </div>
    </div>`)
  for(const form of ctx.root.querySelectorAll('[data-do]')) bind(form,async values=>{
    const action=form.dataset.do
    const data=action==='assist'?{...revision(a),enable:!code}:{id:a.id,reason:values.reason,message:values.message}
    await api(action,data)
    if(!form.isConnected) return
    toast(({assist:code?'Akses loket dicabut.':'Kode loket dibuat.',complaint:'Aduan terkirim.',withdraw:'Pengunduran diri diajukan.',confirmAttendance:'Kehadiran dikonfirmasi.'})[action])
    await ctx.refresh()
  })
}

// Search text stays in memory and never goes to browser storage.
let queueFilter={}
function queue(ctx,apps) {
  const saved=queueFilter.actor===ctx.user.id?queueFilter:{period:ctx.p.id,status:'Diajukan'}
  const options=new Map(ctx.periods.flatMap(p=>p.tracks.map(t=>[t.id,t.name])))
  render(ctx,`<div class="between">${title('Antrean verifikasi','Pengajuan yang paling lama menunggu ditampilkan lebih dulu.')}
    ${btn('Muat ulang','refresh-cw','secondary small','data-refresh')}</div>
    <section class="card stack">
      <form class="fm-search" autocomplete="off">
        <label class="field">Cari pengajuan<input type="search" placeholder="Nama atau nomor" name="query" value="${e(saved.query||'')}"></label>
        ${select('period','Periode',option('','Semua periode',saved.period)+ctx.periods.map(p=>option(p.id,p.year,saved.period)).join(''))}
        ${select('track','Jalur',option('','Semua jalur',saved.track)+Array.from(options,([k,v])=>option(k,v,saved.track)).join(''))}
        ${select('status','Status',option('','Semua status',saved.status)+statuses.map(s=>option(s,s,saved.status)).join(''))}
      </form>
      <div class="between"><span class="small muted" role="status"></span>
        ${btn('Hapus filter','','secondary small','type="button" data-reset')}</div>
      <div data-list class="stack"></div>
    </section>`)
  const form=ctx.root.querySelector('form')
  function filter() {
    const values=Object.fromEntries(new FormData(form))
    queueFilter={actor:ctx.user.id,...values}
    const query=values.query.trim().toLowerCase()
    const filtered=apps.filter(a=>(!values.period||values.period===a.period)&&(!values.track||values.track===a.track)&&
      (!values.status||a.status===values.status)&&(a.name+' '+a.number).toLowerCase().includes(query))
    ctx.root.querySelector('[role="status"]').textContent=filtered.length+' dari '+apps.length+' pengajuan'
    ctx.root.querySelector('[data-list]').innerHTML=filtered.map(a=>{
      const p=period(ctx,a)
      const latest=a.history?.findLast(h=>h.status==='Diajukan')?.time||a.submittedAt
      return `<div class="fm-queue">
        <div class="fm-tight"><strong>${e(a.name)}</strong><span class="small muted">${e(a.number)} · ${stamp(p,latest)}</span>
          ${a.duplicate?'<span class="error small">Tinjau kemiripan data</span>':''}
        </div>
        <div class="fm-tight"><span>${e(track(p,a)?.name||'—')}</span><span class="small muted">${e(p.year)}</span></div>
        <div>${badge(a.status)}</div>
        ${link('periksa/'+path(a),a.status==='Diajukan'?'Periksa':'Lihat','chevron-right','secondary small')}
      </div>`
    }).join('')||'<p class="notice">Tidak ada pengajuan yang cocok dengan filter ini.</p>'
  }
  form.oninput=filter
  form.onsubmit=event=>{event.preventDefault();filter()}
  ctx.root.querySelector('[data-reset]').onclick=()=>{
    for(const el of form.elements) el.value=''
    filter()
  }
  ctx.root.querySelector('[data-refresh]').onclick=()=>ctx.refresh()
  filter()
}
function deadline(p) {
  return `<label class="field">Tenggat perbaikan · ${e(zones[p.zone]||p.zone)}
    <input type="datetime-local" name="deadline" required></label>`
}
function inspect(ctx,a) {
  const p=period(ctx,a)
  const review=a.status==='Diajukan' && p.mode==='local' && ctx.p.mode==='local'
  const docs=track(p,a)?.docs||[]
  const duplicate=a.duplicate?`<section class="warn stack">
    <h3>Tinjau kemiripan data</h3><p>Periksa identitas pada pengajuan berikut. Data tidak digabung otomatis.</p>
    ${a.matches.map(m=>`<span>${e(m.number)} · ${e(m.name)}</span>`).join('')}
    ${check('resolveDuplicate','Saya telah memastikan ini bukan pengajuan ganda.','')}
  </section>`:''
  const decisions=docs.map((d,i)=>{
    const file=a.docs[d.id]
    if(!file) return documentRow(a,d)
    return `<div class="fm-section stack">
      ${documentRow(a,d)}
      <div class="grid">
        ${select('decision'+i,'Penilaian '+d.name,option('','Pilih penilaian')+(a.protectedSeat?['Lengkap','Perbaiki']:['Lengkap','Perbaiki','Ditolak']).map(v=>option(v,v)).join(''),'required')}
        <label class="field">Catatan untuk wali
          <input name="reason${i}" maxlength="1000" placeholder="Wajib jika bermasalah">
        </label>
      </div>
    </div>`
  }).join('')
  render(ctx,`${back('antrean','Kembali ke antrean')}
    <div class="between">${title(a.name,a.number+' · '+p.year+' · Versi '+a.version)}${badge(a.status)}</div>
    <div class="fm-layout">
      <div class="stack">
        <section class="card stack"><h2>Data pengajuan</h2>${summary(p,a)}${corrections(p,a)}</section>
        ${review?`<form class="card stack">
          <h2>Periksa berkas</h2>${decisions||'<p>Tidak ada berkas yang diminta.</p>'}
          ${duplicate}
          <div class="fm-section stack">
            <h2>Keputusan verifikasi</h2>
            ${a.protectedSeat?'<p class="notice">Pemeriksaan ulang tidak membatalkan kursi atau riwayat daftar ulang.</p>':''}
            ${select('status','Status baru',option('','Pilih keputusan')+statuses.slice(1).filter(v=>!a.protectedSeat||v!=='Tidak memenuhi syarat').map(v=>option(v,v)).join(''),'required')}
            <div class="stack" data-correction hidden>
              <p class="muted">Tandai isian yang perlu diperbaiki. Berkas berstatus Perbaiki sudah termasuk dalam permintaan.</p>
              <div class="grid">${fields(p).filter(k=>k!=='track').map(k=>check('fix-'+k,labels[k],'')).join('')}</div>
              ${deadline(p)}
            </div>
            ${note('reason','Alasan keputusan untuk wali (wajib jika bermasalah)',false)}
            ${alertBox}
            <div class="actions fm-wide">${btn('Simpan keputusan','check')}${link('antrean','Batal','','secondary')}</div>
          </div>
        </form>`:`<section class="card stack"><h2>Berkas</h2>${docList(p,a)}</section>`}
      </div>
      <div class="stack">${history(p,a)}${review?'<p class="notice">Nilai setiap berkas sesuai versi yang terlihat. Jika petugas lain sudah memutuskan, muat ulang untuk melihat hasilnya.</p>':''}</div>
    </div>`)
  if(!review) return
  const form=ctx.root.querySelector('form')
  const controls=form.elements
  const update=()=>{
    const fix=controls.status.value==='Perlu perbaikan'
    form.querySelector('[data-correction]').hidden=!fix
    controls.deadline.required=fix
    controls.reason.required=controls.status.value!=='Terverifikasi'
    if(controls.resolveDuplicate) controls.resolveDuplicate.required=controls.status.value==='Terverifikasi'
    docs.forEach((_,i)=>{
      if(controls['reason'+i]) controls['reason'+i].required=controls['decision'+i].value!=='Lengkap'
    })
  }
  let dirty=false
  form.oninput=()=>{dirty=true;update()}
  ctx.guard(()=>dirty)
  update()
  bind(form,async values=>{
    const {status,reason}=values
    const fix=status==='Perlu perbaikan'
    const reviews={}
    for(const [i,d] of docs.entries()) {
      if(!a.docs[d.id]) continue
      const choice=values['decision'+i]
      if((choice==='Perbaiki'&&!fix)||(choice==='Ditolak'&&status!=='Tidak memenuhi syarat')) {
        inputError(controls['decision'+i],'Sesuaikan penilaian dengan keputusan verifikasi.')
        return
      }
      reviews[d.id]={status:choice,reason:values['reason'+i]}
    }
    const targets=fields(p).filter(k=>values['fix-'+k])
    if(fix&&!targets.length&&!Object.values(reviews).some(v=>v.status==='Perbaiki')) {
      inputError(controls.status,'Tandai sedikitnya satu isian atau berkas yang perlu diperbaiki.')
      return
    }
    await api('review',{...revision(a),status,reason,reviews,fields:fix?targets:[],
      deadline:fix?epoch(values.deadline,p.zone):undefined,resolveDuplicate:!!values.resolveDuplicate})
    dirty=false
    if(!form.isConnected) return
    toast('Keputusan tersimpan.')
    go('antrean')
  })
}

function complaintDesk(ctx,apps,complaints) {
  const expired=apps.filter(a=>a.status==='Perlu perbaikan' && a.correction.deadline<=ctx.now)
  const inbox=complaints.map(c=>{
    const a=apps.find(item=>item.id===c.appId)
    if(!a) return ''
    const p=period(ctx,a)
    const open=c.status==='Terbuka'
    const accept=open&&['Terverifikasi','Tidak memenuhi syarat'].includes(a.status)&&c.time<p.appealClose&&!a.documentsPurgedAt
    return `<article class="card stack">
      <div class="fm-tight"><h3>${e(a.name)}</h3><span class="small muted">${e(a.number)} · ${e(a.status)} · ${e(p.year)}</span></div>
      ${complaint(p,c)}
      ${open?`<form data-complaint="${e(c.id)}" class="stack">
        ${note('answer','Jawaban panitia')}
        ${accept?check('accept','Terima keberatan dan buka pemeriksaan baru. '+(a.published?'Hasil resmi tetap berlaku. Pelepasan kursi jalur ini ditunda sampai keputusan baru disahkan.':'Usulan seleksi perlu disusun dan disahkan kembali.'),''):''}
        ${alertBox}
        <div class="actions fm-wide">${btn('Kirim jawaban','send')}</div>
      </form>`:''}
    </article>`
  })
  const cards=expired.map((a,index)=>{
    const p=period(ctx,a)
    return `<form class="card stack" data-expired="${index}">
      <div class="fm-tight"><h3>${e(a.name)}</h3><span class="muted small">${e(a.number)} · ${e(p.year)}</span></div>
      ${corrections(p,a)}
      ${select('resolution','Tindak lanjut',option('','Pilih keputusan')+option('extend','Perpanjang tenggat')+(a.protectedSeat?'':option('reject','Tidak memenuhi syarat')),'required')}
      <div data-new hidden>${deadline(p)}</div>
      ${note('reason','Alasan keputusan untuk wali')}${alertBox}
      <div class="actions fm-wide">${btn('Simpan keputusan','check')}</div>
    </form>`
  }).join('')
  const closed=inbox.filter((_,i)=>complaints[i].status!=='Terbuka')
  render(ctx,`${title('Aduan dan tenggat','Tinjau keberatan wali serta perbaikan yang sudah melewati tenggat.')}
    <div class="grid">
      <section class="stack"><h2>Aduan terbuka</h2>
        ${inbox.filter((_,i)=>complaints[i].status==='Terbuka').join('')||'<p class="notice">Tidak ada aduan terbuka.</p>'}
        ${closed.length?`<details><summary>Riwayat jawaban (${closed.length})</summary><div class="stack">${closed.reverse().join('')}</div></details>`:''}
      </section>
      <section class="stack"><h2>Perbaikan lewat tenggat</h2>${cards||'<p class="notice">Tidak ada perbaikan lewat tenggat.</p>'}</section>
    </div>`)
  for(const form of ctx.root.querySelectorAll('form')) {
    const a=expired[form.dataset.expired]
    if(a) {
      form.elements.resolution.onchange=()=>{
        const extend=form.elements.resolution.value==='extend'
        form.querySelector('[data-new]').hidden=!extend
        form.elements.deadline.required=extend
      }
      form.elements.resolution.onchange()
    }
    bind(form,async values=>{
      if(a) await api('expired',{...revision(a),reason:values.reason,
        deadline:values.resolution==='extend'?epoch(values.deadline,period(ctx,a).zone):undefined})
      else await api('answer',{id:form.dataset.complaint,answer:values.answer,accept:!!values.accept})
      if(!form.isConnected) return
      toast(a?'Keputusan tersimpan.':'Jawaban terkirim.')
      await ctx.refresh()
    })
  }
}

function kiosk(ctx,a,code) {
  const p=a?period(ctx,a):ctx.p
  const keys=fields(p).filter(k=>!['nik','nisn'].includes(k))
  render(ctx,`${title('Pendampingan di loket','Gunakan satu sesi untuk satu keluarga.')}
    <div class="fm-layout">
      <form class="card stack" autocomplete="off">
        ${a?`<h2>Lengkapi draf</h2>
          <div class="fm-status" role="status" data-saved>${icon('check',15)} Tersimpan · ${stamp(p,a.updatedAt)}</div>
          <div class="grid">${keys.map(k=>field(k,a,p,'')).join('')}</div>
          <div class="stack" data-track aria-live="polite">${trackInfo(p,a,a.track)}</div>
          <p class="notice">Perubahan jalur dapat mengubah berkas wajib. Pastikan wali menyetujui perubahan.</p>
        `:`<h2>Buka draf wali</h2>
          <label class="field">Kode loket dari wali
            <input type="text" name="code" inputmode="numeric" maxlength="10" pattern="[0-9]{10}" title="Masukkan 10 digit kode loket." required>
          </label>`}
        ${alertBox}
        <div class="actions fm-wide">
          ${btn(a?'Simpan draf':'Buka draf',a?'check':'arrow-right')}
          ${btn('Akhiri sesi','','secondary','type="button" data-end')}
        </div>
      </form>
      <aside class="card stack"><h2>Batas pendampingan</h2>
        <p>Wali membuat kode loket melalui detail draf. Kode berlaku 15 menit.</p>
        <p>Wali sendiri yang memeriksa isian, melengkapi identitas, mengunggah berkas, dan mengirim pengajuan.</p>
        <p>Setelah layanan selesai, pilih <strong>Akhiri sesi</strong> sebelum beralih keluarga.</p>
      </aside>
    </div>`)
  const form=ctx.root.querySelector('form')
  let dirty=false
  ctx.guard(()=>dirty)
  let requestId=crypto.randomUUID()
  if(a) {
    form.elements.track.onchange=event=>{
      form.querySelector('[data-track]').innerHTML=trackInfo(p,a,event.target.value)
    }
    form.oninput=()=>{
      dirty=true
      requestId=crypto.randomUUID()
      const status=form.querySelector('[role="status"]')
      status.removeAttribute('data-saved')
      status.textContent='Perubahan belum tersimpan'
    }
  }
  form.querySelector('[data-end]').onclick=()=>ctx.logout()
  bind(form,async values=>{
    const response=a ? await api('save',{...revision(a),code,requestId,fields:Object.fromEntries(keys.map(k=>[k,values[k]]))}) :
      await api('desk',{code:values.code})
    if(!form.isConnected) return
    if(a) toast('Draf tersimpan. Minta wali memeriksa isian.')
    kiosk(ctx,response.app,code||values.code)
  },err=>{
    if(!err.status||err.status>=500) form.querySelector('button:not([type="button"])').textContent='Coba lagi'
  })
}

export async function family(ctx) {
  const {page,id,user}=ctx
  if(user.role==='pendamping'&&page==='loket') return kiosk(ctx)
  if(user.role==='ketua'&&page==='aduan') {
    const {apps,complaints}=await api('complaints')
    return complaintDesk(ctx,apps,complaints)
  }
  if(user.role==='verifikator'&&['antrean','periksa'].includes(page)) {
    const {apps}=await api('queue')
    if(page==='antrean') return queue(ctx,apps)
    const a=apps.find(a=>a.id===id)
    if(a) return inspect(ctx,a)
  }
  if(user.role==='wali') {
    if(page==='form'&&!id) return consent(ctx)
    const {apps,complaints}=await api('family')
    if(page==='keluarga') return dashboard(ctx,apps)
    if(page==='pesan') return render(ctx,`${back('keluarga','Kembali ke keluarga')}${title('Kotak masuk')}
      <div class="fm-layout"><section class="card">${messages(ctx,apps)}</section>${help(ctx.p)}</div>`)
    const a=apps.find(a=>a.id===id)
    if(a&&page==='form'&&editable(ctx,period(ctx,a),a)) return wizard(ctx,a)
    if(a&&['form','detail'].includes(page)) return detail(ctx,a,complaints)
  }
  render(ctx,`<p class="notice">Halaman atau pengajuan tidak ditemukan.</p>`)
}
