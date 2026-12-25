import {createApp} from '../server.mjs'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {setTimeout as pause} from 'node:timers/promises'
import {randomUUID} from 'node:crypto'

const dir=mkdtempSync(join(tmpdir(),'ppdb-simulasi-'))
const seconds=Number(process.argv[2]||900)
const count=100
let offset=0
const server=createApp({demo:true,dir,clock:()=>Date.now()+offset})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const origin='http://127.0.0.1:'+server.address().port
const metrics={family:[],save:[]}
let errors=0
async function prepare(i){
  let cookie=''
  async function send(action,data={}){
    const res=await fetch(origin+'/api',{method:'POST',headers:{origin,'Content-Type':'application/json',cookie},body:JSON.stringify({action,...data})})
    if(res.headers.has('set-cookie'))cookie=res.headers.get('set-cookie').split(';')[0]
    const r=await res.json()
    if(!res.ok)throw Error(r.error)
    return r
  }
  const otp=await send('otp',{contact:'uji'+i+'@ppdb.example'})
  await send('verify',{challenge:otp.challenge,code:otp.demoCode})
  let {app}=await send('consent',{privacyVersion:1,requestId:randomUUID(),consent:true})
  return async round=>{
    const action=(i+round)%2?'save':'family'
    const start=performance.now()
    try{
      const r=await send(action,action==='save'?{id:app.id,version:app.version,fields:{name:'Simulasi '+i,address:'Jalan Uji '+round}}:{})
      if((r.app||r.apps[0]).id!==app.id)throw Error('Data tidak sesuai')
      if(r.app)app=r.app
      metrics[action].push(performance.now()-start)
    }catch(e){if(!errors)console.error(e.message);errors++}
  }
}
try{
  // Dua gelombang login simulasi sebelum pengukuran untuk menghormati pembatasan per IP.
  const clients=[]
  for(let i=0;i<count;i++){
    if(i===50)offset=601000
    clients.push(await prepare(i))
  }
  const start=Date.now(),stop=start+seconds*1000
  console.log('Mulai',new Date(start).toISOString(),count,'akun',seconds,'detik')
  for(let round=0;Date.now()<stop;round++){
    await Promise.all(clients.map(send=>send(round)))
    await pause(Math.max(0,Math.min(start+10000*(round+1),stop)-Date.now()))
  }
  const result={seconds:(Date.now()-start)/1000,count,errors}
  for(const [key,times] of Object.entries(metrics)){
    times.sort((a,b)=>a-b)
    const p95=Math.ceil(times[Math.ceil(times.length*.95)-1])
    result[key]={n:times.length,p95}
    if(!times.length||p95>2000)process.exitCode=1
  }
  if(errors)process.exitCode=1
  console.log(JSON.stringify(result))
}finally{
  server.close()
  await once(server,'close')
  rmSync(dir,{recursive:true,force:true})
}
