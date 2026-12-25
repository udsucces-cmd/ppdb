import { audit, check, id, notify, period, track } from './core.mjs'

const ACCEPT = 'Diterima', RESERVE = 'Cadangan', REJECT = 'Tidak diterima'
const WAIT = 'Menunggu konfirmasi', CHECK = 'Menunggu pemeriksaan', DONE = 'Selesai'
const EXPIRED = 'Lewat tenggat', WITHDRAWN = 'Mengundurkan diri'
const conflict = 'Daftar berubah. Muat ulang sebelum melanjutkan.'
const roles = {
  selectionView: ['ketua', 'kepala'], decisionHistory: ['ketua','kepala'],
  lockSelection: ['ketua'], proposeSelection: ['ketua'], approveSelection: ['kepala'],
  registrations: ['ketua', 'verifikator'], confirmAttendance: ['wali'], withdraw: ['wali'],
  inspectOriginals: ['verifikator'], releaseSeat: ['ketua'],
  report: ['ketua', 'kepala', 'verifikator'], exportReport: ['ketua', 'kepala'],
  updateReport: ['ketua']
}

function required(value, label, limit = 500) {
  check(typeof value === 'string' && value.trim() && value.length <= limit,
    label + ' wajib diisi (maksimal ' + limit + ' karakter).')
  return value.trim()
}

const belongs = (a, p, t) => a.period === p.id && a.track === t.id
const activeSeat = a => a.result?.status === ACCEPT && a.registration && a.registration.releasedAt == null
const findList = (s, p, t) => s.selections.find(l => belongs(l, p, t))
const previousPublication = (s,p,t) => s.selectionHistory?.findLast(l => belongs(l,p,t) && l.stage==='published')
const applications = (s, p, t) => s.apps.filter(a => belongs(a, p, t) && a.status !== 'Draf')

function archive(s, list) {
  ;(s.selectionHistory ??= []).push(structuredClone(list))
}

export function invalidateSelection(s, pid, tid, acceptedAppeal = false) {
  const i = s.selections.findIndex(l => l.period === pid && l.track === tid)
  if (i === -1) return
  check(acceptedAppeal || s.selections[i].stage !== 'published', 'Hasil resmi sudah terbit untuk jalur ini.', 409)
  archive(s, s.selections[i])
  s.selections.splice(i, 1)
}

// Kemiripan nama ditinjau petugas. Pengenal yang sama selalu menahan proses.
function conflictReason(s, p, t) {
  const byIdentity = new Map()
  for (const a of s.apps) {
    if (a.period !== p.id || a.status === 'Draf') continue
    if (a.track === t.id && (a.status === 'Diajukan' || a.status === 'Perlu perbaikan'))
      return 'Selesaikan semua pemeriksaan dan perbaikan pada jalur ini.'
    if (a.duplicate) return 'Tinjau dugaan pengajuan ganda pada periode ini terlebih dahulu.'
    if (a.status !== 'Terverifikasi' && !activeSeat(a)) continue
    for (const key of ['id', 'childId', 'nik', 'nisn']) {
      if (!a[key]) continue
      const identity = key + ':' + a[key]
      const other = byIdentity.get(identity)
      if (other && (a.track === t.id || other.track === t.id))
        return 'Satu anak tidak boleh masuk dua daftar. Periksa identitas ganda.'
      byIdentity.set(identity, a)
    }
  }
  return ''
}

const candidates = (s, p, t) => applications(s, p, t).filter(a => a.status === 'Terverifikasi' || a.result)
const roster = apps => apps.map(a => ({ id: a.id, version: a.version })).sort((a,b) => a.id.localeCompare(b.id))
const identify = a => ({ id: a.id, name: a.name, number: a.number })
function stale(s, p, t, l) {
  return !p || !t || p.mode !== 'local' || p.version !== l.periodVersion ||
    conflictReason(s, p, t) || JSON.stringify(roster(candidates(s, p, t))) !== JSON.stringify(l.roster)
}

function capacity(s, p, t, entries, replacing = null) {
  const seats = s.apps.filter(a => a.period === p.id && a !== replacing && activeSeat(a))
  const selected = entries.filter(e => e.decision === ACCEPT)
  check(selected.length + seats.filter(a => a.track === t.id).length <= t.quota,
    'Jumlah diterima melampaui kuota jalur.', 409)
  check(selected.length + seats.length <= p.capacity, 'Daya tampung sekolah terlampaui.', 409)
  const ids = new Set(seats.map(a => a.id))
  for (const e of selected) {
    check(!ids.has(e.id), 'Peserta sudah mengisi kursi.', 409)
    ids.add(e.id)
  }
}

// Urutan ditetapkan panitia. Nilai hanya diperiksa untuk mendeteksi seri.
function decisions(s, p, t, l, b, now) {
  const remaining = new Set(l.roster.map(a => a.id))
  check(Array.isArray(b.entries) && b.entries.length === remaining.size && remaining.size,
    'Daftarkan setiap peserta tepat satu kali.')
  const entries = b.entries.map(row => {
    check(remaining.delete(row?.id), 'Peserta ganda atau tidak termasuk daftar yang dikunci.')
    check(Number.isSafeInteger(row.rank), 'Urutan wajib berupa bilangan bulat.')
    check([ACCEPT, RESERVE, REJECT].includes(row.decision), 'Tetapkan hasil untuk setiap peserta.')
    return {
      id: row.id, rank: row.rank, decision: row.decision,
      score: required(row.score, 'Nilai atau ukuran seleksi', 80),
      reason: row.decision === REJECT ? required(row.reason, 'Alasan dan arahan untuk wali') : ''
    }
  }).sort((a,b) => a.rank - b.rank)
  // Penetapan ulang tidak membuat alokasi baru bagi peserta yang pernah menerima kursi.
  const people = new Map(candidates(s,p,t).map(a=>[a.id,a]))
  const fresh = []
  let lastReserve = 0, pastReserves = false
  for (const row of entries) {
    const a = people.get(row.id)
    check(a,conflict,409)
    if (a.registration) {
      check(row.decision === ACCEPT,'Keputusan peserta yang sudah mendapat kursi harus dipertahankan.',409)
      row.released = a.registration.releasedAt != null
      continue
    }
    if (a.status !== 'Terverifikasi') {
      check(row.decision === REJECT,'Berkas tidak memenuhi syarat. Peserta tidak dapat menerima kursi atau menjadi cadangan.',409)
    } else if (a.result?.status === RESERVE) {
      check(row.decision !== REJECT && !pastReserves && a.result.rank > lastReserve,
        'Pertahankan prioritas dan urutan cadangan yang masih memenuhi syarat.',409)
      lastReserve = a.result.rank
    } else if (row.decision !== REJECT) pastReserves = true
    if (row.decision === ACCEPT) fresh.push(row)
  }
  capacity(s, p, t, fresh)
  if (l.replaces && b.newDeadline != null) {
    check(Number.isSafeInteger(b.newDeadline) && b.newDeadline > p.regOpen && b.newDeadline <= 8640000000000000,
      'Periksa waktu daftar ulang penerima baru.')
  }
  if (l.replaces && fresh.length) {
    const deadline = b.newDeadline ?? p.regClose
    check(Number.isSafeInteger(deadline) && deadline > Math.max(now,p.regOpen) && deadline <= 8640000000000000,
      'Tentukan tenggat daftar ulang baru yang masih berlaku untuk penerima baru.')
  }
  const groups = [ACCEPT, RESERVE, REJECT]
  const scores = new Map()
  for (const [i,e] of entries.entries()) {
    check(e.rank === i + 1, 'Urutan harus unik dan berurutan mulai angka 1.')
    check(!i || groups.indexOf(e.decision) >= groups.indexOf(entries[i-1].decision),
      'Susun urutan dari diterima, cadangan, lalu tidak diterima.')
    const raw = e.score.toLowerCase().replace(',', '.')
    const key = /^[+-]?\d+(\.\d+)?$/.test(raw) ? String(Number(raw)) : raw
    if (scores.has(key) && scores.get(key) !== e.decision) {
      check(typeof b.tieBreak === 'string' && b.tieBreak.trim(),
        'Nilai seri di batas keputusan. Catat aturan pemecah seri yang disahkan.', 409)
    }
    scores.set(key, e.decision)
  }
  return entries
}

function select(c, p, t) {
  const {s, user, now, b, action} = c
  const list = findList(s, p, t)
  if (action === 'selectionView') {
    const block = conflictReason(s,p,t)
    const previous = previousPublication(s,p,t)
    const priorRows = new Map(previous?.entries.map(row=>[row.id,row]))
    const applicants = candidates(s,p,t).map(a=>({...identify(a), ineligible:a.status==='Tidak memenuhi syarat',
      seat:a.registration?.status, released:a.registration?.releasedAt != null,
      old:a.result && {...priorRows.get(a.id),decision:a.result.status,rank:a.result.rank,reason:a.result.reason}}))
    return { list: list ?? null, applicants, block, replacing:list?.stage!=='published' && previous?.decree,
      total: summary(s, p).total }
  }
  const block = conflictReason(s,p,t)
  check(!block, block, 409)
  if (action === 'lockSelection') {
    check(!list, conflict, 409)
    const members = roster(candidates(s,p,t))
    check(members.length, 'Belum ada peserta terverifikasi.')
    const next = { id:id(), period:p.id, track:t.id, periodVersion:p.version, stage:'locked',
      version:1, lockedBy:user.id, lockedAt:now, roster:members }
    const previous = previousPublication(s,p,t)
    if (previous) next.replaces = previous.id
    s.selections.push(next)
    audit(s,user,now,'Kunci daftar seleksi',next.id,'', '', 'locked')
    return {id:next.id, version:1}
  }
  check(list && list.stage !== 'published' && list.id === b.listId &&
    list.version === b.version && !stale(s,p,t,list), conflict, 409)
  const from = list.stage
  if (action === 'proposeSelection') {
    const entries = decisions(s,p,t,list,b,now)
    const basis = required(b.basis, 'Dasar keputusan', 1500)
    const minutes = required(b.minutes, 'Berita acara rapat dewan guru', 5000)
    const tieBreak = b.tieBreak ? required(b.tieBreak, 'Dasar pemecah seri', 1000) : ''
    archive(s, list)
    Object.assign(list, { stage:'proposed', version:list.version + 1, entries, basis, minutes, tieBreak,
      proposedBy:user.id, proposedAt:now, newDeadline:list.replaces ? b.newDeadline ?? null : null })
    delete list.approvedBy
    delete list.approvedAt
    delete list.decree
    audit(s,user,now,'Ajukan daftar seleksi',list.id, 'Versi ' + list.version, from, list.stage)
  } else {
    check(list.stage === 'proposed', conflict, 409)
    check(list.proposedBy !== user.id && list.lockedBy !== user.id, 'Penyusun tidak dapat mengesahkan daftar sendiri.', 403)
    decisions(s,p,t,list,list,now)
    const decree = required(b.decree,'Nomor keputusan',120)
    check(!s.selectionHistory?.some(l=>belongs(l,p,t) && l.decree?.toLowerCase()===decree.toLowerCase() && l.stage==='published'),
      'Gunakan nomor keputusan baru untuk penetapan ulang.',409)
    archive(s,list)
    Object.assign(list, { stage:'approved', version:list.version + 1, approvedBy:user.id, approvedAt:now, decree })
    audit(s,user,now,'Sahkan daftar seleksi',list.id,'Versi ' + list.version, from, list.stage)
    tick(s,now)
  }
  return {id:list.id, version:list.version, stage:list.stage}
}

function allocate(s, a, now, deadline, user, promoted = false) {
  a.registration = { status:WAIT, deadline, allocatedAt:now }
  if (promoted) {
    Object.assign(a.result, { status:ACCEPT, promotedAt:now })
    notify(s,a,now,'Panggilan cadangan untuk ' + a.number + '. Buka daftar ulang untuk konfirmasi kehadiran.',deadline)
  }
  audit(s,user,now,promoted ? 'Alokasi kursi cadangan' : 'Alokasi kursi',a.id,'',promoted ? RESERVE : '',WAIT)
}

function publish(s, p, t, list, now) {
  const apps = new Map(candidates(s,p,t).map(a => [a.id,a]))
  for (const e of list.entries) {
    const a = apps.get(e.id)
    if (e.released) continue
    const promoted = a.result?.status === RESERVE && e.decision === ACCEPT
    a.result = { ...a.result, status:e.decision, reason:e.reason, rank:e.rank, publishedAt:now, decree:list.decree }
    if (e.decision === ACCEPT && !a.registration) allocate(s,a,now,list.newDeadline ?? p.regClose,null,promoted)
    if (promoted) continue
    notify(s,a,now,(list.replaces?'Penetapan ulang ':'Hasil resmi ') + a.number + ' telah terbit. Buka hasil seleksi untuk langkah selanjutnya.',
      a.registration?.status === WAIT ? a.registration.deadline : null)
  }
  for (const a of applications(s,p,t)) delete a.rechecking
  list.stage = 'published'
  list.publishedAt = now
  audit(s,null,now,'Terbitkan hasil seleksi',list.id,'Versi ' + list.version,'approved','published')
}

// Jalankan dalam transaksi yang sama dengan pembacaan dan perubahan.
// Arsipkan usulan dan pengesahan lama bila daftar atau aturan berubah.
export function tick(s,now) {
  for (const list of [...s.selections]) {
    if (list.stage === 'published') continue
    const p = s.periods.find(p => p.id === list.period)
    const t = p?.tracks.find(t => t.id === list.track)
    let invalid = stale(s,p,t,list)
    if (!invalid && list.stage === 'approved' && now >= p.announce && now >= p.close) {
      try {
        decisions(s,p,t,list,list,now)
      } catch (err) {
        if (!err.status) throw err
        invalid = true
      }
      if (!invalid) publish(s,p,t,list,now)
    }
    if (invalid) {
      invalidateSelection(s,list.period,list.track)
      audit(s,null,now,'Batalkan daftar seleksi',list.id,'Data peserta, aturan, atau kapasitas berubah.',list.stage,'')
    }
  }
  for (const a of s.apps) {
    const r = a.registration
    if (r?.status === WAIT && now >= r.deadline) {
      r.status = EXPIRED
      audit(s,null,now,'Tenggat daftar ulang',a.id,'',WAIT,EXPIRED)
    }
  }
}

function nextReserve(s, p, t) {
  return applications(s,p,t).filter(a => a.result?.status === RESERVE)
    .sort((a,b) => a.result.rank - b.result.rank)[0]
}

// Panitia dapat meninjau satu anak tanpa membuka log atau data keluarga lain.
function history(s, a) {
  check(a && (a.status === 'Terverifikasi' || a.result), 'Peserta tidak ditemukan.', 404)
  const actor = uid => s.users.find(u => u.id === uid)?.name ?? 'Panitia'
  const events = []
  for (const version of [...(s.selectionHistory ?? []),...s.selections]) {
    if (version.period !== a.period || version.track !== a.track) continue
    const entry = version.entries?.find(e => e.id === a.id)
    if (!entry) continue
    if (version.stage === 'proposed')
      events.push({time:version.proposedAt, title:'Usulan · ' + actor(version.proposedBy),
        note:[entry.decision, 'Urutan ' + entry.rank, version.basis, version.tieBreak, entry.reason].filter(Boolean).join(' · ')})
    if (version.approvedAt) events.push({time:version.approvedAt,
      title:'Pengesahan · ' + actor(version.approvedBy), note:'Keputusan ' + version.decree})
    if (version.publishedAt) events.push({time:version.publishedAt,title:'Hasil diterbitkan',note:entry.decision})
  }
  const r = a.registration
  if (r?.confirmedAt) events.push({time:r.confirmedAt,title:'Kehadiran dikonfirmasi wali'})
  if (r?.withdrawnAt) events.push({time:r.withdrawnAt,title:WITHDRAWN,note:r.reason})
  if (r?.status === EXPIRED) events.push({time:r.deadline,title:EXPIRED})
  for (const item of s.originalChecks ?? []) {
    if (item.appId === a.id)
      events.push({time:item.time,title:'Pemeriksaan selesai · ' + actor(item.officer),note:item.note})
  }
  for (const item of s.seatReleases ?? []) {
    if (item.appId === a.id)
      events.push({time:item.time,title:'Kursi dilepas · ' + actor(item.approvedBy),note:item.reason})
    if (item.nextId === a.id)
      events.push({time:item.time,title:'Cadangan dipanggil · ' + actor(item.approvedBy),deadline:item.deadline})
  }
  return {events:events.sort((a,b)=>a.time-b.time)}
}

function register(c, a) {
  const { s, user, now, b, action } = c
  check(a && (user.role !== 'wali' || a.owner === user.id), 'Pengajuan tidak ditemukan.', 404)
  const p = period(s,a.period)
  const t = track(p,a.track)
  check(p.mode === 'local', 'Daftar ulang dikelola melalui portal daerah.', 403)
  check(activeSeat(a), 'Kursi tidak tersedia. Muat ulang daftar.', 409)
  const r = a.registration
  const from = r.status
  if (action === 'confirmAttendance') {
    check(from === WAIT && now >= p.regOpen && now < r.deadline,
      'Konfirmasi kehadiran di luar jadwal atau telah diproses.', 409)
    r.status = CHECK
    r.confirmedAt = now
    audit(s,user,now,'Konfirmasi kehadiran',a.id,'',from,CHECK)
  } else if (action === 'withdraw') {
    check([WAIT, CHECK].includes(from), conflict, 409)
    const reason = required(b.reason, 'Alasan pengunduran diri')
    Object.assign(r, { status:WITHDRAWN, withdrawnAt:now, reason })
    audit(s,user,now,'Pengajuan pengunduran diri',a.id,'Permintaan wali tercatat',from,WITHDRAWN)
  } else if (action === 'inspectOriginals') {
    check(from === CHECK, 'Peserta belum mengonfirmasi kehadiran atau telah diperiksa.', 409)
    check(b.complete === true, 'Pastikan dokumen asli telah diperiksa dan lengkap.')
    const note = required(b.note, 'Catatan pemeriksaan')
    Object.assign(r, { status:DONE, completedAt:now })
    ;(s.originalChecks ??= []).push({ appId:a.id, officer:user.id, time:now, note })
    notify(s,a,now,'Daftar ulang ' + a.number + ' selesai. Bukti dapat diunduh di akun Anda.')
    audit(s,user,now,'Pemeriksaan dokumen asli',a.id,'Lengkap',from,DONE)
  } else {
    check([WITHDRAWN, EXPIRED].includes(from) && !r.releasedAt, conflict, 409)
    const current = findList(s,p,t)
    check(current?.stage==='published', 'Tunggu penetapan ulang sebelum melepas atau mengalihkan kursi.',409)
    check(!current.replaces || b.publication===current.id,conflict,409)
    const next = nextReserve(s,p,t)
    check(b.approved === true, 'Persetujuan pelepasan kursi diperlukan.')
    check((next?.id ?? null) === b.nextId, 'Urutan cadangan berubah. Muat ulang daftar.', 409)
    const reason = required(b.reason, 'Dasar persetujuan')
    if (next) {
      check(Number.isSafeInteger(b.deadline) && b.deadline > Math.max(now,p.regOpen) &&
        Number.isFinite(new Date(b.deadline).getTime()), 'Tentukan tenggat baru setelah waktu layanan dibuka.')
      check(!conflictReason(s,p,t) && !next.registration, 'Periksa konflik peserta sebelum alokasi kursi.', 409)
      capacity(s,p,t,[{ id:next.id, decision:ACCEPT }],a)
    }
    r.releasedAt = now
    ;(s.seatReleases ??= []).push({appId:a.id, time:now, approvedBy:user.id, reason,
      nextId:next?.id ?? null, deadline:next ? b.deadline : null})
    audit(s,user,now,'Lepas kursi',a.id,'Disetujui panitia setelah pemeriksaan',from,'Dilepas')
    notify(s,a,now,'Kursi ' + a.number + ' telah dilepas setelah pemeriksaan panitia.')
    if (next) allocate(s,next,now,b.deadline,user,true)
  }
  return { status:r.status }
}

export function summary(s, p, now) {
  const day = now == null ? null : new Intl.DateTimeFormat('id-ID',{timeZone:p.zone})
  const today = day?.format(now)
  const rows = p.tracks.map(t => {
    const apps = applications(s,p,t)
    const count = status => apps.filter(a => a.status === status).length
    const registration = status => apps.filter(a => a.registration?.status === status).length
    const occupied = apps.filter(activeSeat).length
    return {
      name:t.name, submitted:apps.length, pending:count('Diajukan'), correction:count('Perlu perbaikan'),
      ...(day ? {today:apps.filter(a => a.submittedAt && day.format(a.submittedAt) === today).length} : {}),
      verified:count('Terverifikasi'), ineligible:count('Tidak memenuhi syarat'),
      quota:t.quota, occupied, empty:t.quota - occupied,
      accepted:apps.filter(a => a.result?.status === ACCEPT).length,
      reserves:apps.filter(a => a.result?.status === RESERVE).length,
      rejected:apps.filter(a => a.result?.status === REJECT).length,
      withdrawn:registration(WITHDRAWN), expired:registration(EXPIRED),
      released:apps.filter(a => a.registration?.releasedAt != null).length, done:registration(DONE)
    }
  })
  const total = {name:'Total sekolah'}
  for (const row of rows)
    for (const key of Object.keys(row))
      if (key !== 'name') total[key] = (total[key] || 0) + row[key]
  total.quota = p.capacity
  total.empty = p.capacity - total.occupied
  return { rows, total }
}

const fields = { routing:'Penyaluran', problems:'Kendala', followup:'Tindak lanjut', updates:'Pembaruan data' }
const columns = {
  name:'Jalur', submitted:'Pengajuan', pending:'Antrean', correction:'Perbaikan', verified:'Terverifikasi',
  ineligible:'Tidak memenuhi syarat', quota:'Daya tampung', occupied:'Kursi aktif', empty:'Kursi kosong',
  accepted:'Pernah diterima', reserves:'Cadangan', rejected:'Tidak diterima', withdrawn:'Mundur',
  expired:'Lewat tenggat', released:'Dilepas', done:'Selesai'
}

function csvCell(value) {
  const raw = String(value ?? '').replace(/[\r\n\t]+/g,' ')
  return '"' + (/^\s*[=+@-]/.test(raw) ? "'" : '') + raw.replaceAll('"','""') + '"'
}

function report(c,p) {
  const {s, user, now, b, action} = c
  const archive = s.archives?.find(x => x.period === p.id)
  const notes = s.reporting?.find(r => r.period === p.id) ?? {period:p.id, version:0}
  if (action === 'updateReport') {
    check(!archive, 'Periode telah diarsipkan.', 409)
    check(b.version === notes.version, conflict, 409)
    const next = {period:p.id, version:notes.version + 1, updatedAt:now, updatedBy:user.id}
    for (const [key,title] of Object.entries(fields)) next[key] = required(b[key],title,2000)
    s.reporting = [...(s.reporting || []).filter(r => r.period !== p.id), next]
    audit(s,user,now,'Catatan laporan akhir',p.id,'Versi ' + next.version)
    return {version:next.version}
  }
  const {rows, total} = archive ?? summary(s,p,now)
  if (user.role === 'verifikator') {
    const daily = ({name,submitted,today,pending,correction,verified,ineligible}) =>
      ({name,submitted,today,pending,correction,verified,ineligible})
    return {rows:rows.map(daily), total:daily(total), time:now}
  }
  const cases = s.complaints.filter(r => r.period === p.id)
  const complaints = archive?.complaints ?? cases.length
  const open = archive?.open ?? cases.filter(r => r.status === 'Terbuka').length
  if (action === 'report') return {rows, total, notes, complaints, open, time:now, archived:!!archive}
  const format = ms => new Date(ms).toLocaleString('id-ID',{timeZone:p.zone})
  const data = [
    ['Rekap penerimaan murid',p.school,p.level,p.year], ['Waktu laporan',format(now),p.zone],
    ['Pendaftaran',format(p.open),format(p.close)], ['Pengumuman',format(p.announce)],
    ['Daftar ulang',format(p.regOpen),format(p.regClose)], ['Akhir keberatan',format(p.appealClose)],
    [], Object.values(columns),
    ...[...rows,total].map(r => Object.keys(columns).map(k => r[k])),
    [], ['Aduan',complaints], ['Aduan terbuka',open],
    ...Object.entries(fields).map(([key,title]) => [title, archive ? 'Masa simpan berakhir' : notes[key] || 'Belum dicatat'])
  ]
  const file = '\uFEFF' + data.map(line => line.map(csvCell).join(',')).join('\r\n') + '\r\n'
  audit(s,user,now,'Unduh laporan CSV',p.id)
  return { download:Buffer.from(file), type:'text/csv', name:'rekap-ppdb.csv' }
}

export function selection(c) {
  const {s, user, action, b} = c
  if (!Object.hasOwn(roles,action)) return
  check(user && user.active !== false && roles[action].includes(user.role), 'Tidak memiliki izin untuk tindakan ini.',403)
  if (['confirmAttendance','withdraw','inspectOriginals','releaseSeat'].includes(action))
    return register(c,s.apps.find(a => a.id === b.id))
  const p = period(s,b.period)
  check(p.mode === 'local', 'Layanan ini dikelola melalui portal daerah.',403)
  if (['report','updateReport','exportReport'].includes(action)) return report(c,p)
  const t = track(p,b.track)
  if (action === 'decisionHistory') return history(s, s.apps.find(a => a.id === b.id && belongs(a,p,t)))
  if (action === 'registrations') {
    const next = nextReserve(s,p,t)
    const seats = applications(s,p,t).filter(activeSeat)
      .filter(a => user.role === 'ketua' || [CHECK,DONE].includes(a.registration.status))
      .map(a => ({...identify(a), rank:a.result.rank, registration:a.registration}))
      .sort((a,b) => a.rank - b.rank)
    const list = findList(s,p,t)
    return { seats, publication:list?.stage==='published'?list.id:null,
      next:user.role === 'ketua' && next ? {...identify(next), rank:next.result.rank} : null }
  }
  return select(c,p,t)
}

