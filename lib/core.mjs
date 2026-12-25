import {randomUUID} from 'node:crypto'

export const id = randomUUID
export function fail(status,message) {throw Object.assign(new Error(message),{status})}
export function check(condition,message,status=400){if(!condition) fail(status,message)}
export function period(s,pid=s.active){
  return s.periods.find(p=>p.id===pid) ?? fail(404,'Periode tidak ditemukan.')
}
export function track(p,tid){
  return p.tracks.find(t=>t.id===tid) ?? fail(400,'Pilih jalur yang tersedia.')
}
export function audit(s,user,now,action,object,reason='',from='',to=''){
  const clean = value => String(value??'').replace(/\d(?:[ .-]?\d){7,}/g,'[disamarkan]').slice(0,500)
  s.audit.push({id:id(),actor:user?.id??'sistem',role:user?.role??'sistem',time:now,action,object,reason:clean(reason),from:clean(from),to:clean(to)})
}
export function notify(s,a,now,message,deadline=null){
  s.inbox.push({id:id(),owner:a.owner,appId:a.id,time:now,message,deadline})
}
export function initialState(now=Date.now()){
  const day=86400000
  const year=new Date(now+day*184).getUTCFullYear()
  const base=Math.floor(now/day)*day
  const items=[
    ['domisili','Domisili',48,'Bagi calon murid yang berdomisili di wilayah penerimaan sekolah.'],
    ['afirmasi','Afirmasi',24,'Untuk keluarga kurang mampu dan penyandang disabilitas.','Bukti afirmasi'],
    ['prestasi','Prestasi',36,'Untuk calon murid dengan prestasi akademik atau nonakademik.','Bukti prestasi'],
    ['mutasi','Mutasi',12,'Untuk perpindahan tugas orang tua atau anak guru.','Surat tugas orang tua']
  ]
  const p={
    id:'p1',school:'SMP Nusantara',level:'SMP',year:year+'/'+(year+1),mode:'local',url:'',zone:'Asia/Makassar',capacity:120,
    open:base-3*day,close:base+11*day+7*3600000,announce:base+15*day,regOpen:base+16*day,regClose:base+20*day+7*3600000,appealClose:base+17*day,
    tracks:items.map(([id,name,quota,requirements,extra])=>({id,name,quota,requirements,docs:[
      {id:'akta',name:'Akta kelahiran',required:true},{id:'kk',name:'Kartu keluarga',required:true},
      ...(extra?[{id:'pendukung',name:extra,required:true}]:[])]})),
    nik:false,nisn:false,location:'Ruang layanan SMP Nusantara, Jl. Pendidikan No. 12',originals:'Akta kelahiran, kartu keluarga, dan bukti sesuai jalur yang dipilih.',
    contact:'panitia@nusantara.example',hours:'Senin–Jumat, 08.00–15.00',privacy:'Panitia menggunakan identitas anak, informasi keluarga, pilihan jalur dan dokumen untuk memeriksa pendaftaran, seleksi, serta daftar ulang. Hanya petugas berwenang yang dapat mengakses data sesuai tugasnya. Wali dapat meminta koreksi melalui layanan panitia.',
    retention:365,docRetention:90,backupRetention:30,version:1
  }
  return {active:p.id,periods:[p],users:[],apps:[],inbox:[],audit:[],complaints:[],selections:[],proposals:[],revisions:[],recoveries:[]}
}
