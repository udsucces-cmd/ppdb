import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initialState } from '../lib/core.mjs'
import { applications, familyView } from '../lib/applications.mjs'
import { authorize } from '../lib/files.mjs'
import { seed } from '../lib/auth.mjs'
import { once } from 'node:events'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs'
import { createApp } from '../server.mjs'
import { selection, tick, invalidateSelection } from '../lib/selection.mjs'

const start = Date.UTC(2027, 5, 1)
const user = role => ({id:role,role})
const chair = user('ketua'), principal = user('kepala'), verifier = user('verifikator')
const owner = a => ({id:a.owner, role:'wali'})

function setup(quota=1, extra=1) {
  const s = initialState(start), p = s.periods[0], t = p.tracks[0]
  t.quota = quota
  p.capacity = quota
  p.tracks = [t]
  for (let i=1; i <= quota+extra; ++i) {
    s.apps.push({
      id:'a'+i, owner:'wali'+i, name:'Murid '+i, number:'REG-'+i, track:t.id, period:p.id,
      nik:String(i).padStart(16,'0'), version:2, submittedAt:start, status:'Terverifikasi',
      docs:{}, versions:[], history:[]
    })
  }
  let now = p.close
  function at(time) { now = time; tick(s,now) }
  function run(actor,action,data={}) {
    tick(s,now)
    return selection({ s, user:actor, now, action, b:{period:p.id,track:t.id,...data} })
  }
  const list = () => s.selections[0]
  const entries = s.apps.map((a,i) => ({id:a.id, rank:i+1, score:String(95-i), decision:i<quota?'Diterima':'Cadangan'}))
  const lock = () => run(chair,'lockSelection')
  const revision = () => ({listId:list().id, version:list().version})
  function propose(options={}) {
    return run(chair,'proposeSelection',{...revision(),entries,basis:'Aturan penerimaan',minutes:'Rapat tanggal 15',...options})
  }
  const approve = (actor=principal) => run(actor,'approveSelection',{...revision(),decree:'KS/02'})
  function publish() {
    lock(); propose(); approve(); at(p.regOpen)
  }
  return {s,p,t,run,at,list,lock,propose,approve,publish,entries}
}

test('U08 • Seri di batas kuota, urutan ganda, kuota, dan identitas dua jalur ditahan', () => {
  const {s,p,entries,lock,propose,list,approve,at} = setup(30)
  lock()
  entries[30].score = entries[29].score + ',00'
  assert.throws(() => propose(), /seri/)
  entries[30].rank = 30
  assert.throws(() => propose({tieBreak:'Usia'}), /Urutan/)
  entries[30].rank = 31
  entries[30].decision = 'Diterima'
  assert.throws(() => propose({tieBreak:'Usia'}), /kuota/)
  entries[30].decision = 'Cadangan'
  p.capacity = 29
  assert.throws(() => propose({tieBreak:'Usia'}), /Daya tampung/)
  p.capacity = 30
  propose({tieBreak:'Usia sesuai keputusan sekolah'})
  approve()
  assert.equal(list().stage,'approved')
  p.tracks.push({id:'prestasi',quota:1,name:'Prestasi'})
  p.capacity++
  s.apps.push({...s.apps[1],id:'duplikat',track:'prestasi'})
  at(p.announce)
  assert.equal(list(),undefined)
  assert.ok(s.apps.every(a => !a.result && !a.registration))
  assert.throws(() => lock(), /dua daftar/)
})

test('U09 • Daftar privat, keputusan orang kedua, revisi wajib disahkan ulang sebelum terbit', () => {
  const {s,p,run,at,lock,propose,list,approve} = setup()
  lock()
  propose()
  assert.throws(() => approve({...principal,id:chair.id}), /Penyusun/)
  approve()
  at(p.announce-1)
  const a = s.apps[0]
  assert.ok(!a.result && !a.registration)
  assert.doesNotMatch(JSON.stringify(familyView(s,a)), /Diterima|Cadangan|KS\/02/)
  assert.throws(() => authorize(s,owner(a),{id:a.id,kind:'registration'}), e=>e.status===404)
  assert.equal(s.inbox.length,0)
  for (const action of ['selectionView','registrations','report','exportReport'])
    assert.throws(() => run(owner(a),action), e => e.status === 403)
  propose({minutes:'Perubahan berita acara'})
  assert.equal(list().stage,'proposed')
  assert.equal(list().decree,undefined)
  assert.ok(s.selectionHistory.some(l => l.decree==='KS/02' && l.stage==='approved'))
  at(p.announce)
  assert.ok(!a.result)
  approve()
  assert.equal(a.result.status,'Diterima')
  assert.equal(s.apps[1].result.status,'Cadangan')
  assert.equal(s.apps[1].registration,undefined)
  assert.throws(() => propose(), /berubah/)
  assert.throws(() => invalidateSelection(s,p.id,s.apps[0].track), /sudah terbit/)
  at(p.announce+1)
  assert.equal(s.inbox.length,2)
})

test('U10 • Kehadiran tidak menerbitkan bukti tanpa pemeriksaan asli oleh verifikator', () => {
  const {s,run,publish} = setup()
  publish()
  const a = s.apps[0], data={id:a.id}
  const inspection = {...data,complete:true,note:'Sesuai dokumen asli'}
  assert.throws(() => run(verifier,'inspectOriginals',inspection), /belum mengonfirmasi/)
  assert.throws(() => run(owner(s.apps[1]),'confirmAttendance',data), e => e.status===404)
  run(owner(a),'confirmAttendance',data)
  assert.equal(a.registration.status,'Menunggu pemeriksaan')
  assert.equal(a.registration.completedAt,undefined)
  assert.throws(() => authorize(s,owner(a),{id:a.id,kind:'registration'}), e=>e.status===404)
  assert.throws(() => run(chair,'inspectOriginals',inspection), e => e.status===403)
  assert.throws(() => run(verifier,'inspectOriginals',data), /dokumen asli/)
  run(verifier,'inspectOriginals',inspection)
  assert.equal(a.registration.status,'Selesai')
  assert.ok(a.registration.completedAt)
  assert.doesNotThrow(() => authorize(s,owner(a),{id:a.id,kind:'registration'}))
  assert.equal(s.originalChecks.length,1)
  assert.throws(() => run(verifier,'inspectOriginals',inspection), /telah diperiksa/)
  assert.equal(run(chair,'report').total.occupied,1)
  assert.equal(run(chair,'report').total.done,1)
})

test('U11 • Dua petugas memakai versi kursi yang sama, hanya cadangan sah pertama mendapat alokasi', () => {
  const {s,p,publish,run,at} = setup(1,2)
  publish()
  at(p.regClose)
  const [a,b,c] = s.apps
  assert.equal(a.registration.status,'Lewat tenggat')
  assert.throws(() => run(owner(a),'confirmAttendance',{id:a.id}), /jadwal/)
  assert.equal(run(chair,'report').total.occupied,1)
  const payload = {id:a.id, approved:true, reason:'Tenggat lewat',deadline:p.regClose+3600000,nextId:b.id}
  assert.throws(() => run(chair,'releaseSeat',{...payload,nextId:c.id}), /Urutan/)
  run(chair,'releaseSeat',payload)
  assert.throws(() => run({...chair,id:'kedua'},'releaseSeat',payload), e => e.status===409)
  assert.equal(s.seatReleases.length,1)
  assert.equal(b.registration.deadline,payload.deadline)
  assert.equal(c.registration,undefined)
  assert.equal(s.inbox.filter(x => x.appId===b.id && x.deadline===payload.deadline).length,1)
  run(owner(b),'confirmAttendance',{id:b.id})
})

test('U12 • 30 kursi aktif setelah mundur dan diganti, kedua keputusan tercatat', () => {
  const {s,p,publish,run} = setup(30)
  publish()
  const a = s.apps[0], b = s.apps[30]
  run(owner(a),'withdraw',{id:a.id,reason:'Pindah'})
  assert.equal(run(chair,'report').total.occupied,30)
  run(chair,'releaseSeat',{id:a.id,approved:true,nextId:b.id,reason:'Disetujui',deadline:p.regClose+1})
  const {total} = run(chair,'report')
  assert.equal(total.occupied,30)
  assert.equal(total.empty,0)
  assert.equal(total.withdrawn,1)
  assert.equal(total.reserves,0)
  assert.equal(total.released,1)
  assert.ok(s.audit.some(e => e.object===a.id && e.action==='Lepas kursi'))
  assert.ok(s.audit.some(e => e.object===b.id && e.action==='Alokasi kursi cadangan'))
  assert.equal(s.selections[0].entries.at(-1).decision,'Cadangan')
  const history=run(principal,'decisionHistory',{id:b.id}).events
  assert.equal(history.length,4)
  assert.equal(history[2].note,'Cadangan')
  assert.equal(history[3].deadline,p.regClose+1)
  assert.throws(()=>run(owner(b),'decisionHistory',{id:b.id}),e=>e.status===403)
})

test('U08–U09 • Antrean tertunda dan perubahan aturan membatalkan pengesahan', () => {
  const {s,p,lock,propose,approve,at} = setup()
  const a = s.apps[0]
  a.status='Diajukan'
  assert.throws(() => lock(), /pemeriksaan/)
  a.status='Terverifikasi'
  a.duplicate=true
  assert.throws(() => lock(), /ganda/)
  a.duplicate=false
  s.apps.push({...a, id:'berbeda',track:'afirmasi',nik:'',status:'Diajukan',duplicate:true})
  assert.throws(() => lock(), /ganda/)
  s.apps.pop()
  lock(); propose(); approve()
  p.version++
  at(p.announce)
  assert.equal(s.selections.length,0)
  assert.equal(a.result,undefined)
})

test('F11 • Akses laporan, draf dikecualikan, rumus CSV dinetralkan', () => {
  const {s,p,run,at} = setup()
  at(start)
  s.apps.push({...s.apps[0],id:'draft',status:'Draf'})
  s.complaints.push({period:p.id,status:'Terbuka'})
  assert.equal(run(verifier,'report').total.submitted,2)
  assert.equal(run(verifier,'report').total.today,2)
  at(start+86400000)
  assert.equal(run(verifier,'report').total.today,0)
  assert.equal(run(verifier,'report').total.occupied,undefined)
  for(const role of ['admin','verifikator','wali','pendamping'])
    assert.throws(() => run(user(role),'exportReport'),e => e.status===403)
  run(chair,'updateReport',{version:0,routing:'=2+2',problems:'Tidak ada',followup:'Nihil',updates:'Selesai'})
  const csv = run(principal,'exportReport').download.toString()
  assert.match(csv, /"'=2\+2"/)
  assert.match(csv, /"Aduan terbuka","1"/)
  assert.ok(!csv.includes(s.apps[0].nik))
  assert.equal(s.audit.at(-1).action,'Unduh laporan CSV')
})

test('U09–U11 HTTP • Publikasi, dua sesi panitia serentak, notifikasi tunggal dan bukti PDF', async () => {
  const {s,p,t,lock,propose,approve} = setup(1,2)
  lock(); propose(); approve()
  seed(s,true,{})
  const first = s.users.find(u=>u.role==='ketua')
  const second = {...first,id:'ketua2',contact:'ketua2@sekolah.example'}
  const verifier = s.users.find(u=>u.role==='verifikator')
  const guardian = {...owner(s.apps[1]),active:true,name:'Wali',contact:'wali@sekolah.example'}
  s.users.push(second,guardian)
  let now=p.announce-1
  const dir=mkdtempSync(join(tmpdir(),'ppdb-alokasi-'))
  const server=createApp({demo:true,dir,clock:()=>now,initial:s})
  try {
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    const origin='http://127.0.0.1:'+server.address().port
    const post=(cookie,action,data={})=>fetch(origin+'/api',{
      method:'POST', headers:{origin,'content-type':'application/json',cookie},
      body:JSON.stringify({action,...data})
    })
    async function login(user) {
      const {challenge,demoCode}=await (await post('','otp',{
        staff:user.role!=='wali',contact:user.contact,password:'Simulasi-PPDB'
      })).json()
      const response=await post('','verify',{challenge,code:demoCode})
      assert.equal(response.status,200)
      return response.headers.get('set-cookie').split(';')[0]
    }
    const before=await login(guardian)
    const unavailable=await (await post(before,'family')).json()
    assert.equal(unavailable.apps[0].result,undefined)
    assert.equal(unavailable.apps[0].registration,undefined)
    assert.equal((await post(before,'selectionView',{period:p.id,track:t.id})).status,403)
    now=p.regClose
    const [left,right,wali,staff]=await Promise.all([first,second,guardian,verifier].map(login))
    const deadline=now+3600000
    const data={id:'a1',approved:true,nextId:'a2',deadline,reason:'Sudah diperiksa'}
    const responses=await Promise.all([left,right].map(cookie=>post(cookie,'releaseSeat',data)))
    assert.deepEqual(responses.map(r=>r.status).sort(),[200,409])
    const {total}=await (await post(left,'report',{period:p.id})).json()
    assert.equal(total.occupied,1)
    assert.equal(total.empty,0)
    assert.equal(total.reserves,1)
    const {inbox}=await (await post(wali,'context')).json()
    assert.equal(inbox.filter(x=>x.deadline===deadline).length,1)
    const id='a2'
    assert.equal((await post(wali,'confirmAttendance',{id})).status,200)
    const link=()=>post(wali,'link',{id,kind:'registration'})
    assert.equal((await link()).status,404)
    assert.equal((await post(staff,'inspectOriginals',{id,complete:true,note:'Lengkap'})).status,200)
    const {url}=await (await link()).json()
    const pdf=await fetch(origin+url,{headers:{cookie:wali}})
    assert.equal(pdf.status,200)
    assert.equal(pdf.headers.get('content-type'),'application/pdf')
    assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,5).toString(),'%PDF-')
  } finally {
    await new Promise(resolve=>server.close(resolve))
    for (const file of ['demo.key','ppdb.sqlite-wal','ppdb.sqlite-shm','ppdb.sqlite'])
      rmSync(join(dir,file),{force:true})
    rmdirSync(dir)
  }
})


function reopen(f,a) {
  const {s,p,t} = f
  t.docs=[]
  const act=(user,action,b)=>applications({s,user,now:p.regOpen,action,b})
  const {complaint}=act(owner(a),'complaint',{id:a.id,message:'Mohon periksa kembali.'})
  act(chair,'answer',{id:complaint.id,answer:'Akan ditinjau',accept:true})
  return status => act(verifier,'review',{id:a.id,version:a.version,status,resolveDuplicate:true,reason:'Pemeriksaan ulang'})
}

function newDecree(f) {
  const {id,version}=f.list()
  f.run(principal,'approveSelection',{listId:id,version,decree:'KS/03'})
}

test('F07 • Keberatan pascaterbit tidak mengubah bukti selesai atau membuka hasil usulan',()=>{
  const f=setup(1,2), {s,p,run,publish,lock,propose,approve,entries}=f
  publish()
  const [a,b,c]=s.apps
  run(owner(a),'confirmAttendance',{id:a.id})
  run(verifier,'inspectOriginals',{id:a.id,complete:true,note:'Lengkap'})
  const registration=structuredClone(a.registration)
  const review=reopen(f,a)
  assert.equal(a.status,'Diajukan')
  assert.equal(s.selectionHistory.at(-1).stage,'published')
  assert.equal(a.result.decree,'KS/02')
  assert.throws(()=>lock(),/pemeriksaan/)
  assert.throws(()=>review('Tidak memenuhi syarat'),/riwayat kursi/)
  review('Terverifikasi')
  const assess=reopen(f,c)
  assess('Tidak memenuhi syarat')
  lock()
  assert.throws(()=>propose(),/Berkas tidak memenuhi/)
  entries[2].decision='Tidak diterima'
  entries[2].reason='Syarat belum lengkap'
  entries[0].decision='Cadangan'
  assert.throws(()=>propose(),/dipertahankan/)
  entries[0].decision='Diterima'
  propose()
  assert.equal(familyView(s,c).result.status,'Cadangan')
  assert.throws(()=>approve(),/keputusan baru/)
  newDecree(f)
  assert.equal(c.result.status,'Tidak diterima')
  assert.equal(b.result.status,'Cadangan')
  assert.equal(a.result.decree,'KS/03')
  assert.deepEqual(a.registration,registration)
  assert.equal(run(chair,'report').total.occupied,1)
  assert.equal(s.originalChecks.length,1)
  assert.equal(f.list().stage,'published')
  assert.equal(a.rechecking,undefined)
})

test('F07 • Pelepasan dibekukan, urutan cadangan dan versi keputusan diperiksa ulang',()=>{
  const f=setup(1,2), {s,p,list,run,lock,propose,publish,entries}=f
  publish()
  const [a,b]=s.apps
  const release={id:a.id,approved:true,nextId:b.id,reason:'Diperiksa',deadline:p.regClose,publication:list().id}
  run(owner(a),'withdraw',{id:a.id,reason:'Mundur'})
  const review=reopen(f,b)
  assert.throws(()=>run(chair,'releaseSeat',release),/penetapan ulang/)
  review('Terverifikasi')
  lock()
  const swapped=entries.map((row,i)=>({...row,rank:[1,3,2][i]}))
  assert.throws(()=>propose({entries:swapped}),/prioritas/)
  propose()
  newDecree(f)
  assert.throws(()=>run(chair,'releaseSeat',release),/berubah/)
  run(chair,'releaseSeat',{...release,publication:list().id})
  assert.equal(b.result.status,'Diterima')
  assert.equal(run(chair,'report').total.occupied,1)
})

test('F07 • Riwayat pelepasan tidak memberikan kursi kedua saat diganti dan ditetapkan ulang',()=>{
  const f=setup(1,2), {s,p,run,lock,propose,publish,entries}=f
  publish()
  const [a,b,c]=s.apps
  run(owner(a),'withdraw',{id:a.id,reason:'Mundur'})
  run(chair,'releaseSeat',{id:a.id,approved:true,nextId:b.id,reason:'Diperiksa',deadline:p.regClose})
  const old=s.apps.map(a=>structuredClone(a.registration))
  reopen(f,c)('Terverifikasi')
  lock()
  entries[1].decision='Diterima'
  entries[2].decision='Diterima'
  assert.throws(()=>propose(),/kuota/)
  entries[2].decision='Cadangan'
  propose()
  newDecree(f)
  assert.deepEqual(s.apps.map(a=>a.registration),old)
  const report=run(chair,'report')
  assert.equal(report.total.released,1)
  assert.equal(report.total.occupied,1)
  assert.equal(report.total.empty,0)
})


test('F07 • Keberatan tepat waktu dapat menambah peserta terverifikasi ke kursi kosong dengan tenggat baru',()=>{
  const f=setup(2,1), {s,p,run,lock,propose,approve,entries,at}=f
  const [a,b,c]=s.apps
  c.status='Tidak memenuhi syarat'
  lock()
  propose({entries:entries.slice(0,2).map((x,i)=>i ? {...x,decision:'Tidak diterima',reason:'Syarat pemeringkatan'} : x)})
  approve()
  at(p.regOpen)
  assert.equal(c.result,undefined)
  reopen(f,c)('Terverifikasi')
  lock()
  at(p.regClose)
  const next=[entries[0],{...entries[2],rank:2,decision:'Diterima'},
    {...entries[1],rank:3,decision:'Tidak diterima',reason:'Syarat pemeringkatan'}]
  assert.throws(()=>propose({entries:next}),/tenggat/)
  propose({entries:next,newDeadline:p.regClose+86400000})
  assert.equal(familyView(s,c).result,undefined)
  newDecree(f)
  assert.equal(a.registration.status,'Lewat tenggat')
  assert.equal(c.registration.deadline,p.regClose+86400000)
  assert.equal(b.result.status,'Tidak diterima')
  assert.equal(run(chair,'report').total.occupied,2)
})

