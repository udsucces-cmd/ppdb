import { createApp } from '../server.mjs'
import { seed } from '../lib/auth.mjs'
import { once } from 'node:events'
import { mkdtempSync, readdirSync, unlinkSync, rmdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { authorize, receipt, retrieve, validateUpload } from '../lib/files.mjs'
import { selection } from '../lib/selection.mjs'
import { retain } from '../lib/retention.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { applications, tickApplications } from '../lib/applications.mjs'
import { id, initialState } from '../lib/core.mjs'

const minute = 60000
const close = Date.parse('2027-06-15T15:00:00+08:00')
const deadline = close + 120 * minute
const wali = { id:'a', role:'wali', contact:'satu@example.org', name:'Mawar' }
const lain = { id:'b', role:'wali', contact:'berbeda@example.org', name:'Melati' }
const verifier = { id:'v1', role:'verifikator', name:'Petugas A' }
const chair = { id:'k', role:'ketua', name:'Ketua' }
const helper = { id:'l', role:'pendamping', name:'Loket' }
const fields = {
  name:'Dinda', birth:'2014-10-08', school:'SD Utama', address:'Jalan Pagi',
  guardian:'Mawar', relation:'Ibu', track:'domisili'
}
const full = { status:'Lengkap' }
const verified = { status:'Terverifikasi', reviews:{akta:full, kk:full} }
const correction = {
  status:'Perlu perbaikan', reason:'Cek tanggal lahir dan akta.', fields:['birth'], deadline,
  reviews:{akta:{status:'Perbaiki', reason:'Foto terpotong.'},kk:full}
}
const file = (meta={}) => ({ id:id(), fileName:'akta.png', type:'image/png', size:4096, ...meta })
const revision = ({id,version}) => ({id,version})

function setup() {
  let now = close - 60 * minute
  const s = initialState(now)
  const p = s.periods[0]
  p.close = close
  s.users.push(wali,lain,verifier,chair,helper)
  const run = (action,b={},user=wali,file) => applications({ s, user, action, b, now, file })
  const edit = (action,a,b={},user=wali,file) => run(action,{ ...revision(a),...b },user,file).app
  const save = (a,fields,user) => edit('save',a,{ fields },user)
  const upload = (a,doc,user,metadata=file()) => edit('upload',a,{ doc },user,metadata)
  const submit = (a,user) => edit('submit',a,{ confirmed:true },user)
  const consent = (user,requestId=id()) => run('consent',{consent:true,privacyVersion:p.version,requestId},user).app
  const prepared = (extras={},user=wali) => {
    const a = save(consent(user),{...fields,...extras},user)
    return upload(upload(a,'akta',user),'kk',user)
  }
  const review = (a,choice=verified,user=verifier) => edit('review',a,choice,user)
  const setTime = time => { now=time; tickApplications(s,now) }
  return { s, p, run, edit, save, consent, prepared, upload, submit, review, setTime }
}

test('U01 · Mode portal menolak draf, unggahan dan pengiriman lokal', () => {
  const { s,p,consent,upload,submit,prepared } = setup()
  const a = prepared()
  p.mode = 'portal'
  const before = structuredClone(s)
  assert.throws(()=>consent(), /portal daerah/)
  assert.throws(()=>upload(a,'akta'), /portal daerah/)
  assert.throws(()=>submit(a), /portal daerah/)
  assert.deepEqual(s,before)
})

test('U02 · Respons simpan terputus, permintaan ulang tidak mengubah draf anak pertama', () => {
  const { s,consent,save,run } = setup()
  const first = save(consent(),{name:'Dinda'})
  const key = id()
  const second = consent(wali,key)
  assert.equal(consent(wali,key).id, second.id)
  const request = { ...revision(second), requestId:id(), fields:{name:'Dimas'} }
  run('save',request)
  const retry = run('save',request)
  assert.equal(retry.app.name,'Dimas')
  assert.throws(()=>run('save',{...request,fields:{name:'Dina'}}),{status:409})
  assert.equal(retry.app.version,second.version + 1)
  assert.equal(s.apps.length,2)
  assert.deepEqual(run('family').apps[0],first)
  assert.throws(()=>save(second,{name:'Nama lama'}), /Muat ulang/)
})

test('U03 · Tolak tanpa persetujuan, data tak diminta, metadata berkas salah dan ukuran berlebih', () => {
  const { s,run,consent,save,upload } = setup()
  assert.throws(()=>run('consent',{requestId:id(),privacyVersion:1,consent:false}), /privasi/)
  assert.throws(()=>run('consent',{requestId:id(),privacyVersion:0,consent:true}), /privasi/)
  assert.equal(s.apps.length,0)
  const a = save(consent(),{track:'domisili'})
  assert.equal(s.apps[0].consent.owner,wali.id)
  assert.throws(()=>save(a,{birth:'2014-02-30'}), /lahir/)
  assert.throws(()=>save(a,{nik:'1234567890123456'}), /tidak berlaku/)
  assert.throws(()=>upload(a,'akta',wali,file({type:'text/plain'})), /JPG/)
  assert.throws(()=>upload(a,'kk',wali,file({size:5*1024*1024+1})), /5 MB/)
  assert.deepEqual(s.apps[0].docs,{})
})

test('U04 · Kirim ulang dengan versi asal mengembalikan satu nomor, termasuk sesudah tutup', () => {
  const { s,p,prepared,submit,setTime } = setup()
  setTime(p.open - 1)
  assert.throws(()=>prepared(), /belum dibuka/)
  setTime(p.open)
  const a = prepared()
  const sent = submit(a)
  assert.ok(sent.number)
  assert.equal(sent.submittedAt,p.open)
  setTime(close)
  assert.deepEqual(submit(a),sent)
  assert.equal(s.lastNumber,1)
  assert.equal(s.apps[0].versions.length,1)
})

test('U05 · Batas 15.00 dan 17.00, hanya isian dan berkas yang ditandai dapat dikoreksi', () => {
  const { s,prepared,submit,review,save,upload,setTime,run,edit } = setup()
  let a = review(submit(prepared()),correction)
  const b = review(submit(prepared({name:'Tika'})),correction)
  const c = prepared({name:'Rio'})
  assert.equal(s.inbox[0].deadline,deadline)
  setTime(close)
  assert.throws(()=>submit(c), /ditutup/)
  setTime(close+minute)
  assert.throws(()=>save(a,{address:'Jalan Baru'}), /tidak diminta/)
  assert.throws(()=>upload(a,'kk'), /tidak diminta/)
  a = save(a,{birth:'2014-10-11'})
  assert.throws(()=>submit(a), /Ganti semua/)
  const corrected = submit(upload(a,'akta'))
  assert.equal(corrected.number,a.number)
  assert.equal(corrected.status,'Diajukan')
  assert.equal(s.apps[0].versions[1].docs.akta.review.status,'Perbaiki')
  assert.equal(corrected.docs.akta.review,null)
  setTime(deadline)
  assert.throws(()=>upload(b,'akta'), /Tenggat/)
  const listed = run('complaints',{},chair).apps.find(app=>app.id===b.id)
  assert.equal(listed.correction.expired,true)
  setTime(deadline+1)
  assert.equal(s.audit.filter(row=>row.action==='eskalasi-perbaikan').length,1)
  const extension = edit('expired',b,{deadline:deadline+minute,reason:'Gangguan jaringan'},chair)
  assert.equal(upload(extension,'akta').correction.deadline,deadline+minute)
})

test('U06 · Dua verifikator menilai versi identik, hanya keputusan pertama disimpan', () => {
  const { s,prepared,submit,review,save } = setup()
  const a = submit(prepared())
  assert.throws(()=>save(a,{name:'Baru'}), /dikunci/)
  assert.throws(()=>review(a,{...verified,reviews:{kk:full}}), /setiap berkas/)
  review(a)
  assert.throws(()=>review(a,correction,{...verifier,id:'v2'}), {status:409})
  assert.equal(s.apps[0].status,'Terverifikasi')
  assert.equal(s.apps[0].versions.length,2)
  assert.equal(s.apps[0].versions[1].actor,verifier.id)
})

test('U07 · Wali lain, admin, pendamping dan kepala tidak dapat membaca atau mengubah pengajuan', () => {
  const { prepared,submit,save,run,upload } = setup()
  const a = prepared()
  assert.throws(()=>save(a,{name:'Nama lain'},lain),{status:404,message:'Pengajuan tidak ditemukan.'})
  assert.throws(()=>upload(a,'akta',lain),{status:404})
  assert.throws(()=>submit(a,lain),{status:404})
  submit(a)
  assert.deepEqual(run('family',{},lain),{apps:[],complaints:[]})
  for (const role of ['wali','pendamping','kepala','admin']) {
    assert.throws(()=>run('queue',{},{...lain,role}),{status:403})
  }
})

test('Identitas unik tertahan tanpa menyebut keluarga lain, kemiripan memerlukan peninjauan petugas', () => {
  const { p,s,run,submit,prepared,review } = setup()
  p.nik = true
  const nik='1234567890123456'
  submit(prepared({nik}))
  assert.throws(()=>submit(prepared({name:'Dani',nik},lain),lain),
    {status:409,message:'Identitas sudah terdaftar. Hubungi layanan pemulihan akses.'})
  const possible = submit(prepared({name:'Dinda',nik:'9999999999999999'},lain),lain)
  assert.equal(possible.matches,undefined)
  assert.equal(run('queue',{},verifier).apps[1].duplicate,true)
  assert.throws(()=>review(possible),/ganda/)
  review(possible,{...verified,resolveDuplicate:true})
  assert.equal(s.apps[2].duplicate,false)
  assert.equal(JSON.stringify(s.audit).includes(nik),false)
})

test('Loket hanya dapat mengisi draf yang diizinkan selama 15 menit, persetujuan tetap dari wali', () => {
  const { run,consent,edit,submit,setTime } = setup()
  const a = edit('assist',consent(),{enable:true})
  const { code,until } = a.assist
  const atDesk = run('desk',{code},helper).app
  for (const key of ['contact','nik','nisn','docs','assist']) assert.equal(atDesk[key],undefined)
  assert.throws(()=>run('desk',{code},{...helper,id:'lain'}),{status:403})
  const updated = edit('save',atDesk,{code,fields},helper)
  assert.equal(updated.name,'Dinda')
  assert.throws(()=>submit(updated,helper),{status:403})
  assert.throws(()=>consent(helper),{status:403})
  setTime(until)
  assert.throws(()=>run('desk',{code},helper),{status:403})
})

test('Keberatan diterima membatalkan persetujuan hasil tertunda dan menjaga keputusan lama', () => {
  const { run,review,submit,prepared,s } = setup()
  const a = review(submit(prepared()))
  const { complaint } = run('complaint',{id:a.id,message:'Tinjau ulang.'})
  s.selections.push({id:id(),stage:'approved',period:a.period,track:a.track})
  run('answer',{id:complaint.id,accept:true,answer:'Periksa lagi.'},chair)
  assert.equal(s.apps[0].status,'Diajukan')
  assert.equal(s.apps[0].versions[1].status,'Terverifikasi')
  assert.equal(s.selections.length,0)
  assert.equal(s.selectionHistory.length,1)
  assert.equal(s.complaints[0].officer,chair.name)
})

test('Penggantian jalur melepaskan dokumen bernama berbeda dengan kunci sama', () => {
  const { s,consent,save,upload } = setup()
  const a = upload(save(consent(),{track:'prestasi'}),'pendukung')
  const b = save(a,{track:'mutasi'})
  assert.equal(b.docs.pendukung,undefined)
  assert.equal(s.apps[0].archivedDocs[0].id,a.docs.pendukung.id)
})

test('Pengajuan sah tetap diterima sebelum jam tutup ketika usulan seleksi sudah dikunci', () => {
  const { s,submit,prepared,setTime } = setup()
  const a = prepared()
  s.selections.push({id:id(),stage:'approved',period:a.period,track:a.track})
  setTime(close-1)
  assert.equal(submit(a).status,'Diajukan')
  assert.equal(s.selections.length,0)
  assert.equal(s.selectionHistory[0].stage,'approved')
})

test('U03 · Isi PNG palsu tidak lolos pemeriksaan meski nama dan tipe benar', async () => {
  const bytes = Buffer.from('bukan berkas gambar').toString('base64')
  await assert.rejects(validateUpload({fileName:'akta.png',type:'image/png',bytes},true,{}),{status:400})
})

test('U04/U07 · Unduhan ulang PDF identik dan tautan berkas keluarga lain ditolak tanpa detail', async () => {
  const { s,submit,prepared } = setup()
  const a = prepared()
  const b = submit(a)
  const proof = {id:b.id,kind:'proof',target:b.id}
  const doc = {id:b.id,kind:'doc',doc:'akta',target:b.docs.akta.id}
  for (const params of [doc, proof]) {
    assert.throws(()=>retrieve(s,lain,close,params,{}),{status:404,message:'Berkas tidak tersedia.'})
    assert.throws(()=>retrieve(s,helper,close,params,{}),{status:404})
    assert.throws(()=>retrieve(s,{role:'admin'},close,params,{}),{status:404})
  }
  const first = await receipt(retrieve(s,wali,close,proof,{}).receipt,true)
  submit(a)
  const retry = await receipt(retrieve(s,wali,close+minute,proof,{}).receipt,true)
  assert.equal(first.type,'application/pdf')
  assert.ok(first.download.length > 100)
  assert.deepEqual(first.download,retry.download)
})

test('Retensi mengikuti tenggat terlama, menghapus semua versi berkas, lalu menyisakan rekap anonim', () => {
  const { s,p,run,submit,prepared,review,upload,consent } = setup()
  const day = 86400000
  p.docRetention = 2
  p.retention = 3
  const a = review(submit(upload(prepared(),'akta')))
  const b = consent(lain)
  const { complaint } = run('complaint',{id:a.id,message:'Data rahasia.'})
  s.apps[0].result = {status:'Diterima',rank:1}
  const end = p.regClose + 4 * day
  s.apps[0].registration = {status:'Selesai',deadline:end}
  s.seatReleases = [{appId:a.id,reason:'Data rahasia.'}]
  s.originalChecks = [{appId:a.id,note:'Data rahasia.'}]
  s.reporting = [{period:p.id,updates:'Data rahasia.'}]
  s.selectionHistory = [{period:p.id,minutes:'Data rahasia.'}]
  s.recoveries.push({owner:wali.id,contact:'lama@example.org'})
  s.periods.push({...p,id:'baru',regClose:end+20*day})
  s.apps.push({...b,id:id(),owner:lain.id,period:'baru'})
  const deleted = []
  const sweep = time => retain(s,time,key=>deleted.push(key))
  sweep(end + 2*day - 1)
  assert.equal(deleted.length,0)
  sweep(end + 2*day)
  assert.equal(new Set(deleted).size,3)
  assert.deepEqual(s.apps[0].docs,{})
  assert.ok(s.apps[0].versions.every(v=>!Object.keys(v.docs).length))
  assert.equal(s.apps[0].name,'Dinda')
  sweep(end + 3*day)
  sweep(end + 4*day)
  assert.equal(deleted.length,3)
  assert.equal(s.archives.length,1)
  assert.equal(s.apps.length,1)
  assert.equal(s.apps[0].period,'baru')
  assert.equal(s.users.some(u=>u.id===wali.id),false)
  assert.equal(s.users.some(u=>u.id===lain.id),true)
  for(const key of ['inbox','originalChecks','seatReleases','selectionHistory','reporting','complaints','recoveries']) {
    assert.equal(s[key].length,0)
  }
  assert.ok(s.audit.some(row=>row.object===complaint.id))
  assert.ok(!JSON.stringify(s).includes('Data rahasia.'))
  assert.ok(!JSON.stringify(s).includes('Dinda'))
  const report = selection({s,user:chair,action:'report',b:{period:p.id},now:end+4*day})
  assert.equal(report.archived,true)
  assert.equal(report.total.submitted,1)
  assert.equal(report.total.done,1)
  assert.equal(report.total.occupied,1)
  assert.equal(report.complaints,1)
})

test('U03/U04/U06/U07 · HTTP dan SQLite dengan dua keluarga dan dua verifikator', async t => {
  const dir=mkdtempSync(join(fileURLToPath(new URL('.',import.meta.url)),'ppdb-app-'))
  let now=close-minute
  const initial=initialState(now)
  seed(initial,true,{})
  initial.users.push({...initial.users.find(u=>u.role==='verifikator'),id:id(),contact:'kedua@sekolah.example'})
  const server=createApp({dir,demo:true,initial,clock:()=>now,env:{}})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(async()=>{
    server.close()
    await once(server,'close')
    for (const name of readdirSync(dir)) {
      if (['demo.key','ppdb.sqlite','ppdb.sqlite-shm','ppdb.sqlite-wal'].includes(name)) unlinkSync(join(dir,name))
    }
    rmdirSync(dir)
  })
  const origin='http://127.0.0.1:'+server.address().port
  async function client(contact,staff=false) {
    let cookie=''
    async function api(action,data={},status=200) {
      const res=await fetch(origin+'/api',{method:'POST',headers:{origin,cookie,'Content-Type':'application/json'},
        body:JSON.stringify({...data,action})})
      if(res.headers.has('set-cookie'))cookie=res.headers.get('set-cookie').split(';')[0]
      const content=await res.json()
      if (Array.isArray(status)) {
        assert.ok(status.includes(res.status),action+' '+(content.error||''))
        return res.status
      }
      assert.equal(res.status,status,action+' '+(content.error||''))
      return content
    }
    const {challenge,demoCode}=await api('otp',{contact,staff,password:staff?'Simulasi-PPDB':undefined})
    await api('verify',{challenge,code:demoCode})
    api.get=url=>fetch(origin+url,{headers:{cookie}})
    return api
  }
  const guardian=await client('keluarga-1@example.org')
  const other=await client('keluarga-2@example.org')
  const reviewer=await client('verifikator@sekolah.example',true)
  const another=await client('kedua@sekolah.example',true)
  const {app:draft}=await guardian('consent',{consent:true,privacyVersion:1,requestId:id()})
  let {app}=await guardian('save',{...revision(draft),fields})
  const bytes=await sharp({create:{width:20,height:20,channels:3,background:'#fafafa'}}).png().toBuffer()
  for (const doc of ['akta','kk']) {
    const payload={...revision(app),requestId:id(),doc,fileName:doc+'.png',type:'image/png',bytes:bytes.toString('base64')}
    if(doc==='akta')await guardian('upload',{...payload,bytes:'bm90IHBuZw=='},400)
    app=(await guardian('upload',payload)).app
    assert.deepEqual((await guardian('upload',payload)).app,app)
  }
  const req={...revision(app),confirmed:true}
  const [first,retry]=await Promise.all([guardian('submit',req),guardian('submit',req)])
  assert.deepEqual(first,retry)
  assert.equal((await guardian('family')).apps.length,1)
  const data={...revision(first.app),...verified}
  const statuses=await Promise.all([reviewer('review',data,[200,409]),another('review',data,[200,409])])
  assert.deepEqual(statuses.sort(),[200,409])
  assert.equal((await guardian('family')).apps[0].status,'Terverifikasi')
  const urls=[]
  for(const kind of ['proof','doc']) {
    const file={id:app.id,kind,doc:'akta'}
    const {url}=await guardian('link',file)
    urls.push(url)
    assert.equal((await guardian.get(url)).status,200)
    assert.equal((await other.get(url)).status,404)
    const denied=await other('link',file,404)
    assert.equal(denied.error,'Berkas tidak tersedia.')
  }
  now+=60000
  assert.equal((await guardian.get(urls[0])).status,404)
})

test('U05/U07 · Penggantian berkas dan isian baru hanya terlihat petugas setelah dikirim ulang', () => {
  const { s,submit,prepared,review,save,upload,run } = setup()
  const initial = review(submit(prepared()),correction)
  const edited = upload(save(initial,{birth:'2014-12-31'}),'akta',wali,file({type:'application/pdf',fileName:'akta.pdf'}))
  const request = { id:edited.id, kind:'doc', doc:'akta' }
  assert.equal(authorize(s,wali,request),edited.docs.akta.id)
  assert.equal(authorize(s,verifier,request),initial.docs.akta.id)
  assert.equal(run('queue',{},verifier).apps[0].birth,initial.birth)
  assert.equal(run('queue',{},verifier).apps[0].docs.akta.id,initial.docs.akta.id)
  const oldLink = {...request,target:initial.docs.akta.id}
  const db = {read:key=>Buffer.from(key)}
  const before = retrieve(s,verifier,close,oldLink,db)
  assert.equal(before.type,'image/png')
  assert.equal(before.download.toString(),initial.docs.akta.id)
  submit(edited)
  assert.throws(()=>retrieve(s,verifier,close,oldLink,db),{status:409})
  assert.equal(authorize(s,verifier,request),edited.docs.akta.id)
  assert.equal(run('queue',{},verifier).apps[0].birth,edited.birth)
})

test('Keberatan setelah perbaikan kedaluwarsa membuka pemeriksaan atas pengajuan terakhir yang dikirim', () => {
  const { s,submit,prepared,review,save,setTime,edit,run } = setup()
  const initial = review(submit(prepared()),correction)
  const edited = save(initial,{birth:'2014-12-31'})
  setTime(deadline)
  edit('expired',edited,{reason:'Tenggat terlewat.'},chair)
  const { complaint } = run('complaint',{id:edited.id,message:'Periksa lagi.'})
  run('answer',{id:complaint.id,answer:'Diperiksa ulang.',accept:true},chair)
  assert.equal(run('queue',{},verifier).apps[0].birth,initial.birth)
  assert.equal(s.apps[0].versions.at(-2).birth,edited.birth)
})
