import { audit } from './core.mjs'
import { summary } from './selection.mjs'

const DAY = 86400000

function endOfService(p, apps) {
  let end = Math.max(p.regClose, p.appealClose)
  for (const a of apps) {
    end = Math.max(end, a.registration?.deadline || 0, a.correction?.deadline || 0)
    for (const v of a.versions || []) end = Math.max(end, v.correction?.deadline || 0)
  }
  return end
}

// Hapus setiap versi berkas tepat sekali, termasuk berkas yang diganti sebelum kirim.
function purgeDocuments(apps, now, removeFile) {
  const ids = new Set()
  for (const a of apps) {
    const before = ids.size
    for (const version of [a, ...(a.versions || [])]) {
      for (const doc of Object.values(version.docs || {})) if (doc.id) ids.add(doc.id)
      version.docs = {}
    }
    for (const doc of a.archivedDocs || []) if (doc.id) ids.add(doc.id)
    a.archivedDocs = []
    if (ids.size > before) a.documentsPurgedAt = now
  }
  for (const fileId of ids) removeFile(fileId)
  return ids.size
}

function archive(s, p, apps, now) {
  const ids = new Set(apps.map(a => a.id))
  const owners = new Set(apps.map(a => a.owner))
  const cases = s.complaints.filter(row => row.period === p.id)
  const aggregate = { period:p.id, time:now, ...summary(s, p), complaints:cases.length,
    open:cases.filter(row => row.status === 'Terbuka').length }
  s.archives ??= []
  s.archives.push(aggregate)
  for (const key of ['apps','selections','selectionHistory','reporting','complaints']) {
    if (s[key]) s[key] = s[key].filter(row => row.period !== p.id)
  }
  for (const key of ['inbox','seatReleases','originalChecks']) {
    if (s[key]) s[key] = s[key].filter(row => !ids.has(row.appId))
  }

  // Akun keluarga yang masih dipakai pada periode lain tetap utuh.
  for (const a of s.apps) owners.delete(a.owner)
  s.users = s.users.filter(u => u.role !== 'wali' || !owners.has(u.id))
  s.recoveries = s.recoveries.filter(r => !owners.has(r.owner))
  audit(s, null, now, 'Arsip anonim periode', p.id, apps.length + ' pengajuan dihapus. Hanya rekap disimpan.')
}

// Pemanggil menjalankan fungsi ini di transaksi yang sama dengan penghapusan blob.
export function retain(s, now, removeFile) {
  for (const p of s.periods) {
    if (p.setup || s.archives?.some(x => x.period === p.id)) continue
    const apps = s.apps.filter(a => a.period === p.id)
    const end = endOfService(p, apps)
    if (now >= end + p.docRetention * DAY) {
      const count = purgeDocuments(apps, now, removeFile)
      if (count) audit(s, null, now, 'Hapus berkas kedaluwarsa', p.id, count + ' berkas')
    }
    if (now >= end + p.retention * DAY) archive(s, p, apps, now)
  }
}

