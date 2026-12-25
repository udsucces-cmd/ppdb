import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {once} from 'node:events'
import {createApp} from '../server.mjs'
import {initialState,id,period} from '../lib/core.mjs'
import {configuration,validate,advance} from '../lib/config.mjs'
import {authentication,seed} from '../lib/auth.mjs'
import {store} from '../lib/store.mjs'
import {saveBackup} from '../tools/backup.mjs'

const day=86400000
const NOW=Date.parse('2027-06-19T09:00:00+08:00')
const admin={id:id(),role:'admin'},head={id:id(),role:'kepala'}
const tmp=()=>mkdtempSync(fileURLToPath(new URL('uji-ppdb-',import.meta.url)))
async function system(t){
  const dir=tmp()
  const server=createApp({dir,clock:()=>NOW})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(async()=>{
    server.close()
    await once(server,'close')
    rmSync(dir,{recursive:true,force:true})
  })
  const origin='http://127.0.0.1:'+server.address().port
  function client(){
    let cookie=''
    return async(action,data={},status=200)=>{
      const response=await fetch(origin+'/api',{method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify({...data,action})})
      if(response.headers.has('set-cookie')){
        const header=response.headers.get('set-cookie')
        assert.match(header,/SameSite=Strict/)
        assert.match(header,/HttpOnly/)
        cookie=header.split(';')[0]
      }
      const body=await response.json()
      assert.equal(response.status,status,action+' '+(body.error||''))
      return body
    }
  }
  async function login(role,contact=role+'@sekolah.example'){
    const send=client()
    const staff=role!=='wali'
    const {challenge,demoCode}=await send('otp',{contact,staff,password:staff?'Simulasi-PPDB':''})
    const info=await send('verify',{challenge,code:demoCode})
    assert.equal(info.user.role,role)
    return send
  }
  return {client,login,origin}
}

test('F01 • urutan waktu, tautan, jumlah kuota, duplikasi jalur, dan periode berikutnya',()=>{
  const s=initialState(NOW),p=period(s)
  assert.throws(()=>validate({...p,open:p.close},p),/Urutan/)
  assert.throws(()=>validate({...p,capacity:119},p),/kuota/)
  assert.throws(()=>validate({...p,mode:'portal',url:'http://lokal.example'},p),/HTTPS/)
  assert.throws(()=>validate({...p,tracks:[p.tracks[0],p.tracks[0]]},p),/berulang/)
  const future={...p,year:'2029/2030'}
  for(const k of ['open','close','regOpen','regClose','announce','appealClose'])future[k]+=370*day
  configuration({s,user:admin,now:NOW,action:'propose',b:{p:future,create:true}})
  assert.equal(s.active,p.id)
  advance(s,p.close)
  assert.equal(period(s).year,future.year)
  assert.equal(s.periods.length,2)
})

test('U01 • Perubahan mode wajib disetujui, wali diberi tahu, portal tidak menerima berkas atau menerbitkan nomor',async t=>{
  const {login,client}=await system(t)
  const guardian=await login('wali'),officer=await login('admin'),principal=await login('kepala')
  const {app}=await guardian('consent',{requestId:id(),privacyVersion:1,consent:true})
  const {p}=await guardian('context')
  const proposed={...p,mode:'portal',url:'https://portal.example/ppdb'}
  await guardian('propose',{p:proposed},403)
  await officer('propose',{p:proposed},400)
  await officer('propose',{p:proposed,reason:'Kewenangan dialihkan ke daerah'})
  const {proposals}=await principal('config')
  const decision={id:proposals[0].id,approve:true}
  await officer('decide',decision,403)
  assert.equal((await client()('context')).p.mode,'local')
  await principal('decide',decision)
  await principal('decide',decision,409)
  const after=await guardian('context')
  assert.equal(after.p.mode,'portal')
  assert.equal(after.p.version,2)
  assert.equal(after.inbox[0].appId,app.id)
  assert.equal((await officer('config')).revisions[0].previous.mode,'local')
  await guardian('upload',{id:app.id},403)
  await guardian('submit',{id:app.id,version:app.version,confirmed:true},403)
  await guardian('consent',{privacyVersion:2,consent:true,requestId:id()},403)
  const {apps}=await guardian('family')
  assert.equal(apps.length,1)
  assert.equal(apps[0].number,'')
  assert.deepEqual(apps[0].docs,{})
})

test('F02 • OTP sekali pakai, pengalihan akses setelah pemeriksaan dan pencabutan semua sesi lama',async t=>{
  const {login,client}=await system(t)
  const admin=await login('admin')
  const old='lama@contoh.example',contact='baru@contoh.example'
  const first=await login('wali',old),second=await login('wali',old)
  const {app}=await first('consent',{consent:true,privacyVersion:1,requestId:id()})
  const request=client()
  const x=await request('otp',{recovery:true,old,contact})
  const payload={code:x.demoCode,challenge:x.challenge}
  await request('verify',payload)
  await request('verify',payload,401)
  const {requests}=await admin('accounts')
  const choice={id:requests[0].id,approve:true}
  await admin('recover',choice,400)
  await admin('recover',{...choice,checked:true})
  await first('family',{},401)
  await second('family',{},401)
  const next=await login('wali',contact)
  assert.equal((await next('family')).apps[0].id,app.id)
  await admin('family',{},403)
  await admin('queue',{},403)
  await admin('selectionView',{},403)
  await admin('link',{id:app.id,kind:'doc',doc:'akta'},404)
})

test('F12 • akses petugas dicabut langsung, pembatasan kode dan asal permintaan',async t=>{
  const {login,client,origin}=await system(t)
  const admin=await login('admin'),clerk=await login('verifikator')
  const response=await fetch(origin+'/api',{method:'POST',headers:{origin:'https://lain.example','Content-Type':'application/json'},body:'{}'})
  assert.equal(response.status,403)
  const otp=client()
  const {challenge}=await otp('otp',{contact:'uji@contoh.example'})
  for(let i=0;i<5;i++)await otp('verify',{challenge,code:'x'},401)
  assert.match((await otp('verify',{challenge,code:'x'},401)).error,/kedaluwarsa/)
  await admin('staff',{name:'Verifikator fiktif',role:'verifikator',contact:'verifikator@sekolah.example',active:false})
  await clerk('queue',{},401)
  const blocked=await client()('otp',{contact:'verifikator@sekolah.example',password:'Simulasi-PPDB',staff:true},401)
  assert.equal(blocked.demoCode,undefined)
  const response2=await fetch(origin+'/data-demo/ppdb.sqlite')
  assert.equal(response2.status,404)
})

test('F12 • mode sekolah tidak mengirim kode melalui respons maupun log dan sesi petugas berakhir',()=>{
  const s=initialState(NOW)
  const env={PPDB_ADMIN:'admin@contoh.example',PPDB_PASSWORD:'Uji-lokal-sekolah'}
  seed(s,false,env)
  const auth=authentication(false,env)
  const c={s,now:NOW,action:'otp',b:{contact:env.PPDB_ADMIN,staff:true,password:env.PPDB_PASSWORD}}
  const r=auth.run(c)
  assert.deepEqual(Object.keys(r),['challenge'])
  const code=c.delivery.code
  assert.ok(code)
  c.action='verify'
  c.b={challenge:r.challenge,code}
  auth.run(c)
  assert.equal(JSON.stringify(s.audit).includes('"code"'),false)
  assert.equal(auth.session(s,c.cookie,NOW+900000),null)
  assert.equal(period(s).setup,true)
})

test('F01 • pengusul yang berganti peran tidak dapat menyetujui usulnya sendiri',()=>{
  const s=initialState(NOW)
  configuration({s,user:admin,now:NOW,action:'propose',b:{p:{...period(s),hours:'08.00–12.00'},reason:'Penyesuaian pelayanan'}})
  const c={s,user:{...head,id:admin.id},now:NOW,action:'decide',b:{id:s.proposals[0].id,approve:true}}
  assert.throws(()=>configuration(c),/tidak tersedia/)
})

test('F12 • salinan otomatis harian tidak menghapus cadangan manual',async t=>{
  const dir=tmp(),destination=join(dir,'cadangan')
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const db=store(dir,true,{},()=>initialState(NOW))
  try{
    await saveBackup(db.db,destination,5,NOW)
    for(const ms of [1,2,3,day,day+1])await saveBackup(db.db,destination,5,NOW+ms,true)
    assert.equal(readdirSync(destination).length,3)
  }finally{db.close()}
})
