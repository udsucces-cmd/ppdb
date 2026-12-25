import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import ppdb from '../api/ppdb.js'

function browser(){
  let cookie,snapshot
  async function post(action,data={},status=200,origin='https://ppdb.example'){
    const req={method:'POST',headers:{'content-type':'application/json',cookie,origin,host:'ppdb.example'},body:{action,...data,snapshot}}
    let packet
    const res={
      setHeader(k,v){
        if(k==='Set-Cookie'){
          assert.match(v,/HttpOnly.*SameSite=Strict.*Secure/)
          cookie=v.split(';')[0]
        }
      },
      end(data){packet=JSON.parse(data)}
    }
    await ppdb(req,res)
    assert.equal(res.statusCode,status,action+' '+(packet.error||''))
    if(packet.snapshot)snapshot=packet.snapshot
    return packet.result
  }
  async function login(contact,staff=false){
    const {challenge,demoCode}=await post('otp',{contact,staff,password:staff?'Simulasi-PPDB':''})
    return post('verify',{challenge,code:demoCode})
  }
  return {post,login,state:()=>snapshot}
}

test('Vercel · Profil dengan email simulasi yang sama tetap terpisah dan pergantian peran mempertahankan draf',async()=>{
  const one=browser(),two=browser()
  const contact='wali@uji.example'
  for(const client of [one,two]){
    assert.equal((await client.post('context')).demo,true)
    await client.login(contact)
  }
  const {app}=await one.post('consent',{requestId:randomUUID(),privacyVersion:1,consent:true})
  await one.post('save',{id:app.id,version:app.version,fields:{name:'Murid Simulasi'}})
  assert.equal((await two.post('family')).apps.length,0)
  await one.post('logout')
  await one.post('family',{},401)
  await one.login('verifikator@sekolah.example',true)
  assert.equal((await one.post('queue')).apps.length,0)
  await one.post('logout')
  await one.login(contact)
  assert.equal((await one.post('family')).apps[0].name,'Murid Simulasi')
})
test('Vercel · Tanpa cookie profil asal dan dari situs lain, permintaan ditolak',async()=>{
  const one=browser()
  await one.post('context')
  const res={setHeader(){},end(){}}
  await ppdb({method:'POST',headers:{host:'ppdb.example',origin:'https://ppdb.example','content-type':'application/json'},
    body:{action:'context',snapshot:one.state()}},res)
  assert.equal(res.statusCode,409)
  await one.post('context',{},403,'https://contoh-lain.example')
})
