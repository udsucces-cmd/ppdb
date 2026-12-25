import {createApp} from '../server.mjs'
import {execFile} from 'node:child_process'
const origin='http://127.0.0.1:4173'
function show(){
  console.log('PPDB Online - simulasi sekolah dengan data fiktif\n'+origin)
  if(process.platform==='win32')execFile('rundll32.exe',['url.dll,FileProtocolHandler',origin],{windowsHide:true},error=>{
    if(error)console.log('Buka alamat di atas di peramban.')
  })
}
let exists=false
try{
  const response=await fetch(origin+'/api',{method:'POST',headers:{origin,'Content-Type':'application/json'},
    body:JSON.stringify({action:'context'}),signal:AbortSignal.timeout(2500)})
  const data=await response.json()
  exists=data.demo&&data.p?.tracks&&data.p?.year
}catch{}
if(exists)show()
else{
  const server=createApp({demo:true})
  server.on('error',error=>{
    console.error(error.code==='EADDRINUSE'?'Port 4173 sedang digunakan aplikasi lain.':'Simulasi gagal dijalankan.')
    process.exitCode=1
  })
  server.listen(4173,'127.0.0.1',()=>{
    show()
    console.log('Biarkan jendela ini terbuka. Tekan Ctrl+C untuk menghentikan server.')
  })
}
