import {randomBytes,randomInt,scryptSync,timingSafeEqual} from 'node:crypto'
import {check,id,audit,period} from './core.mjs'

export const staff=['admin','kepala','ketua','verifikator','pendamping']
const token=()=>randomBytes(32).toString('hex')
const hash=(secret,salt)=>scryptSync(secret,salt,32)
const email=v=>{
  check(typeof v==='string'&&v.length<=150&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()),'Masukkan email yang valid.')
  return v.trim().toLowerCase()
}
function credential(u,password){
  check(typeof password==='string'&&password.length>=12&&password.length<=128,'Kata sandi petugas minimal 12 karakter.')
  u.salt=token()
  u.password=hash(password,u.salt).toString('hex')
}
export function seed(s,demo,env){
  if(demo){
    for(const role of staff){
      const u={id:id(),role,name:'Simulasi '+role,contact:role+'@sekolah.example',active:true}
      credential(u,'Simulasi-PPDB')
      s.users.push(u)
    }
  }else{
    const user={id:id(),role:'admin',name:'Admin sekolah',contact:email(env.PPDB_ADMIN),active:true}
    credential(user,env.PPDB_PASSWORD)
    s.users.push(user)
    period(s).setup=true
  }
}
export function safeUser(u){
  if(!u)return null
  const {id,role,name,contact,active}=u
  return {id,role,name,contact,active}
}
export function authentication(demo,env,cache={}){
  const sessions=new Map(cache.sessions),challenges=new Map(cache.challenges),limits=new Map(cache.limits)
  function limit(k,n,now,ms=600000){
    let v=limits.get(k)
    if(!v||v.until<=now)limits.set(k,v={until:now+ms,count:0})
    check(++v.count<=n,'Terlalu banyak percobaan. Tunggu beberapa menit.',429)
  }
  function revoke(uid){
    for(const [key,x] of sessions)if(x.id===uid)sessions.delete(key)
    for(const [key,x] of challenges)if(x.uid===uid)challenges.delete(key)
  }
  function session(s,key,now){
    for(const m of [sessions,challenges,limits])for(const [k,v] of m)if(now>=v.until)m.delete(k)
    const x=sessions.get(key)
    if(!x)return null
    const user=s.users.find(u=>u.id===x.id&&u.active)
    if(!user)return null
    x.until=now+(user.role==='wali'?60:15)*60000
    return user
  }
  function run(c){
    const {s,user,b,action,key,now,ip}=c
    if(action==='otp'){
      limit('ip:'+ip,60,now)
      const contact=email(b.contact)
      limit('otp:'+contact,6,now)
      const u=s.users.find(u=>u.contact===contact)
      const recovery=b.recovery===true
      const mode=b.staff===true?'staff':'wali'
      const name=typeof b.name==='string'?b.name.trim().slice(0,100):''
      const p=period(s)
      if(mode==='staff'){
        const valid=u?.active&&staff.includes(u.role)&&typeof b.password==='string'&&b.password.length<129&&timingSafeEqual(Buffer.from(u.password,'hex'),hash(b.password,u.salt))
        check(valid&&!recovery,'Periksa email dan kata sandi petugas.',401)
      }else{
        check(!p.setup,'Layanan belum dibuka.',403)
        if(!u)check(p.mode==='local'||recovery,'Gunakan portal resmi daerah.',403)
        check(!u||(u.active&&u.role==='wali'),'Akun tidak tersedia untuk layanan ini.',403)
      }
      const challenge=token(),code=String(randomInt(100000,1000000))
      for(const [key,x] of challenges)if(x.contact===contact)challenges.delete(key)
      const old=recovery?email(b.old):null
      if(recovery)check(old!==contact,'Gunakan email baru yang berbeda.')
      challenges.set(challenge,{uid:u?.id,role:u?.role,contact,code,name,old,until:now+300000,tries:0})
      if(!demo)c.delivery={contact,code,challenge}
      return {challenge,...(demo?{demoCode:code}:{})}
    }
    if(action==='verify'){
      limit('verify:'+ip,80,now)
      const x=challenges.get(b.challenge)
      check(x&&x.tries<5&&now<x.until,'Kode kedaluwarsa. Minta kode baru.',401)
      x.tries++
      check(x.code===b.code,'Kode salah. Silakan periksa kembali.',401)
      challenges.delete(b.challenge)
      let u=s.users.find(u=>u.contact===x.contact)
      check(u?.id===x.uid&&u?.role===x.role&&u?.active!==false,'Akun berubah. Silakan masuk kembali.',409)
      if(x.old){
        const old=s.users.find(u=>u.contact===x.old&&u.active&&u.role==='wali')
        if(old&&!u){
          const r={id:id(),owner:old.id,contact:x.contact,time:now,state:'Menunggu'}
          s.recoveries.push(r)
          audit(s,null,now,'Permintaan pemulihan',r.id)
        }
        return {recovery:true}
      }
      if(!u){
        check(period(s).mode==='local'&&!period(s).setup,'Pendaftaran lokal tidak tersedia.',403)
        u={id:id(),name:x.name||'Wali',contact:x.contact,role:'wali',active:true}
        s.users.push(u)
      }
      sessions.delete(key)
      c.cookie=token()
      sessions.set(c.cookie,{id:u.id,until:now+(u.role==='wali'?60:15)*60000})
      audit(s,u,now,'Masuk',u.id)
      return {user:safeUser(u)}
    }
    if(action==='logout'){
      sessions.delete(key)
      if(user?.role==='pendamping')for(const a of s.apps)if(a.assist?.actor===user.id)delete a.assist
      if(user)audit(s,user,now,'Keluar',user.id)
      c.cookie=''
      return {ok:true}
    }
    if(action==='desk')limit('desk:'+user?.id,20,now)
    if(!['accounts','staff','recover'].includes(action))return
    check(user?.role==='admin','Akses terbatas.',403)
    if(action==='accounts')return {staff:s.users.filter(u=>u.role!=='wali').map(safeUser),requests:s.recoveries.filter(r=>r.state==='Menunggu').map(r=>({...r,old:s.users.find(u=>u.id===r.owner)?.contact})),logs:s.audit.filter(x=>['admin','sistem'].includes(x.role)).slice(-50).reverse()}
    if(action==='staff'){
      const contact=email(b.contact)
      let u=s.users.find(x=>x.contact===contact)
      check(!u||(u.id!==user.id&&u.role!=='wali'),'Tidak dapat mengubah akun ini.')
      check(staff.includes(b.role)&&typeof b.name==='string'&&b.name.trim().length>=2&&b.name.length<=90,'Periksa nama dan peran petugas.')
      if(!u){
        u={id:id(),contact}
        s.users.push(u)
      }
      if(!u.password||b.password)credential(u,b.password)
      audit(s,user,now,'Atur akses petugas',u.id,b.active?'Aktif':'Dinonaktifkan',u.role,b.role)
      Object.assign(u,{name:b.name.trim(),role:b.role,active:b.active===true})
      revoke(u.id)
      return {ok:true}
    }
    const r=s.recoveries.find(x=>x.id===b.id&&x.state==='Menunggu')
    check(r,'Permintaan sudah diproses.',409)
    if(b.approve===true){
      check(b.checked===true&&!s.users.some(x=>x.contact===r.contact)&&now-r.time<7*86400000,'Periksa identitas, umur permintaan dan ketersediaan email tujuan.')
      const u=s.users.find(x=>x.id===r.owner&&x.role==='wali')
      check(u,'Akun tidak tersedia.',404)
      u.contact=r.contact
      revoke(u.id)
      for(const req of s.recoveries)if(req.owner===r.owner&&req.state==='Menunggu')req.state='Batal'
    }
    r.state=b.approve===true?'Disetujui':'Ditolak'
    audit(s,user,now,'Pemulihan akses',r.id,r.state)
    return {ok:true}
  }
  async function deliver({contact,code,challenge}){
    try{
      const response=await fetch(env.PPDB_OTP_URL,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+env.PPDB_OTP_TOKEN},body:JSON.stringify({contact,code,expiresIn:300}),signal:AbortSignal.timeout(8000),redirect:'error'})
      if(!response.ok)throw Error()
    }catch{
      challenges.delete(challenge)
      check(false,'Kode gagal dikirim. Hubungi layanan sekolah.',503)
    }
  }
  function snapshot(){
    return {sessions:[...sessions],challenges:[...challenges],limits:[...limits]}
  }
  return {run,session,deliver,snapshot}
}
