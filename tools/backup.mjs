import { backup, DatabaseSync } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'
import { closeSync, constants, copyFileSync, linkSync, lstatSync, mkdirSync, openSync,
  readdirSync, realpathSync, unlinkSync } from 'node:fs'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { check, period } from '../lib/core.mjs'
import { store } from '../lib/store.mjs'

const base = fileURLToPath(new URL('../', import.meta.url))
const marker = 0x50504442 // PPDB
const pending = new WeakMap()
const filename = /^(\d{1,15})-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.sqlite$/

function outsidePublic(dir) {
  const path = relative(join(base,'public'), dir)
  check(isAbsolute(path) || path === '..' || path.startsWith('..' + sep),
    'Cadangan dan hasil pemulihan harus berada di luar direktori publik.')
}

function privateDirectory(directory, empty = false) {
  check(typeof directory === 'string' && directory.trim(), 'Direktori belum ditentukan.')
  const dir = resolve(directory)
  outsidePublic(dir)
  mkdirSync(dir, { recursive:true, mode:0o700 })
  check(lstatSync(dir).isDirectory(), 'Gunakan direktori lokal tanpa tautan simbolis.')
  const real = realpathSync(dir)
  outsidePublic(real)
  if (empty) check(!readdirSync(real).length, 'Direktori pemulihan harus kosong.')
  return real
}

function modeOf(db) {
  const rows = db.prepare("SELECT id FROM storage WHERE id IN ('ppdb-simulasi','ppdb-sekolah')").all()
  check(rows.length === 1, 'Basis data PPDB tidak ditemukan.')
  return rows[0].id.slice('ppdb-'.length)
}

function inspect(file, mode, integrity) {
  check(lstatSync(file).isFile(), 'Pilih berkas cadangan biasa.')
  const db = new DatabaseSync(file, {readOnly:true})
  try {
    check(db.prepare('PRAGMA application_id').get().application_id === marker && modeOf(db) === mode,
      'Cadangan tidak sesuai dengan mode PPDB.')
    if (integrity) check(db.prepare('PRAGMA quick_check(1)').get().quick_check === 'ok',
      'Pemeriksaan cadangan gagal.')
  } finally { db.close() }
}

function removeExpired(dir, prefix, mode, until, current = null) {
  for (const entry of readdirSync(dir, {withFileTypes:true})) {
    if (!entry.isFile() || !entry.name.startsWith(prefix)) continue
    const match = filename.exec(entry.name.slice(prefix.length))
    if (!match || entry.name===current?.name) continue
    const stamp=Number(match[1])
    const replaced = current && stamp<=current.time && Math.floor(stamp/86400000)===Math.floor(current.time/86400000)
    if (stamp>until && !replaced) continue
    const path = join(dir,entry.name)
    try {
      if (lstatSync(path).nlink !== 1) continue
      inspect(path, mode, false)
    } catch {
      // File yang tak dikenali, berubah atau rusak tidak pernah dihapus otomatis.
      continue
    }
    unlinkSync(path)
  }
}

async function snapshot(db, directory, days, now, automatic) {
  check(Number.isSafeInteger(days) && days >= 1 && days <= 3650, 'Masa simpan cadangan tidak valid.')
  check(Number.isSafeInteger(now) && now > 0 && now < 1e15, 'Waktu cadangan tidak valid.')
  const mode = modeOf(db)
  const dir = privateDirectory(directory)
  const source = db.prepare('PRAGMA database_list').get().file
  check(source, 'Basis data harus tersimpan di disk.')
  // Pisahkan masa simpan jika beberapa instalasi memakai direktori cadangan bersama.
  const tag = createHash('sha256').update(realpathSync(source)).digest('hex').slice(0,16)
  const prefix = 'ppdb-v1-' + mode + '-' + tag + '-'
  const auto = prefix + 'auto-'
  const name = (automatic?auto:prefix) + now + '-' + randomUUID() + '.sqlite'
  const final = join(dir,name)
  const temp = join(dir,'.' + name + '.part')
  closeSync(openSync(temp, 'wx', 0o600))
  try {
    // SQLite menyalin keadaan transaksi yang telah selesai, termasuk perubahan di WAL.
    await backup(db, temp)
    const copy = new DatabaseSync(temp)
    try {
      check(copy.prepare('PRAGMA journal_mode=DELETE').get().journal_mode === 'delete',
        'Gagal menyiapkan cadangan mandiri.')
      copy.exec('PRAGMA application_id=' + marker)
    } finally { copy.close() }
    inspect(temp, mode, true)
    // Publikasikan hanya setelah validasi dan jangan pernah menimpa berkas lain.
    try { linkSync(temp,final) } catch (e) {
      if (!['ENOSYS','ENOTSUP','EPERM'].includes(e.code)) throw e
      copyFileSync(temp,final,constants.COPYFILE_EXCL)
    }
  } finally { unlinkSync(temp) }
  removeExpired(dir,prefix,mode,now-days*86400000)
  // Pertahankan salinan otomatis terbaru per hari. Cadangan manual berdiri sendiri.
  removeExpired(dir,auto,mode,now-days*86400000,automatic?{name,time:now}:null)
  return final
}

// Panggil sesudah COMMIT. Jika beberapa pengiriman bersamaan, urutkan salinan
// per koneksi agar setiap pemanggil menunggu cadangan yang memuat pengajuannya.
export function saveBackup(db, directory = join(base,'backups'), days, now = Date.now(), automatic = false) {
  const previous = pending.get(db) || Promise.resolve()
  const task = previous.then(() => snapshot(db,directory,days,now,automatic))
  pending.set(db,task.catch(() => {}))
  return task
}

export function restoreBackup(file, directory, mode) {
  const source = resolve(file)
  inspect(source,mode,true)
  const target = join(privateDirectory(directory,true),'ppdb.sqlite')
  copyFileSync(source,target,constants.COPYFILE_EXCL)
  inspect(target,mode,true)
  return target
}

export async function runBackup(args, env, root = base) {
  const mode = env.PPDB_MODE || 'simulasi'
  check(['simulasi','sekolah'].includes(mode), 'Pilih mode simulasi atau sekolah.')
  const demo = mode === 'simulasi'
  const dir = env.PPDB_BACKUP_DIR || join(root,'backups')
  if (args.length === 1 && args[0] === 'create') {
    const data = join(root, demo ? 'data-demo' : 'data')
    check(lstatSync(join(data,'ppdb.sqlite')).isFile(), 'Basis data tidak ditemukan.')
    const storage = store(data,demo,env,() => { throw Error('Basis data belum disiapkan.') })
    try {
      const days = storage.transaction(s => period(s).backupRetention)
      return await saveBackup(storage.db,dir,days)
    } finally { storage.close() }
  }
  check(args.length === 3 && args[0] === 'restore',
    'Gunakan npm run backup -- create atau npm run backup -- restore <berkas> <direktori-kosong>.')
  const source = basename(args[1]) === args[1] ? join(dir,args[1]) : args[1]
  return restoreBackup(source,args[2],mode)
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const file = await runBackup(process.argv.slice(2),process.env)
    console.log('Basis data terenkripsi tersimpan di ' + file)
    console.log(process.env.PPDB_MODE === 'sekolah'
      ? 'Pemulihan memerlukan PPDB_KEY asli yang disimpan terpisah.'
      : 'Untuk membuka hasil pemulihan, salin demo.key asli secara terpisah ke direktori yang dipulihkan.')
  } catch (error) {
    console.error('Operasi cadangan gagal. ' + error.message)
    process.exitCode = 1
  }
}

