import { randomInt } from 'node:crypto'
import { audit, check, fail, id, notify, period, track } from './core.mjs'
import { invalidateSelection } from './selection.mjs'

const DRAFT = 'Draf', SENT = 'Diajukan', FIX = 'Perlu perbaikan'
const VERIFIED = 'Terverifikasi', REJECTED = 'Tidak memenuhi syarat'
const fields = { name:150, birth:10, guardian:150, relation:80, address:500, school:150, nik:16, nisn:10, track:100 }
const allowed = ['family','consent','save','upload','submit','assist','desk','queue','review','complaint','complaints','expired','answer']

function requireRole(user, ...roles) {
  check(user?.id && user.active !== false && roles.includes(user.role), 'Akses ditolak.', 403)
}

function clean(value, max, empty = false) {
  check(typeof value === 'string' && value.trim().length <= max, 'Isian tidak valid atau terlalu panjang.')
  const text = value.trim()
  check(empty || text, 'Lengkapi isian yang diminta.')
  return text
}

function checkVersion(a, b) {
  check(b.version === a.version, 'Data telah berubah. Muat ulang untuk melihat versi terbaru.', 409)
}

function local(p) {
  check(p.mode === 'local', 'Pendaftaran menggunakan portal daerah.', 403)
}

function open(p, now) {
  local(p)
  check(now >= p.open && now < p.close, 'Pendaftaran belum dibuka atau sudah ditutup.', 409)
}

function editable(a, p, now) {
  local(p)
  if (a.status === DRAFT) return open(p, now)
  check(a.status === FIX, 'Isian sudah dikunci.', 409)
  check(now < a.correction.deadline, 'Tenggat perbaikan sudah lewat. Hubungi panitia.', 409)
}

function findApp(s, appId, owner) {
  const a = s.apps.find(x => x.id === appId && (!owner || x.owner === owner))
  if (!a) fail(404, 'Pengajuan tidak ditemukan.')
  return a
}

function details(a) {
  return Object.fromEntries(Object.keys(fields).map(k => [k, a[k] || '']))
}

function summary(a) {
  const { id, version, number, name, status, period, track, correction, reason, history, submittedAt } = a
  return { id, version, number, name, status, period, track, correction, reason, history, submittedAt,
    published:!!a.result, protectedSeat:!!a.registration, rechecking:!!a.rechecking }
}

// Daftar izin eksplisit. Riwayat versi, kode loket dan catatan calon duplikat
// tidak dikirim bersama keputusan ke keluarga lain atau petugas yang tidak berkepentingan.
export function familyView(s, a) {
  const contact = s.users.find(u => u.id === a.owner)?.contact || ''
  const { updatedAt, docs, result, registration, assist, documentsPurgedAt } = a
  const view = { ...summary(a), ...details(a), updatedAt, contact, docs, result, registration, documentsPurgedAt }
  if (assist) view.assist = { code:assist.code, until:assist.until }
  return structuredClone(view)
}

function deskView(a) {
  const { id, version, period, status, updatedAt, name, birth, guardian, relation, school, address, track } = a
  return { id, version, period, status, updatedAt, name, birth, guardian, relation, school, address, track }
}

function validField(p, key) {
  return Object.hasOwn(fields, key) && (!['nik','nisn'].includes(key) || p[key])
}

function change(c, a, status, reason = '') {
  const { s, user, now, action, b } = c
  const prev = a.status
  a.status = status
  a.version++
  a.updatedAt = now
  a.lastWrite = { actor:user?.id, action, requestId:b.requestId, version:b.version }
  // Alasan rinci tetap di pengajuan, bukan di log sistem yang lebih luas.
  audit(s, user, now, action, a.id, reason ? 'Alasan pada riwayat versi ' + a.version : '', prev, status)
}

function record(c, a, status, reason = '') {
  change(c, a, status, reason)
  a.reason = reason
  const event = { time:c.now, status, reason, version:a.version }
  if (c.action === 'review') {
    event.reviews = Object.fromEntries(Object.entries(a.docs).map(([k,d]) => [k, structuredClone(d.review)]))
  }
  a.history.push(event)
  a.versions.push({ ...event, actor:c.user?.id, action:c.action, ...details(a),
    docs:structuredClone(a.docs), correction:structuredClone(a.correction) })
}

function isRetry(c, a) {
  const { b, user, action } = c
  const previous = a.lastWrite
  if (!b.requestId || b.requestId !== previous?.requestId || previous.actor !== user.id ||
    previous.action !== action || previous.version !== b.version || a.version !== b.version + 1) return false
  if (action === 'save') {
    return b.fields && Object.entries(b.fields).every(([k,v]) => typeof v === 'string' && a[k] === v.trim())
  }
  if (action === 'upload') {
    const doc = a.docs[b.doc]
    return doc && c.file && doc.fileName === c.file.fileName && doc.size === c.file.size && doc.type === c.file.type
  }
  return action === 'submit'
}

function makeDraft(c, p) {
  const { s, user, now, b } = c
  requireRole(user, 'wali')
  open(p, now)
  check(b.consent === true && b.privacyVersion === p.version,
    'Baca dan setujui pemberitahuan privasi yang berlaku terlebih dahulu.', 403)
  check(b.requestId, 'Pengenal permintaan belum tersedia.')
  const existing = s.apps.find(a => a.owner === user.id && a.period === p.id &&
    a.consent?.requestId === b.requestId)
  if (existing) return existing
  const a = {
    id:id(), owner:user.id, period:p.id, ...details({}), status:DRAFT, version:0,
    number:'', submittedAt:null, reason:'', correction:null, duplicate:false, docs:{},
    history:[], versions:[], archivedDocs:[],
    consent:{ owner:user.id, time:now, version:p.version, text:p.privacy, requestId:b.requestId,
      retention:p.retention, docRetention:p.docRetention, backupRetention:p.backupRetention, contact:p.contact }
  }
  change(c, a, DRAFT)
  s.apps.push(a)
  return a
}

function canonicalName(value) {
  return value.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
}

// Hanya penanda untuk peninjauan manusia. Tidak menyatukan profil atau mengubah status.
function similarName(left, right) {
  const a = canonicalName(left), b = canonicalName(right)
  if (a === b) return true
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (a[i] === b[i]) i++
  return a.slice(i + Number(a.length >= b.length)) === b.slice(i + Number(a.length <= b.length))
}

function validBirthDate(value, now, zone) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const time = Date.parse(value + 'T00:00:00Z')
  const today = new Date(now).toLocaleDateString('sv-SE', {timeZone:zone})
  return Number.isFinite(time) && value <= today && new Date(time).toISOString().slice(0,10) === value
}

function archiveDoc(a, key, now) {
  a.archivedDocs.push({ key, ...a.docs[key], replacedAt:now })
  delete a.docs[key]
}

function save(c, a, p) {
  const patch = c.b.fields
  check(patch && typeof patch === 'object' && !Array.isArray(patch), 'Periksa kembali isian.')
  const next = {}
  for (const [key, value] of Object.entries(patch)) {
    check(validField(p, key), 'Isian tidak berlaku pada periode ini.')
    const text = clean(value, fields[key], true)
    if (c.user.role === 'pendamping') check(!['nik','nisn'].includes(key), 'Akses ditolak.', 403)
    if (a[key] === text) continue
    check(!a.correction || a.correction.fields.includes(key), 'Bagian ini tidak diminta untuk diperbaiki.', 403)
    if (key === 'birth' && text) check(validBirthDate(text, c.now, p.zone), 'Tanggal lahir tidak valid.')
    if (key === 'track' && text) track(p, text)
    next[key] = text
  }
  if ('track' in next) {
    const docs = next.track ? track(p, next.track).docs : []
    const old = p.tracks.find(t => t.id === a.track)?.docs || []
    for (const key of Object.keys(a.docs)) {
      // Kunci umum seperti "pendukung" dapat berarti berkas berbeda di jalur lain.
      if (!docs.some(d => d.id === key && old.some(o => o.id === key && o.name === d.name))) {
        archiveDoc(a, key, c.now)
      }
    }
  }
  Object.assign(a, next)
  change(c, a, a.status)
}

function upload(c, a, p) {
  const { file, b, now } = c
  const key = b.doc
  check(track(p, a.track).docs.some(d => d.id === key), 'Berkas tidak sesuai jalur.')
  check(!a.correction || a.correction.docs.includes(key), 'Berkas ini tidak diminta untuk diperbaiki.', 403)
  // Server memeriksa isi dan memindai berkas sebelum menyerahkan metadata ke fungsi ini.
  check(file?.id && file.fileName && ['image/png','image/jpeg','application/pdf'].includes(file.type),
    'Format tidak didukung. Gunakan JPG, PNG, atau PDF.')
  check(Number.isInteger(file.size) && file.size > 0 && file.size <= 5 * 1024 * 1024,
    'Ukuran berkas harus lebih dari nol dan tidak melebihi 5 MB.')
  if (Object.hasOwn(a.docs, key)) archiveDoc(a, key, now)
  const { id, fileName, type, size } = file
  a.docs[key] = { id, fileName, type, size, time:now, review:null }
  change(c, a, a.status)
}

// Sebelum wali mengirim ulang, petugas hanya melihat versi terakhir yang diperiksa.
function reviewed(a) {
  if (a.status === FIX || (a.status === REJECTED && a.versions?.at(-1)?.action === 'expired')) {
    return a.versions?.findLast(v => v.action === 'review') || a
  }
  return a
}

export function reviewerDocs(a) {
  return reviewed(a).docs
}

function suspected(s, a) {
  const contacts = new Map(s.users.filter(u => u.role === 'wali').map(u => [u.id, u.contact]))
  const contact = contacts.get(a.owner)
  return s.apps.filter(x => x.period === a.period && x.id !== a.id && x.number &&
      x.status !== REJECTED && (similarName(reviewed(x).name, a.name) ||
      (x.owner !== a.owner && contact && contacts.get(x.owner) &&
       similarName(contact.split('@')[0], contacts.get(x.owner).split('@')[0]))))
    .map(x => ({ name:reviewed(x).name, number:x.number }))
}

function nextNumber(s, p) {
  s.lastNumber = (s.lastNumber || 0) + 1
  return 'PPDB-' + p.year.slice(0,4) + '-' + String(s.lastNumber).padStart(5,'0')
}

function submit(c, a, p) {
  const { s, b, now } = c
  check(b.confirmed === true, 'Periksa dan konfirmasikan data sebelum mengirim.')
  check(canonicalName(a.name) && validBirthDate(a.birth, now, p.zone) && a.guardian && a.relation &&
    a.school && a.address, 'Lengkapi data calon murid dan wali.')
  if (p.nik) check(/^\d{16}$/.test(a.nik), 'NIK harus 16 digit.')
  if (p.nisn) check(/^\d{10}$/.test(a.nisn), 'NISN harus 10 digit.')
  const route = track(p, a.track)
  for (const d of route.docs) {
    check(!d.required || a.docs[d.id]?.id, 'Unggah ' + d.name + ' terlebih dahulu.')
  }
  check(!a.correction || a.correction.docs.every(key => a.docs[key]?.id && !a.docs[key].review),
    'Ganti semua berkas yang perlu diperbaiki.')
  if (a.correction) {
    const previous = a.versions.findLast(v => v.action === 'submit')
    check(a.correction.fields.every(key => a[key] !== previous?.[key]),
      'Perbarui semua isian yang ditandai untuk diperbaiki.')
  }
  const sameId = s.apps.some(x => {
    if (x.id === a.id || x.period !== p.id || !x.number) return false
    const submitted = x.versions?.findLast(v => v.action === 'submit') || x
    return (p.nik && submitted.nik === a.nik) || (p.nisn && submitted.nisn === a.nisn)
  })
  check(!sameId, 'Identitas sudah terdaftar. Hubungi layanan pemulihan akses.', 409)
  // Daftar sementara tidak boleh menutup hak mengirim sebelum jam tutup.
  const lock = s.selections.find(list => list.period === p.id && list.track === a.track)
  if (lock) {
    invalidateSelection(s, p.id, a.track)
    audit(s, null, now, 'Batalkan daftar seleksi', lock.id, 'Pengajuan baru masuk.', lock.stage, '')
  }
  if (!a.number) {
    a.number = nextNumber(s, p)
    a.submittedAt = now
  }
  a.duplicate = suspected(s, a).length > 0
  a.lastSubmission = { time:now, version:a.version }
  a.correction = null
  delete a.assist
  record(c, a, SENT)
}

function correctionDeadline(deadline, now) {
  check(Number.isSafeInteger(deadline) && deadline > now && deadline <= 8640000000000000,
    'Pilih tenggat perbaikan yang akan datang.')
}

function review(c, a, p) {
  const { s, now, b } = c
  check(a.status === SENT, 'Pengajuan tidak lagi menunggu pemeriksaan.', 409)
  const status = b.status
  check([VERIFIED,FIX,REJECTED].includes(status), 'Keputusan tidak valid.')
  check(!a.registration || status !== REJECTED, 'Hak atau riwayat kursi tidak dapat dibatalkan melalui pemeriksaan berkas.',409)
  const reason = clean(b.reason ?? '', 2000, status === VERIFIED)
  if (a.duplicate && status === VERIFIED) {
    check(b.resolveDuplicate === true, 'Tinjau kemungkinan pengajuan ganda sebelum memverifikasi.')
  }
  const reviews = {}, docs = []
  for (const key of Object.keys(a.docs)) {
    const rv = b.reviews?.[key]
    check(rv && (rv.status === 'Lengkap' || (status === FIX && rv.status === 'Perbaiki') ||
      (status === REJECTED && rv.status === 'Ditolak')), 'Periksa keputusan untuk setiap berkas.')
    const note = clean(rv.reason ?? '', 1000, rv.status === 'Lengkap')
    if (rv.status === 'Perbaiki') docs.push(key)
    reviews[key] = { status:rv.status, reason:note }
  }
  let correction = null
  if (status === FIX) {
    correctionDeadline(b.deadline, now)
    const targets = b.fields ?? []
    check(Array.isArray(targets) && targets.every(k => typeof k === 'string' && k !== 'track' && validField(p, k)) &&
      (docs.length || targets.length), 'Tandai bagian atau berkas yang harus diperbaiki.')
    correction = { fields:[...new Set(targets)], docs, deadline:b.deadline, reason }
  }
  if (status === VERIFIED) {
    check(track(p, a.track).docs.every(d => !d.required || reviews[d.id]?.status === 'Lengkap'),
      'Semua berkas wajib harus diperiksa.')
  }
  for (const [key, review] of Object.entries(reviews)) a.docs[key].review = review
  a.correction = correction
  if (a.duplicate && status !== FIX) {
    audit(s, c.user, now, 'tinjau-ganda', a.id, status)
    a.duplicate = false
  }
  record(c, a, status, reason)
  if (correction) notify(s, a, now, 'Perlu perbaikan. ' + reason, correction.deadline)
  else if (status === REJECTED) notify(s, a, now, 'Tidak memenuhi syarat. ' + reason, p.appealClose)
  else if (a.rechecking) notify(s, a, now, 'Berkas sudah diperiksa kembali. Penetapan ulang menunggu keputusan resmi.')
  else notify(s, a, now, 'Berkas terverifikasi. Tunggu pengumuman hasil seleksi.', p.announce)
}

export function tickApplications(s, now) {
  for (const a of s.apps) {
    if (a.assist && now >= a.assist.until) delete a.assist
    const fix = a.correction
    if (a.status !== FIX || !fix || now < fix.deadline || fix.expired) continue
    fix.expired = true
    audit(s, null, now, 'eskalasi-perbaikan', a.id, 'Tenggat lewat. Menunggu keputusan ketua.')
    notify(s, a, now, 'Tenggat perbaikan lewat. Pengajuan diteruskan ke ketua panitia.')
  }
}

function resolveExpired(c, a, p) {
  const { b, now, s } = c
  check(a.status === FIX && now >= a.correction.deadline, 'Pengajuan tidak dalam antrean kedaluwarsa.', 409)
  const reason = clean(b.reason, 2000)
  if (b.deadline != null) {
    correctionDeadline(b.deadline, now)
    a.correction = { ...a.correction, deadline:b.deadline, expired:false }
    record(c, a, FIX, reason)
    notify(s, a, now, 'Tenggat perbaikan diperpanjang. ' + reason, b.deadline)
  } else {
    check(!a.registration, 'Perpanjang tenggat untuk peserta yang sudah mendapat kursi.',409)
    a.correction = null
    a.duplicate = false
    record(c, a, REJECTED, reason)
    notify(s, a, now, 'Tidak memenuhi syarat. ' + reason, p.appealClose)
  }
}

function fileComplaint(c, a) {
  const { s, user, b, now } = c
  check(a.number, 'Pengajuan belum dikirim.')
  const message = clean(b.message, 2000)
  s.lastComplaint = (s.lastComplaint || 0) + 1
  const row = {
    id:id(), number:'ADU-' + String(s.lastComplaint).padStart(5,'0'),
    period:a.period, appId:a.id, time:now, status:'Terbuka', message,
    answer:'', officer:'', answeredAt:null
  }
  s.complaints.push(row)
  audit(s, user, now, 'complaint', row.id)
  return row
}

function answer(c) {
  const { s, b, user, now } = c
  requireRole(user, 'ketua')
  const row = s.complaints.find(x => x.id === b.id)
  check(row, 'Aduan tidak ditemukan.', 404)
  check(row.status === 'Terbuka', 'Aduan sudah dijawab. Muat ulang.', 409)
  const a = findApp(s, row.appId)
  const p = period(s, a.period)
  local(p)
  const response = clean(b.answer, 2000)
  const accepted = b.accept === true
  if (accepted) {
    check(row.time < p.appealClose, 'Aduan diajukan setelah tenggat keberatan.')
    check([VERIFIED, REJECTED].includes(a.status) && !a.documentsPurgedAt,
      'Keputusan ini tidak bisa dibuka ulang.', 409)
    const published = !!a.result || [...s.selections,...(s.selectionHistory ?? [])]
      .some(l => l.period === p.id && l.track === a.track && l.stage === 'published')
    invalidateSelection(s, p.id, a.track, true)
    if (published) {
      a.rechecking = row.id
      audit(s,user,now,'Buka pemeriksaan ulang pascapublikasi',a.id,row.number)
    }
    const visible = reviewed(a)
    if (visible !== a) {
      // Penolakan karena tenggat bisa menyisakan koreksi yang belum dikirim.
      // Riwayat versi menyimpannya, tetapi pemeriksaan kembali memakai versi sah.
      Object.assign(a, details(visible), {docs:structuredClone(visible.docs)})
    }
    a.duplicate = suspected(s, a).length > 0
    record(c, a, SENT, 'Keberatan diterima. ' + response)
  }
  row.answer = response
  row.status = accepted ? 'Diterima' : 'Dijawab'
  row.officer = user.name
  row.answeredAt = now
  audit(s, user, now, 'jawab-aduan', row.id, '', 'Terbuka', row.status)
  notify(s, a, now, 'Aduan ' + row.number + (accepted ? ' diterima. Berkas diperiksa kembali.' : ' telah dijawab.'))
  return { complaint:row }
}

function assist(c, a) {
  check(a.status === DRAFT, 'Pendampingan hanya tersedia untuk draf.', 409)
  if (c.b.enable === true) {
    let code
    do {
      code = String(randomInt(1000000000, 10000000000))
    } while (c.s.apps.some(x => x.assist?.code === code))
    a.assist = { code, until:c.now + 15 * 60000 }
  } else delete a.assist
  change(c, a, DRAFT)
}

function desk(c) {
  const { user, action, b, s, now } = c
  requireRole(user, 'pendamping')
  const a = s.apps.find(x => x.assist && x.assist.code === b.code)
  check(a && now < a.assist.until && a.status === DRAFT && (!a.assist.actor || a.assist.actor === user.id),
    'Kode loket tidak berlaku.', 403)
  const p = period(s, a.period)
  open(p, now)
  if (action === 'desk') {
    a.assist.actor = user.id
    audit(s, user, now, 'akses-loket', a.id)
  } else {
    check(a.id === b.id && a.assist.actor === user.id, 'Akses loket tidak berlaku.', 403)
    if (!isRetry(c, a)) {
      checkVersion(a, b)
      save(c, a, p)
    }
  }
  return { app:deskView(a) }
}

function queue(s) {
  return s.apps.filter(a => a.number)
    .sort((x,y) => (x.lastSubmission?.time ?? x.submittedAt) - (y.lastSubmission?.time ?? y.submittedAt))
    .map(a => {
      const view = familyView(s, a)
      const visible = reviewed(a)
      if (visible !== a) Object.assign(view, details(visible), {docs:structuredClone(visible.docs)})
      delete view.assist
      view.duplicate = a.duplicate
      view.matches = a.duplicate ? suspected(s, a) : []
      return view
    })
}

export function applications(c) {
  const { s, user, action, b, now } = c
  if (!allowed.includes(action)) return
  if (b.requestId != null) {
    check(typeof b.requestId === 'string' && /^[\w-]{8,100}$/.test(b.requestId), 'Pengenal permintaan tidak valid.')
  }
  if (action === 'queue') {
    requireRole(user, 'verifikator')
    return { apps:queue(s) }
  }
  if (action === 'complaints') {
    requireRole(user, 'ketua')
    const apps = s.apps.filter(a => a.number).map(a => {
      const view = summary(a)
      view.name = reviewed(a).name
      view.documentsPurgedAt = a.documentsPurgedAt
      if (s.selections.some(l => l.period === a.period && l.track === a.track && l.stage === 'published')) {
        view.published = true
      }
      return view
    })
    return { apps, complaints:s.complaints }
  }
  if (action === 'answer') return answer(c)
  if (action === 'desk' || (action === 'save' && user?.role === 'pendamping')) return desk(c)
  if (action === 'review' || action === 'expired') {
    requireRole(user, action === 'review' ? 'verifikator' : 'ketua')
    const a = findApp(s, b.id)
    check(a.number, 'Pengajuan tidak ditemukan.', 404)
    const p = period(s, a.period)
    local(p)
    checkVersion(a, b)
    if (action === 'review') {
      review(c, a, p)
      return { app:familyView(s, a) }
    }
    resolveExpired(c, a, p)
    return { app:summary(a) }
  }
  requireRole(user, 'wali')
  if (action === 'family') {
    const mine = s.apps.filter(a => a.owner === user.id)
    const ids = new Set(mine.map(a => a.id))
    return { apps:mine.map(a => familyView(s, a)), complaints:s.complaints.filter(row => ids.has(row.appId)) }
  }
  if (action === 'consent') return { app:familyView(s, makeDraft(c, period(s))) }

  const a = findApp(s, b.id, user.id)
  const p = period(s, a.period)
  local(p)
  if (action === 'complaint') return { complaint:fileComplaint(c, a) }
  if (isRetry(c, a) || (action === 'submit' && a.number && a.lastSubmission?.version === b.version)) {
    return { app:familyView(s, a) }
  }
  checkVersion(a, b)
  editable(a, p, now)
  if (action === 'save') save(c, a, p)
  if (action === 'upload') upload(c, a, p)
  if (action === 'submit') submit(c, a, p)
  if (action === 'assist') assist(c, a)
  return { app:familyView(s, a) }
}

