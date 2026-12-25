import {id,period,check,audit,notify} from './core.mjs'

const txt=(v,label,max=200)=>{
  check(typeof v==='string' && v.trim().length>0 && v.length<=max,'Periksa '+label+' (maksimal '+max+' karakter).')
  return v.trim()
}
function number(n,label,min=1,max=10000){
  check(Number.isSafeInteger(n)&&n>=min&&n<=max,'Periksa '+label+'.')
  return n
}
function unique(items){
  const ids=new Set()
  for(const {id} of items){
    check(/^[a-z][a-z0-9_-]{0,49}$/.test(id)&&!(id in Object.prototype)&&!ids.has(id),'Kode jalur atau dokumen tidak valid atau berulang.')
    ids.add(id)
  }
  return items
}
export function validate(input,prev){
  check(input&&typeof input==='object','Konfigurasi belum lengkap.')
  const p={id:prev?.id??id(),version:(prev?.version??0)+1}
  for(const field of ['school','level','year','zone','location','originals','contact','hours','privacy'])
    p[field]=txt(input[field],field,field==='privacy'?3000:field==='originals'?600:120)
  check(['Asia/Jakarta','Asia/Makassar','Asia/Jayapura'].includes(p.zone),'Zona waktu sekolah tidak valid.')
  check(/^\d{4}\/\d{4}$/.test(p.year)&&Number(p.year.slice(0,4))+1===Number(p.year.slice(5)),'Gunakan dua tahun ajaran yang berurutan.')
  check(['local','portal'].includes(input.mode),'Pilih mode pendaftaran.')
  p.mode=input.mode
  p.url=''
  if(input.url||p.mode==='portal'){
    const url=URL.parse(input.url)
    check(url?.protocol==='https:'&&!url.username&&!url.password,'Isi alamat HTTPS portal resmi.')
    p.url=url.href
  }
  for(const k of ['open','close','announce','regOpen','regClose','appealClose'])p[k]=number(input[k],k,946684800000,4102444800000)
  check(p.open<p.close&&p.close<=p.announce&&p.announce<=p.regOpen&&p.regOpen<p.regClose&&p.appealClose>=p.close,'Urutan jadwal tidak valid. Periksa pembukaan, penutupan, pengumuman, daftar ulang dan tenggat keberatan.')
  p.capacity=number(input.capacity,'daya tampung')
  for(const k of ['docRetention','retention','backupRetention'])p[k]=number(input[k],'masa simpan',1,3650)
  check(p.docRetention<=p.retention,'Masa simpan dokumen tidak boleh melebihi masa simpan data.')
  p.nik=input.nik===true
  p.nisn=input.nisn===true
  check(Array.isArray(input.tracks)&&input.tracks.length>0&&input.tracks.length<=20,'Siapkan 1–20 jalur.')
  p.tracks=unique(input.tracks.map(t=>{
    check(t&&Array.isArray(t.docs)&&t.docs.length<=20,'Periksa syarat dokumen.')
    return {id:txt(t.id,'kode jalur',50),name:txt(t.name,'nama jalur',70),quota:number(t.quota,'kuota'),requirements:txt(t.requirements,'persyaratan',1000),
      docs:unique(t.docs.map(d=>({id:txt(d?.id,'kode berkas',50),name:txt(d.name,'nama dokumen',100),required:d.required===true})))}
  }))
  check(p.tracks.reduce((a,t)=>a+t.quota,0)<=p.capacity,'Jumlah kuota jalur melebihi daya tampung sekolah.')
  return p
}
function ensureStable(s,p,old){
  check(!s.archives?.some(x=>x.period===p.id),'Periode sudah diarsipkan.',409)
  check(!s.periods.some(x=>x.id!==p.id&&x.year===p.year&&x.level===p.level),'Tahun ajaran dan jenjang ini sudah tersedia.')
  check(!s.periods.some(x=>x.id!==p.id&&x.open<p.close&&p.open<x.close),'Jadwal pendaftaran bertumpang tindih dengan periode lain.')
  if(!old)return
  const apps=s.apps.filter(a=>a.period===old.id)
  for(const a of apps){
    check(p.nik===old.nik&&p.nisn===old.nisn,'Persyaratan identitas tidak dapat diubah setelah draf dibuat.')
    if(!a.track)continue
    const t=p.tracks.find(t=>t.id===a.track),prev=old.tracks.find(t=>t.id===a.track)
    check(t,'Jalur yang sudah digunakan tidak bisa dihapus.')
    check(JSON.stringify(t.docs)===JSON.stringify(prev.docs),'Daftar dokumen untuk jalur yang sudah dipilih harus dipertahankan.')
  }
  if(apps.some(a=>a.result)){
    check(['tracks','mode','capacity','regOpen','regClose','announce','open','close'].every(k=>JSON.stringify(p[k])===JSON.stringify(old[k])),'Hasil sudah terbit. Jadwal seleksi, kuota dan jalur dikunci.')
  }
}
function apply(s,p,old,user,now,reason){
  ensureStable(s,p,old)
  if(now>=p.open||old?.opened||(old&&!old.setup&&now>=old.open))p.opened=true
  if(old){
    s.revisions.push({previous:old,by:user.id,time:now,reason})
    s.periods[s.periods.indexOf(old)]=p
  }else s.periods.push(p)
  if(!old&&period(s).close<=now)s.active=p.id
  for(const a of s.apps.filter(a=>a.period===p.id))
    notify(s,a,now,'Informasi penerimaan diperbarui. '+reason+' Periksa kembali jadwal dan persyaratan.',p.close)
  audit(s,user,now,'Periode diberlakukan',p.id,reason,old?.version,p.version)
}
export function advance(s,now){
  const live=period(s)
  if(live.setup)return
  if(now>=live.open)live.opened=true
  if(now<live.close)return
  const next=s.periods.filter(p=>p.open>=live.close).sort((a,b)=>a.open-b.open)[0]
  if(next){
    s.active=next.id
    audit(s,null,now,'Tampilkan periode berikutnya',next.id)
  }
}
export function configuration({s,user,now,b,action}){
  if(!['config','propose','decide'].includes(action))return
  check(['admin','kepala'].includes(user.role),'Akses terbatas.',403)
  if(action==='config')return {proposals:s.proposals,revisions:s.revisions}
  if(action==='propose'){
    check(user.role==='admin','Khusus admin.',403)
    const prev=b.create?null:period(s,b.p?.id)
    check(!prev||prev.version===b.p.version,'Periode telah diperbarui. Muat ulang.',409)
    const p=validate(b.p,prev)
    ensureStable(s,p,prev)
    if(!prev)check(now<p.open&&p.open>=period(s).close,'Jadwalkan periode baru setelah periode aktif.')
    if(prev&&!prev.setup&&(now>=prev.open||prev.opened)){
      const reason=txt(b.reason,'alasan perubahan',400)
      const q={id:id(),p,by:user.id,time:now,reason,state:'Menunggu'}
      s.proposals.push(q)
      audit(s,user,now,'Usulan perubahan periode',p.id,reason)
      return {pending:true}
    }
    apply(s,p,prev,user,now,'Pengaturan awal periode')
    return {pending:false}
  }
  check(user.role==='kepala','Hanya kepala sekolah yang dapat memutuskan.',403)
  const q=s.proposals.find(x=>x.id===b.id&&x.state==='Menunggu')
  check(q&&q.by!==user.id,'Usulan tidak tersedia.',409)
  const old=period(s,q.p.id)
  q.state=b.approve===true?'Disetujui':'Ditolak'
  q.decidedBy=user.id
  q.decidedAt=now
  if(b.approve===true){
    check(q.p.version===old.version+1,'Versi sudah berubah. Minta admin mengajukan ulang.',409)
    apply(s,q.p,old,user,now,q.reason)
  }
  audit(s,user,now,q.state+' perubahan periode',q.id,q.reason)
  return {ok:true}
}
