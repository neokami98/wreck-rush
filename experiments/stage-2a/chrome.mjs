// Optional existing local Chrome and Playwright, same external setup as tests/browser.mjs.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({channel:'chrome'});
const errors=[];
try{
  const page=await browser.newPage({viewport:{width:844,height:390},deviceScaleFactor:1,hasTouch:true});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',e=>{if(e.type()==='error') errors.push(e.text())});
  page.on('requestfailed',r=>errors.push(r.failure().errorText));
  const log=(label,values)=>console.log(JSON.stringify({label,values}));
  const hud=page.locator('pre'), wait=async(pattern,timeout=8000)=>{
    await hud.filter({hasText:pattern}).waitFor({timeout});
    const text=await hud.innerText();
    assert.match(text,/refused 0/);
    return text;
  };
  const button=name=>page.getByRole('button',{name,exact:true});
  log('Chrome',browser.version());
  await page.goto('http://127.0.0.1:8876/experiments/stage-2a/');
  log('844x390',await wait(/tick 0 /));
  await page.keyboard.down('ArrowLeft');
  log('wall',await wait(/rail [1-9]/));
  await page.keyboard.up('ArrowLeft');
  await page.keyboard.press('p');
  const frozen=await wait(/PAUSED/);
  await page.setViewportSize({width:667,height:375});
  for(const b of await page.getByRole('button').all()){
    assert(await b.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&
        document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===el;
    }));
  }
  assert.equal((await hud.innerText()).match(/tick \d+/)[0],frozen.match(/tick \d+/)[0]);
  await page.keyboard.down('ArrowDown');
  log('reverse',await wait(/-\d+\.\d+ m\/s/));
  await page.keyboard.up('ArrowDown');
  await button('Restart').tap();
  log('restart',await wait(/tick 0 /));
  const pad=await button('▶').boundingBox();
  const session=await page.context().newCDPSession(page);
  await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:pad.x+5,y:pad.y+5}]});
  log('touch steer',await wait(/rail [1-9]/));
  await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await button('Auto drive').tap();
  log('upper',await wait(/crossed upper/));
  log('bank',await wait(/bank 0\.1/,15000));
  log('lower',await wait(/crossed upper \+ lower/,25000));
  log('seam',await wait(/seam 1/,25000));
  await button('Pause').click();
  log('paused',await wait(/PAUSED/));
  assert.deepEqual(errors,[]);
} finally {
  console.log(JSON.stringify({errors}));
  await browser.close();
}
