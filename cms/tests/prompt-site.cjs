const {chromium}=require(process.env.HAM_PLAYWRIGHT||"playwright");
const fs=require("node:fs");
const assert=require("node:assert/strict");
const path=require("node:path");
const origin="http://ham404-site.test";
const legacy=JSON.parse(fs.readFileSync("prompts.txt","utf8").replace(/^\uFEFF/,""))[0];
const rich={id:"nai-test",category:"ARTICLE",title:"NAI fixture",description:"Fixture",prompt:"positive fixture",negativePrompt:"negative fixture",service:"nai",image:"ham.WEBP",tags:["fixture"],
 generationNotes:"Seed 42",characterPrompts:[{name:"A",prompt:"alpha"},{name:"",prompt:"beta"}],
 generationSettingsImages:[{image:"Ham_404_GUIDE01.png",caption:"<b>LoRA</b>"},{image:"Ham_404_GUIDE02.png",caption:""}]};
const pix={...rich,id:"pix-test",title:"PixAI fixture",category:"OTHER",service:"pixai",generationSettingsImages:[],generationNotes:""};
const zeta={...pix,id:"zeta-test",title:"zeta fixture",service:"zeta",negativePrompt:""};
const entries=[legacy,rich,pix,zeta];
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.HAM_CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox"]});
 try{
  const page=await browser.newPage({acceptDownloads:true});
  await page.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>{window.lastCopy=text;}}}));
  await page.route(origin+"/**",r=>{
   const u=new URL(r.request().url()),file=decodeURIComponent(u.pathname.slice(1))||"index.html";
   if(file==="prompts.txt")return r.fulfill({body:JSON.stringify(entries),contentType:"application/json"});
   const type={".html":"text/html; charset=utf-8",".txt":"text/plain; charset=utf-8",".webp":"image/webp",".png":"image/png"}[path.extname(file).toLowerCase()];
   if(!type||!fs.existsSync(file))return r.abort();
   return r.fulfill({body:fs.readFileSync(file),contentType:type});
  });
  for(const width of [390,768,1440]){
   await page.setViewportSize({width,height:900});
   await page.goto(origin+"/?w="+width+"#prompt");
   await page.getByText("NAI fixture",{exact:true}).waitFor();
   assert.equal(await page.locator("#results img").count(),4);
   assert.equal(await page.locator("#results .generation-settings").count(),0);
   await page.locator("#service-filters").getByRole("button",{name:"NAI",exact:true}).click();
   assert.equal(await page.locator("#results .entry").count(),1);
   await page.locator("#filters").getByRole("button",{name:"OTHER",exact:true}).click();
   assert.equal(await page.locator("#results .entry").count(),0);
   await page.locator("#filters").getByRole("button",{name:"ALL",exact:true}).click();
   await page.locator("#results a").click();
   const ordered=await page.locator(".detail-entry .entry-info").evaluate(node=>
    [...node.children].filter(e=>e.matches("h2,p,.sample-button,.generation-settings,.prompt-block")).map(e=>e.querySelector("h2,h3")?.textContent||e.tagName));
   assert.deepEqual(ordered,["H2","P","BUTTON","GENERATION SETTINGS","POSITIVE PROMPT","NEGATIVE PROMPT（UC）","CHARACTER PROMPT / A","CHARACTER PROMPT"]);
   assert.equal(await page.locator(".generation-settings img").count(),2);
   assert.equal(await page.locator(".generation-settings figcaption").first().textContent(),"<b>LoRA</b>");
   assert.equal(await page.locator(".generation-settings figcaption b").count(),0);
   const image=page.locator(".generation-settings img").first();
   assert(await image.evaluate(async e=>{await e.decode();const r=e.getBoundingClientRect();return Math.abs((r.width-2)*e.naturalHeight/e.naturalWidth-(r.height-2))<0.1;}));
   await image.click();
   assert.equal(await page.locator("#image-viewer").evaluate(e=>e.open),true);
   await page.locator("#image-close").click();
   const blocks=page.locator(".prompt-block");
   for(const [i,text] of ["positive fixture","negative fixture","alpha","beta"].entries()){
    await blocks.nth(i).locator("summary").click();
    assert.equal(await blocks.nth(i).locator("pre").innerText(),text);
    await blocks.nth(i).getByRole("button").click();
    assert.equal(await page.evaluate(()=>window.lastCopy),text);
   }
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await page.goto(origin+"/?legacy="+width+"#prompt/"+legacy.id);
   await page.locator(".prompt-block").waitFor();
   assert.equal(await page.locator(".prompt-block").count(),1);
   assert.equal(await page.locator(".generation-settings").count(),0);
   assert.equal(await page.locator(".sample-image").count(),1);
   assert.equal(await page.locator(".prompt-block pre").textContent(),legacy.prompt);
   for(const entry of [pix,zeta]){
    await page.goto(origin+"/?w="+width+"&case="+entry.id+"#prompt/"+entry.id);
    await page.locator(".prompt-block").first().waitFor();
    assert.equal(await page.locator(".prompt-block").count(),entry===pix?2:1);
    assert.equal(await page.locator(".generation-settings").count(),0);
   }
  }
  await page.goto(origin+"/admin.html");
  await page.locator("#load").click();
  const row=page.locator("#list article").filter({hasText:rich.title});
  await row.getByRole("button",{name:"編集"}).click();
  await page.locator("#title").fill("Title edited in legacy admin");
  await page.locator("#form button[type=submit]").click();
  const downloadPromise=page.waitForEvent("download");
  await page.locator("#export").click();
  const download=await downloadPromise;
  const changed=JSON.parse(fs.readFileSync(await download.path(),"utf8")).find(x=>x.id===rich.id);
  for(const key of ["category","service","negativePrompt","characterPrompts","generationSettingsImages","generationNotes","image"])
   assert.deepEqual(changed[key],rich[key],key);
  console.log("PASS: public filters, block order/copy, settings image ratio/zoom, legacy records and legacy editor at 390/768/1440 px.");
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
