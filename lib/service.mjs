import {period,track,check,id} from './core.mjs'
import {safeUser} from './auth.mjs'
import {configuration,advance} from './config.mjs'
import {authorize} from './files.mjs'
import {applications,tickApplications} from './applications.mjs'
import {selection,tick} from './selection.mjs'
import {retain} from './retention.mjs'

export function service({auth,links,demo}){
  function update(s,db,now){
    advance(s,now)
    tickApplications(s,now)
    tick(s,now)
    if(!s.lastRetention||now-s.lastRetention>=86400000){
      retain(s,now,db.remove)
      s.lastRetention=now
    }
    for(const [k,l] of links)if(l.until<=now)links.delete(k)
  }
  function dispatch(c,db){
    const {s,user,now,action,b,key}=c
    const p=period(s)
    if(action==='context'){
      if(p.setup&&user?.role!=='admin')return {demo,now,user:safeUser(user),setup:true}
      return {demo,now,p,periods:user?s.periods:[p],user:safeUser(user),inbox:user?.role==='wali'?s.inbox.filter(i=>i.owner===user.id).reverse():[]}
    }
    const sign=auth.run(c)
    if(sign)return sign
    check(user,'Masuk kembali untuk melanjutkan.',401)
    const config=configuration(c)
    if(config)return config
    if(action==='link'){
      const target=authorize(s,user,b)
      const code=id()
      links.set(code,{target,kind:b.kind,id:b.id,doc:b.doc,key,until:now+60000})
      return {url:'/unduh/'+code}
    }
    check(!p.setup,'Konfigurasi sekolah belum disahkan.',403)
    if(['consent','upload','save','submit','assist'].includes(action))check(p.mode==='local','Gunakan portal daerah.',403)
    const result=applications(c)??selection(c)
    check(result!==undefined,'Layanan tidak ditemukan.',404)
    if(c.file&&result.app?.docs?.[b.doc]?.id===c.file.id)db.put(c.file.id,c.bytes)
    if(action==='submit'||action==='inspectOriginals'){
      const a=s.apps.find(item=>item.id===b.id)
      const cfg=period(s,a.period)
      const k=action==='submit'?'proofInfo':'registrationInfo'
      a[k]??={school:cfg.school,zone:cfg.zone,year:cfg.year,track:track(cfg,a.track).name,name:a.name}
    }
    return result
  }
  return {update,dispatch}
}
