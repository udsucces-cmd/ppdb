import {DatabaseSync} from 'node:sqlite'
import {randomBytes,createCipheriv,createDecipheriv} from 'node:crypto'
import {existsSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {check} from './core.mjs'

// SQLite menyimpan isi terenkripsi. Kunci produksi berasal dari luar direktori data.
export function store(dir,demo,env,init){
  mkdirSync(dir,{recursive:true,mode:0o700})
  const file=join(dir,'ppdb.sqlite'),keyFile=join(dir,'demo.key')
  if(demo&&!existsSync(keyFile)&&!existsSync(file))writeFileSync(keyFile,randomBytes(32),{flag:'wx',mode:0o600})
  const key=demo?readFileSync(keyFile):Buffer.from(env.PPDB_KEY||'','base64')
  check(key.length===32,'Kunci penyimpanan 32 byte diperlukan.')
  function encrypt(id,data){
    const nonce=randomBytes(12)
    const enc=createCipheriv('aes-256-gcm',key,nonce)
    enc.setAAD(Buffer.from(id))
    const body=Buffer.concat([enc.update(data),enc.final()])
    return Buffer.concat([nonce,enc.getAuthTag(),body])
  }
  function decrypt(id,bytes){
    const dec=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12))
    dec.setAAD(Buffer.from(id))
    dec.setAuthTag(bytes.subarray(12,28))
    return Buffer.concat([dec.update(bytes.subarray(28)),dec.final()])
  }
  const db=new DatabaseSync(file)
  db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS storage(id TEXT PRIMARY KEY, value BLOB NOT NULL)')
  const save=db.prepare('INSERT OR REPLACE INTO storage VALUES (?,?)')
  const get=db.prepare('SELECT value FROM storage WHERE id=?')
  const del=db.prepare('DELETE FROM storage WHERE id=?')
  const put=(id,bytes)=>save.run(id,encrypt(id,bytes))
  function read(id){
    const row=get.get(id)
    if(row)return decrypt(id,row.value)
  }
  const stateKey='ppdb-'+(demo?'simulasi':'sekolah')
  if(!get.get(stateKey)){
    check(!db.prepare('SELECT id FROM storage LIMIT 1').get(),'Direktori penyimpanan tidak sesuai mode.')
    put(stateKey,Buffer.from(JSON.stringify(init())))
  }
  // Objek diserialisasi dalam transaksi sinkron, tanpa await di antara pemeriksaan dan penulisan.
  // Log disimpan per bagian agar pertumbuhannya tidak memperlambat penyimpanan draf.
  let cached=read(stateKey).toString(), stamp
  const version=db.prepare('PRAGMA data_version')
  stamp=version.get().data_version
  function transaction(fn){
    db.exec('BEGIN IMMEDIATE')
    try{
      const current=version.get().data_version
      if(current!==stamp){cached=read(stateKey).toString(); stamp=current}
      const s=JSON.parse(cached)
      const result=fn(s,{read,put,remove:id=>del.run(id)})
      if(s.audit.length>=500){
        const next=s.audit.splice(0,400)
        put('log-'+(s.logCount||0),Buffer.from(JSON.stringify(next)))
        s.logCount=(s.logCount||0)+1
      }
      const data=JSON.stringify(s)
      if(data!==cached)put(stateKey,Buffer.from(data))
      db.exec('COMMIT')
      cached=data
      return result
    }catch(error){
      db.exec('ROLLBACK')
      throw error
    }
  }
  return {transaction,close:()=>db.close(),db}
}
