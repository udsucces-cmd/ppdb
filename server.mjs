import http from 'node:http'
import https from 'node:https'
import {readFileSync,existsSync,statSync} from 'node:fs'
import {join,extname,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {initialState,period,track,check,fail,id} from './lib/core.mjs'
import {saveBackup} from './tools/backup.mjs'
import {store} from './lib/store.mjs'
import {authentication,safeUser,seed} from './lib/auth.mjs'
import {configuration,advance} from './lib/config.mjs'
import {authorize,retrieve,receipt,validateUpload} from './lib/files.mjs'
import {applications,tickApplications} from './lib/applications.mjs'
import {selection,tick} from './lib/selection.mjs'
import {retain} from './lib/retention.mjs'

const base=fileURLToPath(new URL('.',import.meta.url))
const kinds={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.woff2':'font/woff2','.svg':'image/svg+xml','.txt':'text/plain; charset=utf-8'}
const security={
  'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY',
  'Cache-Control':'private, no-store','Cross-Origin-Resource-Policy':'same-origin',
  'Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; img-src 'self' blob:; form-action 'self'",
  'Permissions-Policy':'camera=(), microphone=(), geolocation=()'
}
async function body(req){
  check(req.headers['content-type']?.split(';')[0]==='application/json','Gunakan JSON.',415)
  let size=0
  const chunks=[]
  for await(const part of req){
    size+=part.length
    check(size<=7100000,'Berkas melebihi 5 MB.',413)
    chunks.push(part)
  }
  let b
  try{b=JSON.parse(Buffer.concat(chunks).toString())}catch{fail(400,'Data tidak terbaca.')}
  check(b&&typeof b.action==='string'&&(b.action==='upload'||size<=512000),'Permintaan tidak valid.')
  return b
}
function json(res,data,status=200){
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'})
  res.end(JSON.stringify(data))
}
export function createApp({demo=true,dir=join(base,demo?'data-demo':'data'),clock=Date.now,initial,env=process.env}={}){
  if(!demo){
    check(env.PPDB_CERT&&env.PPDB_TLS_KEY&&env.PPDB_ORIGIN&&URL.parse(env.PPDB_ORIGIN)?.protocol==='https:','Siapkan HTTPS sekolah.')
    check(URL.parse(env.PPDB_OTP_URL)?.protocol==='https:'&&env.PPDB_OTP_TOKEN,'Siapkan layanan OTP.')
  }
  const storage=store(dir,demo,env,()=>{
    const s=initial||initialState(clock())
    if(!s.users.length)seed(s,demo,env)
    return s
  })
  const auth=authentication(demo,env),links=new Map()
  // Kelompokkan permintaan yang tiba bersamaan. Bukti hanya boleh dikirim
  // setelah ada salinan yang mencakup transaksi tersebut pada mode sekolah.
  let scheduled,activeBackup=Promise.resolve(),lastBackup=0,backupVersion=-1,version=0
  function protect(){
    if(demo||version===backupVersion)return Promise.resolve()
    if(!scheduled){
      scheduled=activeBackup.then(async()=>{
        await new Promise(resolve=>setTimeout(resolve,40))
        scheduled=null
        const at=version
        const days=storage.transaction(s=>period(s).backupRetention)
        await saveBackup(storage.db,env.PPDB_BACKUP_DIR,days,clock(),true)
        lastBackup=clock()
        backupVersion=at
      }).catch(()=>{
        scheduled=null
        fail(503,'Cadangan belum tersedia. Periksa status pengajuan dan coba lagi.')
      })
      activeBackup=scheduled.catch(()=>{})
    }
    return scheduled
  }
  function update(s,db,now){
    advance(s,now)
    tickApplications(s,now)
    tick(s,now)
    if(!s.lastRetention||now-s.lastRetention>=86400000){
      retain(s,now,db.remove)
      s.lastRetention=now
    }
    for(const [k,l] of links)if(l.until<=now)links.delete(k)
  }
  function dispatch(c,db){
    const {s,user,now,action,b,key}=c
    const p=period(s)
    if(action==='context'){
      if(p.setup&&user?.role!=='admin')return {demo,now,user:safeUser(user),setup:true}
      return {demo,now,p,periods:user?s.periods:[p],user:safeUser(user),inbox:user?.role==='wali'?s.inbox.filter(i=>i.owner===user.id).reverse():[]}
    }
    const sign=auth.run(c)
    if(sign)return sign
    check(user,'Masuk kembali untuk melanjutkan.',401)
    const config=configuration(c)
    if(config)return config
    if(action==='link'){
      const target=authorize(s,user,b)
      const code=id()
      links.set(code,{target,kind:b.kind,id:b.id,doc:b.doc,key,until:now+60000})
      return {url:'/unduh/'+code}
    }
    check(!p.setup,'Konfigurasi sekolah belum disahkan.',403)
    if(['consent','upload','save','submit','assist'].includes(action))check(p.mode==='local','Gunakan portal daerah.',403)
    const result=applications(c)??selection(c)
    check(result!==undefined,'Layanan tidak ditemukan.',404)
    if(c.file&&result.app?.docs?.[b.doc]?.id===c.file.id)db.put(c.file.id,c.bytes)
    if(action==='submit'||action==='inspectOriginals'){
      const a=s.apps.find(item=>item.id===b.id)
      const cfg=period(s,a.period)
      const k=action==='submit'?'proofInfo':'registrationInfo'
      a[k]??={school:cfg.school,zone:cfg.zone,year:cfg.year,track:track(cfg,a.track).name,name:a.name}
    }
    return result
  }
  async function handler(req,res){
    for(const [name,value] of Object.entries(security))res.setHeader(name,value)
    if(!demo)res.setHeader('Strict-Transport-Security','max-age=31536000')
    try{
      const host=req.headers.host
      if(demo)check(/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host),'Host tidak valid.',403)
      else check('https://'+host===env.PPDB_ORIGIN,'Host tidak valid.',403)
      const key=req.headers.cookie?.match(/(?:^|;\s*)ppdb=([0-9a-f]{64})(?:;|$)/)?.[1]
      const path=req.url.split('?')[0]
      let result
      if(req.method==='GET'&&path.startsWith('/unduh/')){
        const link=links.get(path.slice(7))
        const now=clock()
        check(link&&link.key===key&&now<link.until,'Tautan tidak tersedia. Buka lagi dari akun Anda.',404)
        result=storage.transaction((s,db)=>{
          const user=auth.session(s,key,now)
          check(user,'Sesi telah berakhir.',401)
          return retrieve(s,user,now,link,db)
        })
        if(result.receipt){
          await protect()
          result=await receipt(result.receipt,demo)
        }
      }else if(req.method==='GET'){
        const name=path==='/'?'index.html':path.slice(1)
        const fn=join(base,'public',name),type=kinds[extname(name)]
        check(/^[a-zA-Z0-9_.-]+$/.test(name)&&type&&existsSync(fn)&&statSync(fn).isFile(),'Halaman tidak ditemukan.',404)
        res.writeHead(200,{'Content-Type':type,'Cache-Control':/\.(woff2|png|svg)$/.test(name)?'public, max-age=86400':'no-cache'})
        return res.end(readFileSync(fn))
      }else{
        check(req.method==='POST'&&path==='/api','Layanan tidak ditemukan.',404)
        check(req.headers.origin===(demo?'http://'+host:env.PPDB_ORIGIN),'Asal permintaan tidak sesuai.',403)
        const b=await body(req)
        const c={action:b.action,b,ip:req.socket.remoteAddress,key}
        if(c.action==='upload'){
          storage.transaction(s=>{
            const u=auth.session(s,key,clock())
            check(u?.role==='wali'&&period(s).mode==='local'&&s.apps.some(a=>a.owner===u.id&&a.id===b.id),'Unggahan tidak diizinkan.',403)
          })
          Object.assign(c,await validateUpload(b,demo,env))
        }
        const now=clock()
        result=storage.transaction((s,db)=>{
          update(s,db,now)
          return dispatch(Object.assign(c,{s,now,user:auth.session(s,key,now)}),db)
        })
        if(!demo&&!['context','queue','family','config','accounts','selectionView','registrations','link','report'].includes(b.action))version++
        if(b.action==='submit'||b.action==='inspectOriginals')await protect()
        if(c.delivery)await auth.deliver(c.delivery)
        if(c.cookie!==undefined)res.setHeader('Set-Cookie','ppdb='+c.cookie+'; HttpOnly; Path=/; SameSite=Strict'+(demo?'':'; Secure')+(c.cookie?'':'; Max-Age=0'))
      }
      if(result.download){
        const name=result.name.replace(/[^a-zA-Z0-9_.-]/g,'_')
        res.writeHead(200,{'Content-Type':result.type,'Content-Disposition':(result.inline?'inline':'attachment')+'; filename="'+name+'"'})
        res.end(result.download)
      }else json(res,result)
    }catch(error){
      if(!error.status)console.error('Permintaan gagal',error.name,error.code||'',error.stack?.split('\n')[1])
      if(!res.headersSent)json(res,{error:error.status?error.message:'Layanan terganggu. Coba lagi.'},error.status||500)
      else res.destroy()
    }
  }
  const server=demo?http.createServer(handler):https.createServer({key:readFileSync(env.PPDB_TLS_KEY),cert:readFileSync(env.PPDB_CERT)},handler)
  const timer=setInterval(()=>{
    try{
      storage.transaction((s,db)=>update(s,db,clock()))
      if(!demo&&clock()-lastBackup>=600000){
        version++
        protect().catch(()=>console.error('Pencadangan gagal. Periksa penyimpanan cadangan.'))
      }
    }catch(e){console.error('Gagal menjalankan jadwal',e.code||e.name)}
  },30000)
  timer.unref()
  server.on('close',()=>{clearInterval(timer);if(demo)storage.close();else activeBackup.finally(()=>storage.close())})
  return server
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  check(['simulasi','sekolah'].includes(process.env.PPDB_MODE||'simulasi'),'Mode PPDB tidak valid.')
  const demo=process.env.PPDB_MODE!=='sekolah'
  const port=Number(process.env.PORT||4173)
  const server=createApp({demo})
  server.listen(port,demo?'127.0.0.1':(process.env.PPDB_HOST||'127.0.0.1'),()=>{
    console.log(demo?'Simulasi PPDB • http://127.0.0.1:'+port:process.env.PPDB_ORIGIN)
  })
}
