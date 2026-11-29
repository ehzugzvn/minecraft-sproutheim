import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright-core';
const root = '/home/hatch/workspace/makefun-minecraft/build-v2/';
const server = createServer(async (req,res)=>{
  let p=decodeURIComponent(new URL(req.url,'http://x').pathname);
  if(p==='/'){res.writeHead(302,{location:'/game/index.html'});res.end();return;}
  try{const f=normalize(join(root,p));const d=await readFile(f);res.writeHead(200,{'content-type':{'.html':'text/html','.js':'text/javascript'}[extname(f)]||'application/octet-stream'});res.end(d);}catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(8125,r));
const b=await chromium.launch({executablePath:process.env.HOME+'/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
const page=await b.newPage({viewport:{width:1280,height:720}});
const errs=[]; page.on('pageerror',e=>errs.push(e.message)); page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('favicon'))errs.push(m.text())});
await page.goto('http://127.0.0.1:8125/');
await page.waitForFunction(()=>window.__sproutReady===true);
await page.click('#start');
await page.waitForTimeout(600);
await page.mouse.move(640,360); await page.keyboard.down('KeyW'); await page.waitForTimeout(800); await page.keyboard.up('KeyW');
await page.mouse.click(640,360);
await page.waitForTimeout(400);
console.log('locked', await page.evaluate(()=>!!document.pointerLockElement));
console.log('state', await page.evaluate(()=>({playing:window.__sprout.state.playing, fruit:window.__sprout.state.fruit, plants:window.__sprout.plants.length, blocks:window.__sprout.blocks.size, vig:Math.round(window.__sprout.state.vigor)})));
await page.screenshot({path:'/tmp/play.jpg',type:'jpeg',quality:85});
console.log('hud', await page.evaluate(()=>({cls:document.getElementById('hud').className, op:getComputedStyle(document.getElementById('hud')).opacity, title:document.getElementById('title').className})));
console.log('errors', errs);
await b.close(); server.close();
