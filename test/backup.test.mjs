import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { id, initialState } from '../lib/core.mjs'
import { applications } from '../lib/applications.mjs'
import { retrieve, receipt } from '../lib/files.mjs'
import { store } from '../lib/store.mjs'
import { restoreBackup, runBackup, saveBackup } from '../tools/backup.mjs'

const now = Date.parse('2027-06-15T09:00:00+08:00')
const day = 86400000
const user = { id:'contoh', role:'wali', name:'Wali Contoh', contact:'wali@example.org' }
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRukAAAAASUVORK5CYII=','base64')

function temporary(t) {
  const parent = realpathSync(fileURLToPath(new URL('.',import.meta.url)))
  const root = mkdtempSync(join(parent,'uji-ppdb-'))
  t.after(() => {
    assert.equal(dirname(realpathSync(root)),parent)
    assert.ok(basename(root).startsWith('uji-ppdb-'))
    rmSync(root,{recursive:true})
  })
  return root
}

function prepare(s, db) {
  s.users.push(user)
  const act = (action,a={},payload={},file) =>
    applications({s,user,now,action,file,b:{id:a.id,version:a.version,...payload}}).app
  const draft = () => act('consent',{}, {consent:true,privacyVersion:1,requestId:id()})
  let a = act('save',draft(),{fields:{
    name:'Nara Samudra Fiktif',birth:'2014-06-18',guardian:user.name,relation:'Ibu',
    track:'domisili',school:'SD Angkasa',address:'Jalan Langit'
  }})
  for (const doc of ['akta','kk']) {
    const file = {id:id(),fileName:doc+'.png',type:'image/png',size:png.length}
    a = act('upload',a,{doc},file)
    db.put(file.id,png)
  }
  a = act('submit',a,{confirmed:true})
  act('save',draft(),{fields:{name:'Awan Cerah Fiktif',guardian:user.name}})
  return a
}

async function readBack(storage, a) {
  const { proof, doc, apps } = storage.transaction((s,db) => {
    const proof = retrieve(s,user,now,{kind:'proof',id:a.id,target:a.id},db)
    const doc = retrieve(s,user,now,{kind:'doc',id:a.id,doc:'akta',target:a.docs.akta.id},db)
    const {apps} = applications({s,user,now,action:'family',b:{}})
    return {proof,doc,apps}
  })
  return {pdf:(await receipt(proof.receipt,false)).download, doc:doc.download, apps}
}

test('Pemulihan salinan daring mencakup bukti yang sudah terbit, berkas privat dan draf terakhir', async t => {
  const root = temporary(t)
  const backups = join(root,'cadangan')
  const env = {PPDB_MODE:'sekolah',PPDB_KEY:randomBytes(32).toString('base64')}
  const storage = store(join(root,'data'),false,env,()=>initialState(now))
  let expected, path, a
  try {
    a = storage.transaction(prepare)
    expected = await readBack(storage,a)
    path = await saveBackup(storage.db,backups,7,now)
    // Perubahan berikutnya tidak boleh mengubah titik pemulihan tadi.
    storage.transaction(s=>{s.apps[1].name='Perubahan setelah cadangan'})
  } finally { storage.close() }
  assert.deepEqual(readdirSync(backups),[basename(path)])
  const ciphertext = readFileSync(path)
  for (const secret of [user.contact,env.PPDB_KEY,Buffer.from(env.PPDB_KEY,'base64'),png,a.name,a.number]) {
    assert.equal(ciphertext.includes(secret),false)
  }
  const start = performance.now()
  const target = join(root,'pulih')
  restoreBackup(path,target,'sekolah')
  assert.deepEqual(readdirSync(target),['ppdb.sqlite'])
  const recovered = store(target,false,env,()=>assert.fail('Basis data tak boleh dibuat ulang.'))
  try {
    const result = await readBack(recovered,a)
    assert.deepEqual(result,expected)
    assert.deepEqual(result.doc,png)
    assert.equal(result.pdf.subarray(0,5).toString(),'%PDF-')
    assert.equal(result.apps[0].number,a.number)
    assert.equal(result.apps[1].status,'Draf')
    assert.equal(result.apps[1].name,'Awan Cerah Fiktif')
    const elapsed = performance.now()-start
    t.diagnostic('Pemulihan hingga pemeriksaan dua pengajuan dan PDF selesai dalam '+elapsed.toFixed(1)+' ms.')
    assert.ok(elapsed < 2*3600000)
  } finally { recovered.close() }
})

test('Retensi cadangan hanya menghapus salinan kedaluwarsa dari instalasi yang sama', async t => {
  const root = temporary(t)
  const backups = join(root,'cadangan')
  const a = store(join(root,'a'),true,{},()=>initialState(now))
  const b = store(join(root,'b'),true,{},()=>initialState(now))
  try {
    const old = await saveBackup(a.db,backups,1,now)
    const other = await saveBackup(b.db,backups,1,now)
    const unrelated = join(backups,'data-lain.sqlite')
    const invalid = old.replace(/[0-9a-f-]{36}\.sqlite$/,id()+'.sqlite')
    writeFileSync(unrelated,'arsip lain',{flag:'wx'})
    writeFileSync(invalid,'bukan basis data',{flag:'wx'})
    const list = await Promise.all([1,2].map(i=>saveBackup(a.db,backups,1,now+i)))
    assert.ok(existsSync(old))
    await saveBackup(a.db,backups,1,now+day)
    assert.equal(existsSync(old),false)
    for (const path of [other,unrelated,invalid,...list]) assert.ok(existsSync(path))
    assert.equal(readdirSync(backups).some(file=>file.endsWith('.part')),false)
    await assert.rejects(saveBackup(a.db,backups,0,now+day*2),/Masa simpan/)
  } finally { a.close(); b.close() }
})

test('Perintah create dan restore memisahkan kunci, menolak mode berbeda dan direktori berisi', async t=>{
  const root = temporary(t)
  const env = {PPDB_BACKUP_DIR:join(root,'arsip')}
  const source = join(root,'data-demo')
  const target = join(root,'pulih')
  const testDb = store(source,true,env,()=>initialState(now))
  testDb.close()
  const path = await runBackup(['create'],env,root)
  assert.equal(dirname(path),env.PPDB_BACKUP_DIR)
  assert.equal(readFileSync(path).includes(readFileSync(join(source,'demo.key'))),false)
  const args = ['restore',basename(path),target]
  await assert.rejects(runBackup(args,{...env,PPDB_MODE:'sekolah'},root),/mode PPDB/)
  assert.equal(existsSync(target),false)
  await runBackup(args,env,root)
  assert.deepEqual(readdirSync(target),['ppdb.sqlite'])
  assert.deepEqual(readFileSync(join(target,'ppdb.sqlite')),readFileSync(path))
  await assert.rejects(runBackup(args,env,root),/harus kosong/)
  assert.deepEqual(readFileSync(join(target,'ppdb.sqlite')),readFileSync(path))
})

