import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto'
import {initialState,check,fail,id,audit} from '../lib/core.mjs'
import {seed,authentication} from '../lib/auth.mjs'
import {service} from '../lib/service.mjs'
import {authorize,retrieve,receipt} from '../lib/files.mjs'

// Khusus simulasi. Setiap profil membawa salinan miliknya di IndexedDB.
// Tidak ada data bersama, akses disk server, atau kredensial sekolah di sini.
const limit=1800000
const aad=Buffer.from('ppdb.simulation.v1')
function seal(state,key){
  const nonce=randomBytes(12)
  const cipher=createCipheriv('aes-256-gcm',key,nonce)
  cipher.setAAD(aad)
  const body=Buffer.concat([cipher.update(JSON.stringify(state)),cipher.final()])
  check(body.length<=limit,'Simulasi ini sudah penuh. Gunakan profil peramban baru untuk melanjutkan.',413)
  return Buffer.concat([nonce,cipher.getAuthTag(),body]).toString('base64')
}
function unseal(data,key){
  check(typeof data==='string'&&data.length<=2500000,'Ukuran simulasi tidak sesuai.',413)
  try{
    const bytes=Buffer.from(data,'base64')
    const decipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12))
    decipher.setAAD(aad)
    decipher.setAuthTag(bytes.subarray(12,28))
    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString())
  }catch{
    fail(409,'Data simulasi tidak cocok dengan cookie peramban. Gunakan profil asal atau mulai dengan profil baru.')
  }
}
function reply(res,status,payload){
  res.statusCode=status
  res.setHeader('Content-Type','application/json; charset=utf-8')
  res.end(JSON.stringify(payload))
}
function metadata(file){
  const ext=String(file?.fileName).split('.').pop().toLowerCase()
  const types={pdf:'application/pdf',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg'}
  check(typeof file?.fileName==='string'&&file.fileName.length<=160&&!/[/\\\x00-\x1f]/.test(file.fileName)&&
    Object.hasOwn(types,ext)&&types[ext]===file.type&&Number.isInteger(file.size)&&file.size>0&&file.size<=5242880,
    'Pilih JPG, PNG atau PDF yang valid hingga 5 MB.')
  return {id:id(),fileName:file.fileName,type:file.type,size:file.size}
}
async function handle(c,db,auth){
  const {s,user,action,b,now}=c
  if(action==='link'){
    check(user,'Masuk kembali untuk melanjutkan.',401)
    const target=authorize(s,user,b)
    if(b.kind==='doc'){
      audit(s,user,now,'Akses doc',target)
      return {documentId:target}
    }
    const result=retrieve(s,user,now,{...b,target},db)
    return await receipt(result.receipt,true)
  }
  if(action==='upload')c.file=metadata(b.file)
  const {dispatch}=service({auth,links:new Map(),demo:true})
  return dispatch(c,db)
}
export default async function ppdb(req,res){
  res.setHeader('Cache-Control','private, no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  try{
    check(req.method==='POST','Gunakan POST.',405)
    const host=req.headers.host
    const loopback=/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)
    check(req.headers.origin===(loopback?'http://':'https://')+host,'Asal permintaan tidak sesuai.',403)
    check(req.headers['content-type']?.split(';')[0]==='application/json','Gunakan JSON.',415)
    const {snapshot,...b}=req.body||{}
    check(typeof b.action==='string'&&JSON.stringify(b).length<=300000,'Permintaan tidak valid.')
    const token=req.headers.cookie?.match(/(?:^|;\s*)ppdb_sim=([0-9a-f]{64})(?:;|$)/)?.[1]
    check(!snapshot||token,'Cookie simulasi tidak tersedia. Aktifkan cookie atau gunakan profil baru.',409)
    const key=token?Buffer.from(token,'hex'):randomBytes(32)
    const now=Date.now()
    const state=snapshot?unseal(snapshot,key):{s:initialState(now)}
    if(!snapshot){
      check(b.action==='context','Buka ulang beranda simulasi.',409)
      seed(state.s,true,{})
    }
    res.setHeader('Set-Cookie','ppdb_sim='+key.toString('hex')+'; HttpOnly; Path=/; SameSite=Strict; Max-Age=31536000'+(loopback?'':'; Secure'))
    const auth=authentication(true,{},state.auth)
    const removed=[]
    const db={remove:doc=>removed.push(doc),put:()=>{}}
    const s=state.s
    service({auth,links:new Map(),demo:true}).update(s,db,now)
    const user=auth.session(s,state.session,now)
    const c={s,now,action:b.action,b,user,key:state.session,ip:'demo'}
    let result
    try{
      result=await handle(c,db,auth)
    }catch(e){
      // Simpan hitungan percobaan OTP yang gagal, tanpa menerapkan mutasi pengajuan yang ditolak.
      if(!e.status||!['otp','verify','desk'].includes(b.action))throw e
      state.auth=auth.snapshot()
      return reply(res,e.status,{error:e.message,snapshot:seal(state,key),removed})
    }
    if(c.cookie!==undefined)state.session=c.cookie
    state.auth=auth.snapshot()
    const packet={snapshot:seal(state,key),removed}
    if(result.download){
      packet.file={content:result.download.toString('base64'),type:result.type,name:result.name}
    }else packet.result=result
    reply(res,200,packet)
  }catch(e){
    if(!e.status)console.error('Kesalahan fungsi simulasi',e.name,e.code||'')
    reply(res,e.status||500,{error:e.status?e.message:'Simulasi terganggu. Muat ulang dan coba lagi.'})
  }
}
