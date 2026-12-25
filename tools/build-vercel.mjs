import {mkdirSync,copyFileSync,readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'

const root=fileURLToPath(new URL('../',import.meta.url))
const output=join(root,'dist')
mkdirSync(output,{recursive:true})
function copy(source,name){
  copyFileSync(join(root,source),join(output,name))
}
for(const file of ['admin.js','app.js','family.css','family.js','home.js','icons.js','icons-license.txt',
  'font-license.txt','jakarta.woff2','logo.svg','school.png','selection.js','style.css','ui.js']){
  copy('public/'+file,file)
}
copy('cloud/simulation.js','simulation.js')
copy('node_modules/pdf-lib/dist/pdf-lib.esm.min.js','pdf-lib.js')
copy('node_modules/pdf-lib/LICENSE.md','pdf-lib-license.txt')
const page=readFileSync(join(root,'public','index.html'),'utf8')
  .replace('<html lang="id">','<html lang="id" data-cloud>')
  .replace('<body>','<body>\n  <aside class="sim-note">Simulasi PPDB · Gunakan data fiktif. Data hanya tersimpan di peramban ini.</aside>')
writeFileSync(join(output,'index.html'),page)
console.log('Antarmuka simulasi PPDB siap di dist/.')
