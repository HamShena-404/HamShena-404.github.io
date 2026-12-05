import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import { createRequire } from "node:module";
import { generateKeyPairSync, sign } from "node:crypto";
const req=createRequire(process.env.HAM_TEST_MODULE);
const {Miniflare,Response:MFResponse}=req("miniflare"),{MockAgent,fetch:fixtureFetch}=createRequire(req.resolve("miniflare"))("undici");
const mock=new MockAgent();
mock.disableNetConnect();
const issuer="https://ham-test.cloudflareaccess.com", origin="https://cms.example.test";
const {privateKey,publicKey}=generateKeyPairSync("rsa",{modulusLength:2048});
const jwk={...publicKey.export({format:"jwk"}),kid:"test"};
mock.get(issuer).intercept({path:"/cdn-cgi/access/certs"}).reply(200,{keys:[jwk]}).persist();
const G=mock.get("https://api.github.com");
const main="1".repeat(40),preview="2".repeat(40), previewNext="3".repeat(40), prodNext="4".repeat(40);
let previewHead=preview,prodHead=main, commits=0, githubCalls=0,failAfterWrite=false,deny=false;
const data=new Map();
for(const [kind,count] of [["prompts",1],["characters",1],["guides",6]]){
 const file=execFileSync("git",["show","30490838266f2352e391b73523cea8deebb84183:"+kind+".txt"]);
 assert.equal(JSON.parse(file.toString().replace(/^\uFEFF/,"")).length,count);
 data.set(main+"/"+kind+".txt",file);
 data.set(preview+"/"+kind+".txt",file);
}
const log=[];
G.intercept({path:/^\/repos\/HamShena-404\/HamShena-404\.github\.io\/git\/ref\/heads\//}).reply(200,({path})=>{githubCalls++;return {object:{sha:path.endsWith("/main")?prodHead:previewHead}}}).persist();
G.intercept({path:/^\/repos\/HamShena-404\/HamShena-404\.github\.io\/contents\//}).reply(({path})=>{
 githubCalls++;
 const u=new URL(path,"https://api.github.com"),file=decodeURIComponent(u.pathname.split("/contents/")[1]);
 const bytes=data.get(u.searchParams.get("ref")+"/"+file);
 return bytes?{statusCode:200,data:{encoding:"base64",content:bytes.toString("base64")}}:{statusCode:404,data:{}};
}).persist();
G.intercept({path:/\/commits(?:\?|$)/}).reply(200,()=>log).persist();
G.intercept({path:/\/check-runs/}).reply(200,()=>({check_runs:["control","site"].map(name=>({name:"Workers Builds: ham404-preview-"+name,status:"completed",conclusion:deny?"failure":"success",app:{slug:"cloudflare-workers-and-pages"}}))})).persist();
G.intercept({path:/\/actions\/runs/}).reply(200,()=>({workflow_runs:[{name:"pages build and deployment",status:"completed",conclusion:deny?"failure":"success"}]})).persist();
G.intercept({path:"/app/installations/20/access_tokens",method:"POST"}).reply(201,{token:"fixture-token",expires_at:"2099-01-01T00:00:00Z"}).persist();
G.intercept({path:"/graphql",method:"POST"}).reply(({body})=>{
 const i=JSON.parse(typeof body==="string"?body:Buffer.from(body)).variables.input, prod=i.branch.branchName==="main";
 const previous=prod?prodHead:previewHead;
 const next=commits<2?(prod?prodNext:previewNext):(commits+16).toString(16).padStart(40,"0");
 assert.equal(i.expectedHeadOid,previous);
 assert.equal(i.branch.repositoryNameWithOwner,"HamShena-404/HamShena-404.github.io");
 assert(["main","feature/preview-environment"].includes(i.branch.branchName));
 assert(i.fileChanges.additions.every(x=>["prompts.txt","characters.txt","guides.txt"].includes(x.path)||/^cms-media\/[a-f0-9]{64}\.png$/.test(x.path)));
 for(const [k,v] of data)if(k.startsWith(previous+"/"))data.set(next+k.slice(40),v);
 for(const x of i.fileChanges.additions)data.set(next+"/"+x.path,Buffer.from(x.contents,"base64"));
 if(prod)prodHead=next;else previewHead=next;
 log.unshift({sha:next,commit:{message:i.message.headline},parents:[{sha:previous}]});
 commits++;
 return failAfterWrite?{statusCode:502,data:{}}:{statusCode:200,data:{data:{createCommitOnBranch:{commit:{oid:next}}}}};
}).persist();
mock.get("https://hamshena-404.github.io").intercept({path:/^\/(prompts|characters|guides)\.txt\?cms=/})
 .reply(200,({path})=>data.get(prodHead+path.split("?")[0])).persist();
for(const head of [main,preview])data.set(head+"/shared.png",Buffer.from("mock shared image"));
const env={CMS_ORIGIN:origin,ACCESS_ISSUER:issuer,ACCESS_AUD:"cms-aud",OWNER_EMAIL:"owner@example.test",
 CSRF_KEY:"local-only-testing-key-is-more-than-thirty-two",GITHUB_REPOSITORY:"HamShena-404/HamShena-404.github.io",PRODUCTION_BRANCH:"main",
 PREVIEW_BRANCH:"feature/preview-environment",ENABLE_PRODUCTION:"true",PRODUCTION_SITE:"https://hamshena-404.github.io/",
 GITHUB_APP_ID:"10",GITHUB_INSTALLATION_ID:"20",GITHUB_APP_PRIVATE_KEY:privateKey.export({format:"pem",type:"pkcs8"})};
const mf=new Miniflare({modules:true,scriptPath:"cms/worker.mjs",compatibilityDate:"2025-07-01",bindings:env,
 d1Databases:["DB"],r2Buckets:["MEDIA"],
 serviceBindings:{ASSETS:async request=>{
  const pathname=new URL(request.url).pathname;
  const files={"/":["index.html","text/html; charset=utf-8"],"/app.js":["app.js","text/javascript"],"/style.css":["style.css","text/css"],
   "/fonts/MakinasFlat.otf":["fonts/MakinasFlat.otf","font/otf"],"/fonts/VaporPixel.otf":["fonts/VaporPixel.otf","font/otf"]};
  const asset=files[pathname];
  return asset?new MFResponse(readFileSync("cms/public/"+asset[0]),{headers:{"Content-Type":asset[1]}}):new MFResponse(null,{status:404});
 }},
 outboundService:async request=>{
  const reply=await fixtureFetch(request.url,{dispatcher:mock,method:request.method,
   headers:Object.fromEntries(request.headers),...(request.body?{body:Buffer.from(await request.arrayBuffer())}:{})});
  return new MFResponse(await reply.arrayBuffer(),{status:reply.status,headers:reply.headers});
 },
});
const expires=Math.floor(Date.now()/1000)+3600;
const b64=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
const session=override=>{
 const text=b64({alg:"RS256",kid:"test"})+"."+b64({aud:[env.ACCESS_AUD],iss:issuer,email:env.OWNER_EMAIL,sub:"owner",exp:expires,...override});
 return text+"."+sign("sha256",Buffer.from(text),privateKey).toString("base64url");
};
const call=async(route,{token=session(),csrf,body,source=origin,mime}={})=>{
 const headers=token?{"Cf-Access-Jwt-Assertion":token}:{};
 if(body!==undefined)Object.assign(headers,{Origin:source,"X-CMS-CSRF":csrf??"", "Content-Type":mime??"application/json"});
 const response=await mf.dispatchFetch(origin+route,{method:body===undefined?"GET":"POST",headers,
  ...(body===undefined?{}:{body:mime?body:JSON.stringify(body)})});
 const json=await response.json();
 return {code:response.status,...(Array.isArray(json)?{rows:json}:json)};
};
try{
 const db=await mf.getD1Database("DB");
 for(const sql of readFileSync("cms/migrations/0001.sql","utf8").split(";").map(x=>x.trim()).filter(Boolean))await db.prepare(sql).run();
 for(const token of [null,session({email:"other@example.test"}),session({aud:["other"]}),session({exp:0}),session().replace(/.$/,"!")])assert.equal((await call("/api/session",{token})).code,403);
 const {csrf}=await call("/api/session");
 const post=(route,body,more={})=>call(route,{csrf,body,...more});
 assert.equal((await post("/api/seed/prompt",{},{source:"https://bad.test"})).code,403);
 assert.equal((await post("/api/seed/prompt",{},{csrf:"bad"})).code,403);
 for(const [kind,count] of [["prompt",1],["character",1],["guide",6]]){
  const seeded=await post("/api/seed/"+kind,{}); assert.equal(seeded.count,count,JSON.stringify(seeded));
  const {rows}=await call("/api/items/"+kind);
  const original=JSON.parse(data.get(main+"/"+{prompt:"prompts",character:"characters",guide:"guides"}[kind]+".txt").toString().replace(/^\uFEFF/,""));
  assert.deepEqual(rows.map(x=>x.payload.entry).sort((a,b)=>a.id.localeCompare(b.id)),original.sort((a,b)=>a.id.localeCompare(b.id)));
  for(const row of rows){
   const title=kind==="character"?"name":"title";
   assert.equal((await post("/api/save/"+kind+"/"+row.id,{expected:1,entry:{...row.payload.entry,[title]:"Draft test"}})).version,2);
   const restored=await post("/api/restore/"+kind+"/"+row.id,{expected:2,version:1});
   assert.deepEqual(restored.payload.entry,row.payload.entry);
  }
 }
 const existing=(await call("/api/items/prompt")).rows[0];
 const callsBefore=githubCalls;
 assert.equal((await post("/api/save/prompt/"+existing.id,{expected:1,entry:existing.payload.entry})).code,409);
 assert.equal((await post("/api/save/prompt/fake",{expected:0,entry:{title:"X",category:"X",prompt:"X",image:"javascript:alert(1)"}})).code,400);
 assert.equal((await post("/api/save/prompt/fake",{expected:0,entry:{title:"X",category:"X",prompt:"X",image:"../file.png"}})).code,400);
 assert.equal((await post("/api/upload",Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"),{mime:"image/png"})).code,415);
 const upload=await post("/api/upload",readFileSync("Ham_404_GUIDE01.png"),{mime:"image/png"});
 assert.match(upload.key,/^draft-media\/[a-f0-9]{64}\.png$/);
 const asset=await mf.dispatchFetch(origin+"/api/media/"+upload.key,{headers:{"Cf-Access-Jwt-Assertion":session()}});
 assert.equal(asset.headers.get("content-type"),"image/png");
 assert.equal((await mf.dispatchFetch(origin+"/api/media/"+upload.key)).status,403);
 assert.equal((await call("/api/media/.git%2Fconfig")).code,404);
 const settingsUpload=await post("/api/upload",readFileSync("Ham_404_GUIDE02.png"),{mime:"image/png"});
 const extra={service:"nai",negativePrompt:"Negative",generationNotes:"Seed 123",characterPrompts:[{name:"A",prompt:"A body"},{name:"",prompt:"B body"}],
  generationSettingsImages:[{image:settingsUpload.key,caption:"LoRA settings"}]};
 let draft=await post("/api/save/prompt/test-entry",{expected:0,entry:{title:"<img src=x onerror=alert(1)>",category:"TEST",prompt:"Test",image:upload.key,...extra}});
 assert.equal(draft.version,1);
 for(const key of Object.keys(extra))assert.deepEqual(draft.payload.entry[key],extra[key]);
 assert.equal((await post("/api/save/prompt/test-entry",{expected:1,entry:{...draft.payload.entry,service:"pixai"}})).version,2);
 draft=await post("/api/restore/prompt/test-entry",{expected:2,version:1});
 for(const key of Object.keys(extra))assert.deepEqual(draft.payload.entry[key],extra[key]);
 assert.equal((await post("/api/save/prompt/invalid-settings",{expected:0,entry:{title:"X",category:"TEST",prompt:"X",generationSettingsImages:[{image:"../secret",caption:"X"}]}})).code,400);
 const other=await post("/api/save/prompt/unapproved",{expected:0,entry:{title:"Secret draft",category:"TEST",prompt:"Unapproved"}});
 assert.equal(draft.version,3);assert.equal(other.version,1);
 assert.equal(githubCalls,callsBefore);assert.equal(commits,0);
 assert.equal((await post("/api/plan/prompt/test-entry",{target:"production",version:3})).code,409);
 const stale=await post("/api/plan/prompt/test-entry",{target:"preview",version:3});
 previewHead="9".repeat(40);
 assert.equal((await post("/api/commit",{plan:stale.id})).code,409);
 previewHead=preview;
 const plan=await post("/api/plan/prompt/test-entry",{target:"preview",version:3});
 assert.equal(plan.before,null);assert.equal(plan.images.length,2);
 failAfterWrite=true;
 assert.equal((await post("/api/commit",{plan:plan.id})).code,502);
 failAfterWrite=false;
 const recovered=await call("/api/operation/"+plan.id);assert.equal(recovered.commit_sha,previewNext,JSON.stringify({recovered,commits,log}));
 assert.equal(commits,1);
 deny=true;
 assert.equal((await post("/api/plan/prompt/test-entry",{target:"production",version:3})).code,409);
 deny=false;
 const publish=await post("/api/plan/prompt/test-entry",{target:"production",version:3});
 assert.equal((await post("/api/commit",{plan:publish.id})).commit_sha,prodNext);
 assert.equal((await call("/api/operation/"+publish.id)).verified,true);
 const published=JSON.parse(data.get(prodNext+"/prompts.txt"));
 assert.deepEqual(published.map(x=>x.id),[existing.id,"test-entry"]);
 assert.equal(published[1].image,upload.key.replace("draft-media/","cms-media/"));
 assert.equal(published[1].generationSettingsImages[0].image,settingsUpload.key.replace("draft-media/","cms-media/"));
 assert.equal(published[1].generationSettingsImages[0].caption,"LoRA settings");
 assert.deepEqual(published[1].characterPrompts,extra.characterPrompts);
 assert(!published.some(x=>x.id==="unapproved"));
 assert.deepEqual(JSON.parse(data.get(main+"/prompts.txt"))[0],published[0]);
 async function publishFixture(kind,id,version,updateDate=true){
  const staged=await post(`/api/plan/${kind}/${id}`,{target:"preview",version});
  assert(staged.id,JSON.stringify(staged));
  const previewCommit=await post("/api/commit",{plan:staged.id});
  assert(previewCommit.commit_sha,JSON.stringify(previewCommit));
  const publicPlan=await post(`/api/plan/${kind}/${id}`,{target:"production",version,updateDate});
  assert(publicPlan.id,JSON.stringify(publicPlan));
  const publicCommit=await post("/api/commit",{plan:publicPlan.id});
  assert(publicCommit.commit_sha,JSON.stringify(publicCommit));
  assert.equal((await call("/api/operation/"+publicPlan.id)).verified,true);
  return publicPlan;
 }
 const fresh={name:"Fixture character",image:"shared.png"};
 const companion={title:"Fixture guide",prompt:"Fixture",images:["shared.png"]};
 assert.equal((await post("/api/save/character/fixture-char",{expected:0,entry:fresh})).version,1);
 assert.equal((await post("/api/save/guide/fixture-guide",{expected:0,entry:companion})).version,1);
 const first=await publishFixture("character","fixture-char",1);
 assert.match(first.after.publishedOn,/^\d{4}-\d{2}-\d{2}$/);
 assert.equal(first.after.updatedOn,undefined);
 await publishFixture("guide","fixture-guide",1);
 assert.equal((await post("/api/save/character/fixture-char",{expected:1,entry:{...fresh,name:"Edited"}})).version,2);
 const edited=await publishFixture("character","fixture-char",2);
 assert.equal(edited.after.publishedOn,first.after.publishedOn);
 assert.equal(edited.after.updatedOn,edited.after.publishedOn);
 assert.equal((await post("/api/save/guide/fixture-guide",{expected:1,entry:{...companion,title:"Edited guide"}})).version,2);
 assert.equal((await publishFixture("guide","fixture-guide",2,false)).after.updatedOn,undefined);
 assert.equal((await post("/api/delete/character/fixture-char",{expected:2})).version,3);
 assert.equal((await publishFixture("character","fixture-char",3)).after,null);
 assert.equal(JSON.parse(data.get(prodHead+"/guides.txt")).find(x=>x.id==="fixture-guide").images[0],"shared.png");
 assert(data.has(prodHead+"/shared.png"));
 assert.equal((await post("/api/restore/character/fixture-char",{expected:3,version:2})).version,4);
 const restored=await publishFixture("character","fixture-char",4,false);
 assert.equal(restored.after.image,"shared.png");
 assert.equal(restored.after.publishedOn,edited.after.publishedOn);
 assert.equal(restored.after.updatedOn,edited.after.updatedOn);
 const {applySelection}=await import("../model.mjs");
 const untouched=[{id:"a"},{id:"b"},{id:"c"},{id:"d"}];
 assert.deepEqual(applySelection(untouched,"c",{entry:{id:"c",title:"Edited"},move:"a"}).map(x=>x.id),["a","c","b","d"]);
 assert.deepEqual(applySelection(untouched,"c",{deleted:true}).map(x=>x.id),["a","b","d"]);
 const {targetBranch}=await import("../github.mjs");
 for(const flag of [undefined,"false",true]){
  assert.throws(()=>targetBranch({...env,ENABLE_PRODUCTION:flag,ENABLE_SANDBOX:"true"},"production"),{status:403});
 }
 for(const target of ["preview","production"]){
  assert.throws(()=>targetBranch({...env,GITHUB_REPOSITORY:"HamShena-404/ham404-cms-sandbox"},target),{status:403});
 }
 assert.throws(()=>targetBranch({...env,PRODUCTION_BRANCH:"other"},"production"),{status:403});
 if(process.env.HAM_PLAYWRIGHT){
  const {chromium}=req(process.env.HAM_PLAYWRIGHT);
  const browser=await chromium.launch({executablePath:process.env.HAM_CHROMIUM||"/usr/bin/chromium",args:["--no-sandbox"]});
  try {
   for(const width of [390,768,1280]){
    const page=await browser.newPage({viewport:{width,height:850},hasTouch:width===390,isMobile:width===390});
    const auth=session();
    await page.route(origin+"/**",async route=>{
      const request=route.request();
      const response=await mf.dispatchFetch(request.url(),{method:request.method(),
       headers:{...request.headers(),"Cf-Access-Jwt-Assertion":auth},
       ...(request.postDataBuffer()?{body:request.postDataBuffer()}:{}),
      });
      await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
    });
    await page.route(url=>url.origin!==origin,route=>route.abort());
    await page.goto(origin);
    await page.getByText("一覧を読み込みました。").waitFor();
    await page.locator("#search").fill("onerror");
    const item=page.locator("#entries button");
    await item.waitFor();
    assert.match(await item.innerText(),/<img src=x onerror=alert\(1\)>/);
    assert.equal(await page.locator("#entries img").count(),0);
    await item.click();
    assert.equal(await page.locator("#field-title").inputValue(),"<img src=x onerror=alert(1)>");
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.locator("#field-service").selectOption("pixai");
    assert.equal(await page.locator("#characterPrompts").isVisible(),false);
    await page.locator("#field-service").selectOption("nai");
    assert.equal(await page.locator("#characterPrompts textarea").first().inputValue(),"A body");
    assert.equal(await page.locator("#generationSettingsImages [data-note]").first().inputValue(),"LoRA settings");
    if(width===390){
      const characters=page.locator("#characterPrompts");
      await characters.getByRole("button",{name:"↓ 下へ"}).first().click();
      assert.equal(await characters.locator("textarea").first().inputValue(),"B body");
      const settings=page.locator("#generationSettingsImages");
      await settings.getByRole("button",{name:"追加",exact:true}).click();
      let row=settings.locator(".prompt-row").last();
      await row.locator("[data-body]").fill("https://example.test/settings.png");
      await row.locator("[data-note]").fill("Settings caption");
      await row.locator('input[type="file"]').setInputFiles("Ham_404_GUIDE03.png");
      await page.getByText("画像を非公開で保存しました。",{exact:false}).waitFor();
      assert.match(await row.locator("[data-body]").inputValue(),/^draft-media\//);
      assert.equal(await row.locator("[data-note]").inputValue(),"Settings caption");
      await row.getByRole("button",{name:"↑ 上へ",exact:true}).click();
      row=settings.locator(".prompt-row").first();
      assert.equal(await row.locator("[data-note]").inputValue(),"Settings caption");
      await row.getByRole("button",{name:"削除",exact:true}).click();
      assert.equal(await settings.locator(".prompt-row").count(),1);
    }
    page.once("dialog",dialog=>dialog.accept());
    await page.locator("#back").click();
    await item.click();
    await page.locator("#history").click();
    await page.getByRole("dialog").waitFor();
    await page.locator("#close-modal").click();
    await page.locator("#back").click();
    await page.getByRole("button",{name:"GUIDE",exact:true}).click();
    await page.locator("#entries button").first().waitFor();
    await page.waitForFunction(count=>document.querySelectorAll("#entries button").length===count,width===390?7:8);
    if(width===390){
      await page.locator("#new").click();
      await page.locator("#field-title").fill("Mobile draft");
      await page.locator("#field-prompt").fill("Mobile prompt");
      await page.locator('#fields input[type="file"]').setInputFiles("Ham_404_GUIDE02.png");
      await page.getByText("画像を非公開で保存しました。",{exact:false}).waitFor();
      await page.locator('button[type="submit"]').click();
      await page.getByText("非公開の下書きに保存しました。").waitFor();
      assert.match(await page.locator("#field-images").inputValue(),/^draft-media\//);
      await page.locator("#delete").click({trial:true});
    }
    await page.close();
   }
   console.log("PASS: Chromium layout, navigation, history and literal XSS text at 390, 768 and 1280 px.");
  }finally{await browser.close();}
 }
 console.log("PASS: authenticated D1 migration and restoration of 8 records, private R2, CSRF, URL/upload validation, GitHub-free draft saves, CAS, selective publish, shared-image deletion and restoration, deployment failure and lost-response recovery (mocked external services).");
}finally{await mf.dispose();await mock.close();}
