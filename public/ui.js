import icons from './icons.js'
export const esc=value=>String(value??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]))
export function icon(name,size=20){
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${icons[name]||icons.info}</svg>`
}
export const zones={'Asia/Jakarta':'WIB','Asia/Makassar':'WITA','Asia/Jayapura':'WIT'}
const offset=zone=>({'Asia/Jakarta':7,'Asia/Makassar':8,'Asia/Jayapura':9}[zone]||0)*3600000
export const local=(ms,zone)=>new Date(ms+offset(zone)).toISOString().slice(0,16)
export const epoch=(str,zone)=>Date.parse(str+'Z')-offset(zone)
export function date(ms,zone){
  if(!ms)return '—'
  return new Date(ms).toLocaleString('id-ID',{dateStyle:'long',timeStyle:'short',timeZone:zone})+' '+zones[zone]
}
export function badge(status){
  const color=['Selesai','Diterima','Terverifikasi','Lengkap','Disahkan','Sudah terbit','Disetujui'].includes(status)?'positive':
    ['Lewat tenggat','Ditolak','Tidak diterima','Tidak memenuhi syarat','Mengundurkan diri'].includes(status)?'negative':
    ['Perlu perbaikan','Perbaiki','Draf','Menunggu','Cadangan'].includes(status)?'pending':''
  return `<span class="badge ${color}">${esc(status)}</span>`
}
let timer
export function toast(message,kind='success'){
  const el=document.querySelector('#toast')
  el.textContent=message
  el.className=kind
  el.hidden=false
  clearTimeout(timer)
  timer=setTimeout(()=>{el.hidden=true},4200)
}
export function go(page){location.hash=page}
const cloud=document.documentElement.hasAttribute('data-cloud')
async function request(action,data,file){
  if(cloud)return (await import('./simulation.js')).request(action,data,file)
  let response
  try{
    response=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...data,action}),signal:AbortSignal.timeout(action==='upload'?60000:18000)})
  }catch{
    throw Object.assign(new Error('Koneksi terputus. Periksa jaringan dan coba lagi.'),{status:0})
  }
  if(!response.ok){
    const msg=await response.json().catch(()=>({}))
    throw Object.assign(new Error(msg.error||'Layanan tidak tersedia. Coba lagi.'),{status:response.status})
  }
  return response
}
export async function api(action,data={}){return (await request(action,data)).json()}
export async function upload(data,file){
  if(cloud)return (await request('upload',data,file)).json()
  const bytes=await new Promise((resolve,reject)=>{
    const reader=new FileReader()
    reader.onerror=()=>reject(Error('Berkas tidak terbaca.'))
    reader.onload=()=>resolve(reader.result.split(',')[1])
    reader.readAsDataURL(file)
  })
  return api('upload',{...data,bytes,type:file.type,fileName:file.name})
}
function save(response,blob){
  const link=document.createElement('a')
  link.href=URL.createObjectURL(blob)
  link.download=response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1]||'ppdb'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),60000)
}
export async function csv(action,data={}){
  const response=await request(action,data)
  save(response,await response.blob())
}
export async function download(kind,id,doc=''){
  const win=kind==='doc'?window.open('about:blank','_blank'):null
  if(win)win.opener=null
  try{
    if(cloud){
      const r=await request('link',{kind,id,doc})
      const blob=await r.blob()
      if(win){
        const url=URL.createObjectURL(blob)
        win.location.replace(url)
        setTimeout(()=>URL.revokeObjectURL(url),60000)
      }else save(r,blob)
      return
    }
    const {url}=await api('link',{kind,id,doc})
    if(win){win.location.replace(url);return}
    const r=await fetch(url)
    if(!r.ok)throw Error('Berkas tidak tersedia. Buka lagi dari akun Anda.')
    save(r,await r.blob())
  }catch(e){win?.close();throw e}
}
