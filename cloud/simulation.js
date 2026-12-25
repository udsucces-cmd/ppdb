// Layanan simulasi Vercel. IndexedDB menyimpan berkas dan status yang disegel.
// Dokumen calon murid tidak pernah dikirim ke alamat publik ini.
const name='ppdb-simulasi-v1'
const connection=new Promise((resolve,reject)=>{
  const open=indexedDB.open(name,1)
  open.onupgradeneeded=()=>open.result.createObjectStore('data')
  open.onsuccess=()=>resolve(open.result)
  open.onerror=()=>reject(Error('Aktifkan penyimpanan situs untuk membuka simulasi.'))
})
async function read(key){
  const db=await connection
  return await new Promise((resolve,reject)=>{
    const r=db.transaction('data').objectStore('data').get(key)
    r.onsuccess=()=>resolve(r.result)
    r.onerror=()=>reject(Error('Data simulasi belum dapat dibaca.'))
  })
}
async function persist(packet,document){
  const db=await connection
  await new Promise((resolve,reject)=>{
    const tx=db.transaction('data','readwrite')
    const table=tx.objectStore('data')
    table.put(packet.snapshot,'state')
    for(const id of packet.removed||[])table.delete(id)
    if(document){
      table.put(document.content,document.id)
      table.put(document.key,'key')
    }
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(Error('Penyimpanan peramban gagal. Periksa ruang kosong dan coba lagi.'))
  })
}
async function encryptFile(file){
  const key=await read('key')||await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const bytes=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,await file.arrayBuffer())
  return {key,content:{bytes,iv,type:file.type}}
}
async function decryptFile(id){
  const [key,doc]=await Promise.all([read('key'),read(id)])
  if(!key||!doc)throw Error('Dokumen tidak tersedia pada peramban ini.')
  const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:doc.iv},key,doc.bytes)
  return new Blob([bytes],{type:doc.type})
}
async function validate(file){
  if(!file.size||file.size>5242880)throw Error('Pilih berkas hingga 5 MB.')
  const bytes=new Uint8Array(await file.arrayBuffer())
  const format=file.type
  if(format==='application/pdf'){
    const {PDFDocument,PDFDict}=await import('./pdf-lib.js')
    const pdf=await PDFDocument.load(bytes,{throwOnInvalidObject:true,updateMetadata:false})
    if(!pdf.getPageCount()||pdf.getPageCount()>100)throw Error()
    for(const [,obj] of pdf.context.enumerateIndirectObjects()){
      const dict=obj instanceof PDFDict?obj:obj.dict
      for(const key of dict?.keys()||[]){
        if(['JS','JavaScript','AA','OpenAction','Launch','EmbeddedFiles','EmbeddedFile','RichMedia','XFA','EF'].includes(key.decodeText()))throw Error()
      }
    }
    return
  }
  const sig=format==='image/png'?[137,80,78,71,13,10,26,10]:format==='image/jpeg'?[255,216,255]:null
  if(!sig||!sig.every((b,i)=>bytes[i]===b))throw Error()
  const img=await createImageBitmap(file)
  const size=img.width*img.height
  img.close()
  if(!size||size>32000000)throw Error()
}
function asResponse({name,type},blob){
  return new Response(blob,{headers:{'Content-Type':type,'Content-Disposition':'attachment; filename="'+name+'"'}})
}
async function exchange(action,data,file){
  const snapshot=await read('state')
  if(file){
    try{await validate(file)}catch{throw Error('Berkas tidak valid. Pilih JPG, PNG atau PDF biasa hingga 5 MB.')}
    data={...data,file:{fileName:file.name,type:file.type,size:file.size}}
  }
  let packet,response
  try{
    response=await fetch('/api/ppdb',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({...data,action,snapshot}),signal:AbortSignal.timeout(30000)})
    packet=await response.json()
  }catch{
    throw Object.assign(Error('Koneksi terputus. Periksa jaringan dan coba lagi.'),{status:0})
  }
  let doc
  if(file&&response.ok){
    const target=packet.result.app.docs[data.doc]
    doc={id:target.id,...await encryptFile(file)}
  }
  if(packet.snapshot)await persist(packet,doc)
  if(!response.ok)throw Object.assign(Error(packet.error||'Simulasi belum tersedia.'),{status:response.status})
  if(packet.file){
    const raw=Uint8Array.from(atob(packet.file.content),v=>v.charCodeAt(0))
    return asResponse(packet.file,raw)
  }
  if(packet.result.documentId){
    const blob=await decryptFile(packet.result.documentId)
    return asResponse({type:blob.type,name:'dokumen.'+blob.type.split('/')[1]},blob)
  }
  return Response.json(packet.result)
}
export function request(action,data,file){
  if(!navigator.locks)throw Error('Gunakan peramban terbaru melalui HTTPS untuk simulasi ini.')
  // Seluruh tab harus membaca versi terbaru sebelum melakukan perubahan.
  return navigator.locks.request(name,()=>exchange(action,data,file))
}
