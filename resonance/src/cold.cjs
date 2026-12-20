const {chromium}=require('playwright'),fs=require('node:fs'),{pathToFileURL}=require('node:url');
const html=fs.readFileSync('../index.html','utf8').replace(/const BUNDLED=[^\n]+?;<\/script>/,'const BUNDLED={"day":"2026-12-17","lines":{},"up":[],"yest":[],"down":[],"stamp":"15:00"};</script>');
fs.writeFileSync('cold.html',html);
(async()=>{
 const b=await chromium.launch({channel:'chrome'});
 try{
  const p=await b.newPage();const bad=[];let counts={};
  p.on('pageerror',e=>bad.push(String(e)));p.on('response',r=>{if(r.url().startsWith("https:")){let k=new URL(r.url()).hostname+' '+r.status();counts[k]=(counts[k]||0)+1}});
  await p.goto(pathToFileURL('cold.html').href);
  for(let i=0;i<22;i++){
    await p.waitForTimeout(1600);
    const states=await p.evaluate(()=>{const x=JSON.parse(localStorage.getItem('theme-radar.session.3')||'null');return x?[x.day,x.up.length,x.yest.length,x.down.length,x.prevSource,Object.values(x.lines).filter(r=>r.complete).length,document.querySelector('#warning').innerText]:[]});
    console.log(i,states);if(states[5]===111)break;
  }
  console.log(counts,bad);
  await p.locator('[data-theme="机器人"]').click();console.log(await p.locator('#cards').innerText());
  await p.screenshot({path:'cold.png'});
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
