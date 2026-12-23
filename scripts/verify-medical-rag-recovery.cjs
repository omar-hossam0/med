const assert=require('node:assert/strict');
const {spawn,spawnSync}=require('node:child_process');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs/promises');
const path=require('node:path');
const net=require('node:net');
const {chromium}=require('playwright');
const {expect}=require('@playwright/test');
const pool=require('../Backend/config/testDb');
const fixtures=require('../Backend/tests/helpers/fixtures');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function freePort(){const server=net.createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const port=server.address().port;await new Promise(resolve=>server.close(resolve));return port;}
async function main(){
 const root=path.resolve('.test-artifacts/ux-rag-recovery',randomUUID());await fs.mkdir(root,{recursive:true});
 let browser,front,server;const users=[],hashes=[];
 try{
  process.env.DISABLE_DOCUMENT_JOB_RUNNER='1';process.env.STORAGE_LOCAL_ROOT=path.join(root,'storage');process.env.STORAGE_PROVIDER='local';
  const refs=await fixtures.referenceIds();const doctor=await fixtures.createDoctor('ux06.browser',users,refs);const patient=await fixtures.createPatient('ux06.browser',users);
  await pool.query(`INSERT INTO care_relationships(patient_user_id,doctor_user_id,source,granted_by_user_id,status) VALUES($1,$2,'admin_assignment',$2,'active')`,[patient.id,doctor.id]);
  const staff=await fixtures.createStaff('ux06.browser',users,refs);const date=new Date();
  await pool.query(`INSERT INTO appointments(patient_user_id,doctor_user_id,specialty_id,clinic_location_id,consultation_type,status,scheduled_start_at,scheduled_end_at,confirmed_at,confirmed_by_user_id,booked_by_user_id,version) VALUES($1,$2,$3,$4,'in_person','confirmed',$5,$6,now(),$7,$7,1)`,[patient.id,doctor.id,refs.specialtyId,refs.locationId,date,new Date(date.getTime()+1800000),staff.id]);
  const {rows:[doc]}=await pool.query(`INSERT INTO patient_documents(patient_user_id,uploaded_by_user_id,user_selected_type,user_selected_date,title,status) VALUES($1,$1,'medical_report','2026-10-15','Fictional exact source','rag_indexed') RETURNING id`,[patient.id]);
  const buffer=require('../Backend/tests/helpers/pdf').makePdf([['Fictional pressure 120/80']]);
  const stored=await require('../Backend/services/storageService').put({buffer,mimeType:'application/pdf',patientId:patient.id,documentId:doc.id,versionNumber:1});
  const {rows:[version]}=await pool.query(`INSERT INTO patient_document_versions(document_id,version_number,file_storage_provider,file_key,file_checksum_sha256,mime_type,file_size_bytes,ocr_raw_text,ocr_lines) VALUES($1,1,$2,$3,$4,'application/pdf',$5,'Fictional pressure 120/80','["Fictional pressure 120/80"]') RETURNING id`,[doc.id,stored.provider,stored.key,stored.checksumSha256,stored.sizeBytes]);
  await pool.query('UPDATE patient_documents SET current_version_id=$2 WHERE id=$1',[doc.id,version.id]);
  const rag=require('../Backend/integrations/ragClient');let calls=0;
  rag.askQuestion=async payload=>{calls++;assert.equal(payload.patient_id,patient.id);assert.equal(payload.optional_filters.document_id,`doc:${doc.id}`);return {answer:'Fictional pressure 120/80 [1].',sources:[{documentId:`doc:${doc.id}`,docType:'medical_report',docDate:'2026-10-15',referenceSnippet:'Fictional pressure 120/80'}],durationMs:10};};
  const session=await fixtures.mintSession(doctor.id,hashes);const api=await fixtures.startServer();server=api.server;
  const port=await freePort(),origin=`http://127.0.0.1:${port}`;
  front=spawn(process.execPath,[require.resolve('next/dist/bin/next'),'dev','--hostname','127.0.0.1','--port',String(port)],{windowsHide:true,env:{...process.env,NEXT_DIST_DIR:'.next-ux-rag-recovery',BACKEND_INTERNAL_URL:api.baseUrl},stdio:'ignore'});
  for(let i=0;i<90;i++){try{if((await fetch(`${origin}/api/health`,{signal:AbortSignal.timeout(1000)})).status<500)break;}catch{} await wait(1000);}
  browser=await chromium.launch({channel:'msedge',headless:true});const ctx=await browser.newContext();await ctx.addCookies(session.cookie.split('; ').map(raw=>{const [name,...value]=raw.split('=');return {name,value:value.join('='),url:origin}}));const page=await ctx.newPage();page.setDefaultTimeout(45000);
  await page.goto(`${origin}/doctor/medical-ai?patient=${patient.id}`);
  await page.locator("#rag-source").click();await page.getByRole('option',{name:'Fictional exact source'}).click();
  let lost=false;await page.route('**/rag/ask',async route=>{if(lost){await route.continue();return;}const response=await route.fetch();assert.equal(response.status(),200);lost=true;await route.abort();});
  const question='What fictional pressure appears in the selected report?';await page.getByPlaceholder(/Ask a question about this patient/).fill(question);await page.getByRole('button',{name:'Send question'}).click();
  await page.getByRole('button',{name:'Retry',exact:true}).click();await expect(page.getByText('Fictional pressure 120/80', {exact:false}).first()).toBeVisible();assert.equal(calls,1);assert.equal(await page.locator('[data-message-role="user"]').getByText(question,{exact:true}).count(),1);
  await page.getByRole('button',{name:'Show source 1'}).click();await expect(page.getByText('Evidence & Sources',{exact:false}).first()).toBeVisible();
  const original=await page.getByRole('link',{name:'Open the uploaded document'}).getAttribute('href');const originalResponse=await ctx.request.get(new URL(original,origin).href);assert.equal(originalResponse.status(),200);assert.deepEqual(await originalResponse.body(),buffer);
  await page.reload();await page.getByText(question,{exact:true}).first().click();await expect(page.getByRole('button',{name:'Show source 1'})).toBeVisible();assert.equal(await page.locator('[data-message-role="user"]').getByText(question,{exact:true}).count(),1);
  const {rows:[count]}=await pool.query('SELECT count(*)::int AS count FROM rag_queries WHERE asked_by_user_id=$1 AND patient_user_id=$2',[doctor.id,patient.id]);assert.equal(count.count,1);
  const measurements=[];for(const theme of ['light','dark']){await page.evaluate(theme=>document.documentElement.setAttribute('data-theme',theme),theme);for(const width of [1920,1440,1280,1024,768,390,360]){await page.setViewportSize({width,height:900});await wait(100);const overflow=await page.evaluate(()=>Math.max(0,document.documentElement.scrollWidth-innerWidth));measurements.push({theme,width,overflow});assert.equal(overflow,0);if(width===390||width===1440)await page.screenshot({path:path.join(root,`${theme}-${width}.png`)});}}
  await fs.writeFile(path.join(root,'measurements.json'),JSON.stringify(measurements,null,2));console.log('Verified lost response recovery, one query, exact document filter, citation button and',measurements.length,'viewport/theme measurements.');
 }finally{if(browser)await browser.close();if(front?.pid)spawnSync("taskkill",["/PID",String(front.pid),"/T","/F"],{windowsHide:true,stdio:"ignore"});if(server)await new Promise(resolve=>server.close(resolve));await pool.end();}
}
main().catch(error=>{console.error(error.stack || error.message);process.exitCode=1;});
