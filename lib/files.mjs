import {PDFDocument,StandardFonts,PDFDict,rgb} from 'pdf-lib'

import {createConnection} from 'node:net'
import {check,fail,id,period,track,audit} from './core.mjs'
import {reviewerDocs} from './applications.mjs'

const types={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',pdf:'application/pdf'}
const max=5*1024*1024
function scan(bytes,port){
  return new Promise((resolve,reject)=>{
    const socket=createConnection({host:'127.0.0.1',port})
    const unavailable=()=>{socket.destroy();reject(Object.assign(Error('Pemindai tidak tersedia. Coba lagi nanti.'),{status:503}))}
    socket.setTimeout(20000,unavailable)
    socket.on('error',unavailable)
    socket.on('connect',()=>{
      socket.write('zINSTREAM\0')
      for(let i=0;i<bytes.length;i+=65536){
        const chunk=bytes.subarray(i,i+65536)
        const size=Buffer.alloc(4)
        size.writeUInt32BE(chunk.length)
        socket.write(size)
        socket.write(chunk)
      }
      socket.write(Buffer.alloc(4))
    })
    let response=''
    socket.on('data',d=>{
      response+=d.toString()
      if(!response.includes('\0'))return
      if(response==='stream: OK\0')resolve()
      else if(response.includes('FOUND'))reject(Object.assign(Error('Berkas tidak lolos pemeriksaan keamanan.'),{status:400}))
      else unavailable()
      socket.destroy()
    })
    socket.on('close',()=>{if(!response.includes('\0'))unavailable()})
  })
}
export async function validateUpload(b,demo,env){
  check(typeof b.fileName==='string'&&b.fileName.length<=160&&/^[^/\\\x00-\x1f]+\.(pdf|png|jpe?g)$/i.test(b.fileName),'Gunakan nama berkas JPG, PNG atau PDF.')
  const ext=b.fileName.split('.').pop().toLowerCase(),type=types[ext]
  check(type===b.type&&typeof b.bytes==='string','Jenis berkas tidak cocok dengan namanya.')
  let bytes=Buffer.from(b.bytes,'base64')
  check(bytes.length>0&&bytes.length<=max,'Berkas harus berisi data dan tidak melebihi 5 MB.')
  if(!demo||env.PPDB_CLAMD_PORT)await scan(bytes,Number(env.PPDB_CLAMD_PORT||3310))
  try{
    if(ext==='pdf'){
      check(bytes.subarray(0,5).toString()==='%PDF-'&&bytes.subarray(-1024).toString('latin1').trimEnd().endsWith('%%EOF'),'PDF tidak valid.')
      const pdf=await PDFDocument.load(bytes,{throwOnInvalidObject:true,updateMetadata:false})
      check(pdf.getPageCount()>0&&pdf.getPageCount()<=100,'PDF harus berisi 1–100 halaman.')
      for(const [,obj] of pdf.context.enumerateIndirectObjects()){
        const dict=obj instanceof PDFDict?obj:obj.dict
        if(!dict)continue
        for(const key of dict.keys()){
          check(!['JS','JavaScript','AA','OpenAction','Launch','EmbeddedFiles','EmbeddedFile','RichMedia','XFA','EF'].includes(key.decodeText()),'Gunakan PDF biasa tanpa skrip atau lampiran.')
        }
      }
    }else{
      const {default:sharp}=await import('sharp')
      const img=sharp(bytes,{limitInputPixels:32000000,failOn:'warning'})
      const info=await img.metadata()
      check(info.format===(ext==='png'?'png':'jpeg')&&!info.pages,'Isi gambar tidak cocok dengan jenis berkas.')
      bytes=await img.autoOrient().toBuffer()
      check(bytes.length<=max,'Ukuran gambar setelah diperiksa melebihi 5 MB.')
    }
  }catch(e){
    if(e.status)throw e
    fail(400,'Isi berkas tidak valid, rusak, atau dilindungi kata sandi.')
  }
  return {file:{id:id(),fileName:b.fileName,type,size:bytes.length},bytes}
}

export function authorize(s,user,{id:appId,kind,doc}){
  const a=s.apps.find(a=>a.id===appId)
  const own=user?.role==='wali'&&a?.owner===user.id
  const reviewer=user?.role==='verifikator'&&a?.number
  const denied='Berkas tidak tersedia.'
  check(a&&(own||(reviewer&&kind==='doc')),denied,404)
  if(kind==='doc'){
    const docs=reviewer?reviewerDocs(a):a.docs
    check(typeof doc==='string'&&Object.hasOwn(docs,doc),denied,404)
    return docs[doc].id
  }
  check(a.number&&(kind==='proof'||(kind==='registration'&&a.registration?.status==='Selesai')),denied,404)
  return a.id
}
export function retrieve(s,user,now,params,db){
  const key=authorize(s,user,params)
  check(key===params.target,'Versi dokumen berubah. Muat ulang.',409)
  const a=s.apps.find(a=>a.id===params.id)
  audit(s,user,now,'Akses '+params.kind,key)
  if(params.kind==='doc'){
    const download=db.read(key)
    check(download,'Berkas tidak tersedia.',404)
    const docs=user.role==='verifikator'?reviewerDocs(a):a.docs
    const {type}=docs[params.doc]
    return {download,type,name:'dokumen.'+(type==='application/pdf'?'pdf':type==='image/jpeg'?'jpg':'png'),inline:true}
  }
  const p=period(s,a.period)
  const done=params.kind==='registration'
  const first=done?a:(a.versions?.[0]||a)
  return {receipt:{number:a.number,name:first.name,school:p.school,year:p.year,track:track(p,first.track).name,
    time:done?a.registration.completedAt:a.submittedAt,zone:p.zone,done,...(done?a.registrationInfo:a.proofInfo)}}
}

const blue=rgb(.10,.31,.86),navy=rgb(.07,.14,.26),slate=rgb(.31,.39,.51),pale=rgb(.93,.96,1)
export async function receipt(data,demo){
  const pdf=await PDFDocument.create()
  const {done,time,zone}=data
  pdf.setCreationDate(new Date(time))
  pdf.setModificationDate(new Date(time))
  const title=done?'Bukti daftar ulang':'Bukti pendaftaran'
  pdf.setTitle(title+' '+data.number)
  const page=pdf.addPage([595,600])
  const bold=await pdf.embedFont(StandardFonts.HelveticaBold)
  const normal=await pdf.embedFont(StandardFonts.Helvetica)
  const text=(str,x,y,size,font=normal,color=navy)=>page.drawText(str,{x,y,size,font,color})
  const box=(x,y,width,height,color)=>page.drawRectangle({x,y,width,height,color})
  const line=(str,x,y,w,font=normal,size=12,color=navy)=>{
    const safe=Array.from(String(str),c=>font.getCharacterSet().includes(c.codePointAt(0))?c:'?').join('')
    let row=''
    for(const ch of safe){
      if(font.widthOfTextAtSize(row+ch,size)>w){ text(row,x,y,size,font,color);row='';y-=size+4 }
      row+=ch
    }
    text(row,x,y,size,font,color)
    return y
  }
  box(0,591,595,9,blue)
  text('PPDB ONLINE',40,550,13,bold,blue)
  text(demo?'SIMULASI   /   DATA FIKTIF':data.year,390,550,10,bold,slate)
  text(title,40,496,27,bold)
  line(data.school+'   /   '+data.year,40,471,512,normal,13,slate)
  box(40,353,515,76,pale)
  text('NOMOR PENDAFTARAN',56,405,9,bold,blue)
  text(data.number,56,375,20,bold)
  const stamp=new Date(time).toLocaleString('id-ID',{timeZone:zone,dateStyle:'long',timeStyle:'short'})+' '+({'Asia/Jakarta':'WIB','Asia/Makassar':'WITA','Asia/Jayapura':'WIT'}[zone])
  let y=318
  for(const [k,v] of [['Nama calon murid',data.name],['Jalur',data.track],[done?'Selesai pada':'Dikirim pada',stamp]]){
    text(k,40,y,11,normal,slate)
    y=line(v,188,y,365,bold)-29
  }
  box(40,132,515,1,pale)
  text(done?'Pemeriksaan selesai':'Pantau status pendaftaran',40,104,13,bold,blue)
  line(done?'Petugas sudah memeriksa dokumen asli dan menyelesaikan daftar ulang. Simpan bukti ini.':'Masuk ke akun wali di PPDB Online dan pilih nama anak di menu Keluarga. Periksa pesan panitia untuk perbaikan dokumen dan hasil seleksi.',40,80,508,normal,11,slate)
  return {download:Buffer.from(await pdf.save()),type:'application/pdf',name:(done?'daftar-ulang-':'bukti-')+data.number+'.pdf'}
}
