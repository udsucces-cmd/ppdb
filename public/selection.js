import {api, esc as e, date, local, epoch, toast, icon, badge, csv} from './ui.js'

const menus = {
  seleksi:['Seleksi murid','selectionView'],
  daftarulang:['Daftar ulang','registrations'],
  laporan:['Laporan penerimaan','report']
}
const decisions = ['Diterima','Cadangan','Tidak diterima']
const stages = {locked:'Daftar dikunci', proposed:'Menunggu pengesahan', approved:'Disahkan', published:'Sudah terbit'}
const option = (key,label,current) => `<option value="${e(key)}" ${key===current?'selected':''}>${e(label)}</option>`
const when = (ms,p) => e(date(ms,p.zone))
const checked = label => `<label class="fm-check"><input type="checkbox" required><span>${label}</span></label>`
const finish = (text,glyph='check') => `<div class="error" role="alert" tabindex="-1"></div>
  <div class="actions"><button type="submit" class="btn">${icon(glyph,17)}${text}</button></div>`
const note = (name,title,value='',length=500,optional=false) => `<label class="field">${title}
  <textarea rows="2" name="${name}" maxlength="${length}" ${optional?'':'required'}>${e(value)}</textarea></label>`
const person = a => `<div class="fm-tight"><strong>${e(a.name)}</strong><span class="small muted">${e(a.number)}</span></div>`
const info = (key,value) => `<div><dt>${key}</dt><dd>${e(value)}</dd></div>`
const panel = content => `<section class="card stack">${content}</section>`

function editor(applicants,list,p) {
  const entries = new Map(list.entries?.map(row => [row.id,row]))
  const items = applicants.map(a => {
    const old = { ...(entries.get(a.id) ?? a.old ?? {}) }
    if (a.ineligible) old.decision = decisions[2]
    const rejected = old.decision === decisions[2]
    return `<div class="fm-section stack" data-app="${e(a.id)}">
      <div class="fm-queue">
        <div>${person(a)}${a.released?badge('Kursi telah dilepas'):a.seat?badge(a.seat):a.old?badge(a.old.decision):''}</div>
        <label class="field">Urutan
          <input type="number" inputmode="numeric" name="rank" required min="1" max="${applicants.length}"
            value="${e(old.rank ?? '')}"></label>
        <label class="field">Nilai atau ukuran
          <input name="score" required maxlength="80" value="${e(old.score ?? '')}"></label>
        <label class="field">Keputusan
          <select name="decision" required ${a.seat||a.ineligible?'disabled':''}><option value="">Pilih hasil</option>
          ${decisions.map(k => option(k,k,old.decision)).join('')}</select></label>
      </div>
      <label class="field" ${rejected?'':'hidden'}>Alasan dan arahan yang dapat dibaca wali
        <input name="reason" maxlength="500" ${rejected?'required':''} value="${e(old.reason ?? '')}"></label>
    </div>`
  }).join('')
  return `<form class="card stack" data-action="proposeSelection">
    <h2>${list.entries?'Revisi usulan':'Susun urutan dan hasil'}</h2>
    <p class="small muted">Isi urutan sesuai aturan sekolah. Mulai dari peringkat 1, lalu lanjutkan ke cadangan dan peserta yang tidak diterima.</p>
    ${items}
    ${note('basis','Dasar keputusan',list.basis,1500)}
    ${note('tieBreak','Dasar pemecah seri jika nilai di batas keputusan sama',list.tieBreak,1000,true)}
    ${note('minutes','Berita acara rapat dewan guru',list.minutes,5000)}
    ${list.replaces?`<label class="field">Tenggat daftar ulang untuk penerima baru (${e(p.zone)})
      <input type="datetime-local" name="newDeadline" value="${e(local(list.newDeadline??p.regClose,p.zone))}">
      <span class="small muted">Ubah bila jadwal sebelumnya sudah berakhir dan ada penerima baru. Tenggat peserta lama tetap.</span>
    </label>`:''}
    <p class="notice small" data-summary aria-live="polite"></p>
    ${list.entries?'<p class="warn">Mengirim perubahan mewajibkan pengesahan ulang.</p>':''}
    ${checked('Saya sudah memeriksa urutan, hasil, dan kuota sebelum mengajukan daftar ini.')}
    ${finish('Ajukan ke kepala sekolah','send')}
  </form>`
}

function proposal(p,t,list,applicants,total) {
  const people = new Map(applicants.map(a => [a.id,a]))
  const stats = decisions.map(key => list.entries.filter(row => row.decision === key && !row.released).length)
  const details = list.entries.map(row => `<div class="fm-section stack">
    <div class="between">
      <div class="row"><span class="fm-medallion">${e(row.rank)}</span>${person(people.get(row.id))}</div>
      <div class="row"><span class="small muted">Nilai ${e(row.score)}</span>${badge(row.released?'Riwayat kursi dilepas':row.decision)}</div>
    </div>
    ${row.reason?`<p class="small">${e(row.reason)}</p>`:''}
    <details data-history="${e(row.id)}"><summary class="small">Riwayat keputusan</summary><div role="status"></div></details>
  </div>`).join('')
  return panel(`<h2>${list.stage==='published'?'Keputusan saat diterbitkan':'Daftar usulan'}</h2>
    <div class="notice">${stats[0]} dari ${t.quota} kursi jalur terisi · ${stats[1]} cadangan · ${stats[2]} tidak diterima</div>
    <dl class="fm-summary">
      ${info('Dasar keputusan',list.basis)}
      ${info('Pemecah seri',list.tieBreak || 'Tidak digunakan')}
      ${info('Berita acara rapat',list.minutes)}
      ${info('Daya tampung sekolah',total.quota+' kursi')}
      ${list.newDeadline?info('Tenggat penerima baru',date(list.newDeadline,p.zone)):''}
      ${list.decree?info('Nomor keputusan',list.decree)+info('Tanggal disahkan',date(list.approvedAt,p.zone)):''}
    </dl>${details}`)
}

function ranking({user},p,t,{applicants,list,block,total,replacing}) {
  const chair = user.role === 'ketua'
  const header = panel(`<div class="between">
    <h2>${e(t.name)}</h2>${badge(list?stages[list.stage]:'Belum dikunci')}
    </div>
    <div class="row"><strong>${applicants.length} peserta</strong>
      <span class="muted small">Kuota ${t.quota} kursi · ${total.occupied} dari ${total.quota} kursi sekolah aktif</span>
    </div>
    <p class="small muted">Pengumuman ${when(p.announce,p)}${list?` · Versi ${list.version}`:''}</p>
    ${replacing?`<p class="notice">Penetapan ulang setelah keberatan. Keputusan ${e(replacing)} masih berlaku. Pertahankan kursi dan urutan cadangan yang sah. Kepala sekolah perlu mencatat nomor keputusan baru.</p>`:''}
    ${block?`<p class="warn">${e(block)}</p>`:''}`)
  if (!list) {
    const action = !chair ? '<p>Menunggu usulan dari ketua panitia.</p>'
      : !block && applicants.length ? `<form class="stack" data-action="lockSelection">
        <p class="muted small">Perubahan peserta atau aturan sebelum pengumuman akan membatalkan kunci dan pengesahan.</p>
        ${finish('Kunci daftar peserta','lock')}</form>` : ''
    return header + panel(`<h2>Daftar peserta</h2>
      ${applicants.map(a=>`<div class="fm-section">${person(a)}</div>`).join('') || '<p class="muted">Belum ada peserta terverifikasi di jalur ini.</p>'}
      ${action}`)
  }
  let html = header
  if (list.entries) html += proposal(p,t,list,applicants,total)
  if (list.stage === 'published') return html
  if (chair) {
    const form = editor(applicants,list,p)
    html += list.entries ? `<details><summary>Revisi daftar usulan</summary>${form}</details>` : form
  } else if (list.stage === 'proposed') {
    html += `<form class="card stack" data-action="approveSelection">
      <h2>Pengesahan kepala sekolah</h2>
      <label class="field">Nomor keputusan<input name="decree" required maxlength="120"></label>
      ${checked('Daftar, kuota, dan berita acara sudah saya periksa. Saya menyetujui penerbitan sesuai jadwal.')}
      ${finish('Sahkan hasil seleksi')}
    </form>`
  } else if (list.stage === 'locked') html += panel('<p>Ketua panitia sedang menyusun urutan dan dasar keputusan.</p>')
  return html
}

function registration(ctx,p,t,{seats,next,publication}) {
  const chair = ctx.user.role==='ketua'
  const headline = chair?'Pemantauan kursi':'Pemeriksaan dokumen asli'
  const rows = seats.map(a => {
    const r = a.registration
    let extra = ''
    if (r.status === 'Menunggu pemeriksaan' && !chair) {
      extra = `<details><summary>Periksa dokumen</summary>
        <form class="stack" data-action="inspectOriginals" data-id="${e(a.id)}">
          <p class="notice small">${e(p.originals)}</p>
          ${note('note','Catatan pemeriksaan')}
          ${checked('Semua dokumen asli yang disyaratkan lengkap dan sudah saya periksa.')}
          ${finish('Selesaikan daftar ulang')}
        </form>
      </details>`
    }
    if (chair && publication && ['Mengundurkan diri','Lewat tenggat'].includes(r.status)) {
      extra = `<details><summary>Tinjau pelepasan kursi</summary>
        <form class="stack" data-action="releaseSeat" data-id="${e(a.id)}">
          ${r.reason?`<p>Alasan wali · ${e(r.reason)}</p>`:''}
          ${next ? `<aside class="notice stack"><strong>Cadangan berikutnya · Urutan ${e(next.rank)}</strong>${person(next)}</aside>
            <label class="field">Tenggat baru (${e(p.zone)})<input type="datetime-local" name="deadline" required></label>`
            : '<p class="warn">Tidak ada cadangan. Kursi akan kosong setelah disetujui.</p>'}
          ${note('reason','Dasar persetujuan panitia')}
          ${checked('Saya menyetujui pelepasan kursi ini setelah memeriksa status peserta.')}
          ${finish(next?'Lepas dan alihkan kursi':'Lepas kursi')}
        </form>
      </details>`
    }
    return `<div class="fm-section stack" data-candidate="${e(a.name+' '+a.number)}">
      <div class="between">${person(a)}${badge(r.status)}</div>
      <p class="muted small">${r.completedAt?'Selesai '+when(r.completedAt,p):'Tenggat '+when(r.deadline,p)}</p>
      ${extra}</div>`
  }).join('')
  return panel(`<div class="between"><h2>${headline}</h2>${badge(t.name)}</div>
    ${chair && !publication && seats.length?'<p class="warn">Pelepasan kursi ditunda selama penetapan ulang.</p>':''}
    <p class="small muted">${chair?'Kursi tetap aktif sampai pelepasan disetujui panitia.':'Daftar ini memuat peserta yang telah mengonfirmasi kehadiran.'}</p>
    ${seats.length ? `<label class="field">Cari nama atau nomor<input data-search type="search" placeholder="Ketik nama atau nomor pendaftaran"></label>
      <p class="small muted" data-counter role="status">${seats.length} peserta</p>` : '<p>Belum ada peserta untuk ditampilkan.</p>'}
    ${rows}`)
}

const daily = {
  submitted:'Total pengajuan', today:'Masuk hari ini', pending:'Antrean', correction:'Perbaikan', verified:'Terverifikasi',
  ineligible:'Tidak memenuhi syarat'
}
const seatLabels = {
  quota:'Daya tampung', occupied:'Kursi aktif', empty:'Kursi kosong', done:'Daftar ulang selesai',
  reserves:'Cadangan', rejected:'Tidak diterima', withdrawn:'Mundur', expired:'Lewat tenggat',
  released:'Dilepas', accepted:'Pernah diterima'
}
const reportFields = {routing:'Penyaluran',problems:'Kendala',followup:'Tindak lanjut',updates:'Pembaruan data'}

function counts(row,keys) {
  return `<dl class="fm-summary">${Object.entries(keys).filter(([key])=>row[key]!=null).map(([key,title]) => info(title,row[key])).join('')}</dl>`
}
function reports({user},p,data) {
  const {rows,total,notes,archived} = data
  const extended = user.role !== 'verifikator'
  const exportButton = '<button type="button" data-export class="btn secondary small">'+icon('download',17)+' Unduh CSV</button>'
  const snapshot = panel(`<div class="between"><h2>Ringkasan sekolah</h2>${extended?exportButton:''}</div>
    <p class="muted small">${when(data.time,p)} · Draf tidak dihitung.</p>
    <div class="notice">${counts(total,daily)}</div>
    ${extended?`<h3>Rekap kursi</h3>${counts(total,seatLabels)}
      <p class="muted small">Kursi aktif mencakup murid yang sudah daftar ulang dan peserta yang masih menunggu persetujuan pelepasan.</p>`:''}`)
  const lanes = panel(`<h2>Rincian per jalur</h2>
    ${rows.map(row => `<details class="fm-section">
      <summary>${e(row.name)} · ${row.submitted} pengajuan${extended?` · ${row.occupied}/${row.quota} kursi aktif`:''}</summary>
      ${counts(row,extended?{...daily,...seatLabels}:daily)}</details>`).join('')}`)
  if (!extended) return snapshot+lanes
  const closing = `<h2>Laporan akhir</h2>
    <p class="notice">${data.complaints} aduan masuk · ${data.open} masih terbuka</p>
    <dl class="fm-summary">
      ${info('Pendaftaran',date(p.open,p.zone)+' – '+date(p.close,p.zone))}
      ${info('Pengumuman',date(p.announce,p.zone))}
      ${info('Daftar ulang',date(p.regOpen,p.zone)+' – '+date(p.regClose,p.zone))}
      ${info('Batas keberatan',date(p.appealClose,p.zone))}
    </dl>`
  if (archived) return snapshot+lanes+panel(closing+'<p>Periode telah diarsipkan. Hanya rekap angka yang disimpan.</p>')
  const form = user.role==='ketua'
    ? `<form class="stack" data-action="updateReport">
        <p class="small muted">Isi ringkasan tanpa menyebut identitas anak atau wali. Simpan sebelum mengunduh laporan.</p>
        <div class="grid">${Object.entries(reportFields).map(([k,v]) => note(k,v,notes[k],2000)).join('')}</div>
        ${finish('Simpan catatan laporan')}
      </form>`
    : `<dl class="fm-summary">${Object.entries(reportFields).map(([k,v]) => info(v,notes[k] || 'Belum dicatat')).join('')}</dl>`
  return snapshot+lanes+panel(closing+form)
}

function bindEditor(form) {
  const inputs = form.querySelectorAll('[data-app]')
  function preview() {
    const tally = decisions.map(key => [...inputs].filter(row => row.querySelector('select').value === key).length)
    form.querySelector('[data-summary]').textContent =
      `${tally[0]} diterima · ${tally[1]} cadangan · ${tally[2]} tidak diterima`
  }
  for (const row of inputs) {
    const select = row.querySelector('select')
    select.onchange = () => {
      const show = select.value===decisions[2]
      const reason = row.querySelector('[name="reason"]')
      reason.required = show
      reason.closest('label').hidden = !show
      preview()
    }
  }
  preview()
}

function fields(form,p,result) {
  const values = Object.fromEntries(new FormData(form))
  switch(form.dataset.action) {
    case 'approveSelection': return {decree:values.decree}
    case 'proposeSelection': {
      const entries = [...form.querySelectorAll('[data-app]')].map(row => {
        const get = name => row.querySelector(`[name="${name}"]`).value
        return {id:row.dataset.app,rank:Number(get('rank')),score:get('score'),decision:get('decision'),reason:get('reason')}
      })
      return { entries, basis:values.basis, tieBreak:values.tieBreak, minutes:values.minutes,
        newDeadline:values.newDeadline ? epoch(values.newDeadline,p.zone) : null }
    }
    case 'inspectOriginals': return {id:form.dataset.id,note:values.note,complete:true}
    case 'releaseSeat': return {id:form.dataset.id,reason:values.reason,approved:true,publication:result.publication,nextId:result.next?.id ?? null,
      deadline:result.next?epoch(values.deadline,p.zone):null}
    case 'updateReport': return {...values,version:result.notes.version}
    default: return {}
  }
}

function wire(ctx,p,params,result) {
  const root = ctx.root
  const unsaved = new Set()
  ctx.guard?.(() => unsaved.size > 0)
  const discard = () => !unsaved.size || confirm('Ada isian yang belum tersimpan. Buang perubahan ini?')
  for (const item of root.querySelectorAll('[data-history]')) {
    item.ontoggle = async () => {
      if (!item.open) return
      const body = item.querySelector('[role="status"]')
      body.textContent='Memuat riwayat…'
      try {
        const {events} = await api('decisionHistory',{...params,id:item.dataset.history})
        body.innerHTML = '<ol class="fm-events small">'+events.map(x=>
          `<li><strong>${e(x.title)}</strong><p class="muted">${when(x.time,p)}</p>
          ${x.note?`<p>${e(x.note)}</p>`:''}${x.deadline?`<p>Tenggat ${when(x.deadline,p)}</p>`:''}</li>`).join('')+'</ol>'
      } catch(err) { body.textContent = err.message }
    }
  }
  const search = root.querySelector('[data-search]')
  if (search) search.oninput = () => {
    const query = search.value.trim().toLowerCase()
    let count = 0
    for (const row of root.querySelectorAll('[data-candidate]')) {
      row.hidden = !row.dataset.candidate.toLowerCase().includes(query)
      if (!row.hidden) count++
    }
    root.querySelector('[data-counter]').textContent = count+' peserta'
  }
  const exporter = root.querySelector('[data-export]')
  if (exporter) exporter.onclick = async () => {
    exporter.disabled = true
    try { await csv('exportReport',params) }
    catch(err) { toast(err.message,'error') }
    finally { exporter.disabled = false }
  }
  for (const form of root.querySelectorAll('form[data-action]')) {
    const action = form.dataset.action
    if (action==='proposeSelection') bindEditor(form)
    form.addEventListener('input',()=>unsaved.add(form))
    form.onsubmit = async event => {
      event.preventDefault()
      if ([...unsaved].some(other=>other!==form) &&
        !confirm('Isian peserta lain belum disimpan. Lanjutkan dan buang isian peserta lain?')) return
      const alert = form.querySelector('[role="alert"]')
      const submit = form.querySelector('[type="submit"]')
      if (submit.disabled) return
      submit.disabled = true
      alert.textContent = ''
      try {
        const revision = result.list ? {listId:result.list.id,version:result.list.version} : {}
        await api(action,{...params,...revision,...fields(form,p,result)})
        unsaved.clear()
        toast('Perubahan tersimpan.')
        await ctx.refresh()
      } catch(err) {
        alert.textContent = err.message
        alert.focus()
      } finally { submit.disabled = false }
    }
  }
  return discard
}

export async function selection(ctx) {
  const {root,page,user} = ctx
  const [title,action] = menus[page]
  const periods = ctx.periods.filter(p=>p.mode==='local')
  if (!periods.length) {
    root.innerHTML = panel(`<h1>${title}</h1><p>Layanan ini dikelola melalui portal daerah.</p>`)
    return
  }
  const key = 'ppdb-selection-'+user.id
  const p = periods.find(p => p.id === sessionStorage.getItem(key)) ??
    periods.find(p => p.id===ctx.p.id) ?? periods[0]
  const t = p.tracks.find(t => t.id === sessionStorage.getItem(key+p.id)) ?? p.tracks[0]
  const showTracks = page!=='laporan'
  const params = {period:p.id,...(showTracks?{track:t.id}:{})}
  const result = await api(action,params)
  const body = page==='seleksi'?ranking(ctx,p,t,result):
    page==='daftarulang'?registration(ctx,p,t,result):reports(ctx,p,result)
  root.innerHTML = `<div class="fm stack">
    <div class="between"><h1>${title}</h1><button class="btn small secondary" type="button" data-refresh>
      ${icon('refresh-cw',16)}Muat ulang</button></div>
    <div class="${showTracks?'grid':'stack'}">
      <label class="field">Periode
        <select data-period>${periods.map(x=>option(x.id,x.level+' · '+x.year,p.id)).join('')}</select>
      </label>
      ${showTracks?`<label class="field">Jalur
        <select data-track>${p.tracks.map(x=>option(x.id,x.name,t.id)).join('')}</select>
      </label>`:''}
    </div>${body}</div>`
  const discard = wire(ctx,p,params,result)
  const rerender = () => ctx.refresh().catch(err => toast(err.message,'error'))
  root.querySelector('[data-refresh]').onclick = () => { if (discard()) rerender() }
  root.querySelector('[data-period]').onchange = event => {
    if (!discard()) { event.target.value=p.id; return }
    sessionStorage.setItem(key,event.target.value)
    rerender()
  }
  if (showTracks) root.querySelector('[data-track]').onchange = event => {
    if (!discard()) { event.target.value=t.id; return }
    sessionStorage.setItem(key+p.id,event.target.value)
    rerender()
  }
}
