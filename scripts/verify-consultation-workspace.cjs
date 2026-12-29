const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { chromium } = require('playwright');
const { expect } = require('@playwright/test');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const pool = require('../Backend/config/testDb');
const fixtures = require('../Backend/tests/helpers/fixtures');
const worker = require('../Backend/scripts/report-worker');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function main() {
  const users = [], hashes = [], measurements = [], contrast = [];
  let browser, frontend, server, doctorPage, patientPage;
  const manual = process.argv.includes('--manual');
  const dir = manual ? '.test-artifacts/ux-consultation-manual-browser' : '.test-artifacts/ux-consultation-browser';
  await fs.mkdir(dir, { recursive: true });
  try {
    const refs = await fixtures.referenceIds();
    const label = `ux04-${randomBytes(3).toString('hex')}`;
    const doctor = await fixtures.createDoctor(label, users, refs);
    const patient = await fixtures.createPatient(label, users);
    const staff = await fixtures.createStaff(label, users, refs);
    const [docSession, patSession, staffSession] = await Promise.all([doctor, patient, staff].map(u => fixtures.mintSession(u.id, hashes)));
    const now = new Date();
    const { rows: [appt] } = await pool.query(`INSERT INTO appointments (patient_user_id,doctor_user_id,specialty_id,clinic_location_id,consultation_type,status,scheduled_start_at,scheduled_end_at,confirmed_at,confirmed_by_user_id,booked_by_user_id,version) VALUES ($1,$2,$3,$4,'in_person','confirmed',$5,$6,now(),$7,$7,1) RETURNING id`, [patient.id,doctor.id,refs.specialtyId,refs.locationId,now,new Date(now.getTime()+1800000),staff.id]);
    await pool.query(`INSERT INTO consultations (appointment_id,patient_user_id,doctor_user_id,status) VALUES ($1,$2,$3,'scheduled')`, [appt.id,patient.id,doctor.id]);
    const app = await fixtures.startServer(); server = app.server;
    const check = await fixtures.api(app.baseUrl, `/api/staff/appointments/${appt.id}/check-in`, { method:'POST',session:staffSession,body:{} });
    assert.equal(check.status,200, JSON.stringify(check.body));
    const port=3194, origin=`http://127.0.0.1:${port}`;
    frontend=spawn(process.execPath,[require.resolve('next/dist/bin/next'),'dev','--hostname','127.0.0.1','--port',String(port)],{windowsHide:true,env:{...process.env,NEXT_DIST_DIR:'.next-ux-consultation',BACKEND_INTERNAL_URL:app.baseUrl},stdio:'ignore'});
    for(let i=0;i<90;i++){try{if((await fetch(`${origin}/api/health`,{signal:AbortSignal.timeout(1000)})).status<500)break;}catch{} await wait(1000);}
    browser=await chromium.launch({channel:'msedge',headless:true});
    async function pageFor(session) { const c=await browser.newContext();await c.addCookies(session.cookie.split('; ').map(s=>{const [name,...v]=s.split('=');return {name,value:v.join('='),url:origin};}));const p=await c.newPage();p.setDefaultTimeout(90000);p.on('dialog',d=>d.accept());return p; }
    const page=doctorPage=await pageFor(docSession), pat=patientPage=await pageFor(patSession);
    async function measure(surface) {
      const controls = {
        recording: 'Use approved fixture', transcript: 'Use approved fictional correction',
        'manual-transcript': 'Save Version', reports: 'Review', updates: 'Review Later', review: 'Edit as new version', editor: 'Save new version',
      };
      for (const theme of ['light','dark']) {
        await page.evaluate(t=>{localStorage.setItem('medora-theme',t);document.documentElement.setAttribute('data-theme',t);},theme);
        for (const width of [1920,1440,1280,1024,768,390,360]) {
          await page.setViewportSize({width,height:900});
          await wait(250);
          const overflow=await page.evaluate(()=>Math.max(0,document.documentElement.scrollWidth-innerWidth));
          measurements.push({surface,theme,width,overflow});
          assert.equal(overflow,0,`${surface} ${theme} ${width}`);
          if (width===1440) {
            const control=page.getByRole('button',{name:controls[surface],exact:true}).first();
            const ratio=await control.evaluate(element=>{
              const parse=value=>value.match(/[\d.]+/g).map(Number);
              const luminance=rgb=>rgb.slice(0,3).map(value=>{const s=value/255;return s<=0.04045?s/12.92:((s+0.055)/1.055)**2.4;}).reduce((sum,value,index)=>sum+value*[0.2126,0.7152,0.0722][index],0);
              const foreground=parse(getComputedStyle(element).color);
              let background=[255,255,255];
              const layers=[];
              for(let node=element;node;node=node.parentElement)layers.push(parse(getComputedStyle(node).backgroundColor));
              for(const layer of layers.reverse()){const alpha=layer[3]??1;background=background.map((value,index)=>layer[index]*alpha+value*(1-alpha));}
              const a=luminance(foreground),b=luminance(background);
              return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
            });
            contrast.push({surface,theme,control:controls[surface],ratio:Number(ratio.toFixed(2))});
            assert.ok(ratio>=4.5,`${surface} ${theme} contrast ${ratio.toFixed(2)}`);
          }
          if(width===390||width===1440)await page.screenshot({path:path.join(dir,`${surface}-${theme}-${width}.png`)});
        }
      }
      await page.setViewportSize({width:1440,height:900});
    }

    const url=`${origin}/doctor/consultation/${appt.id}`;
    console.log("Opening consultation"); await page.goto(url); await page.getByRole('button',{name:'Start visit',exact:true}).click();
    await expect(page.getByText('Patient Consent',{exact:true}).first()).toBeVisible();
    if (!manual) {
      await page.getByText('I consent to audio recording of this consultation.',{exact:true}).click();
      await page.getByText('I consent to conversion of the recording to a text transcript.',{exact:true}).click();
    }
    await page.getByText(/I consent to the use of AI to generate clinical reports/).click();
    await page.getByRole('button',{name:'Record Consent',exact:true}).click();
    await expect.poll(async()=>Number((await pool.query(`SELECT count(*) FROM consultation_consents cc JOIN consultations c ON c.id=cc.consultation_id WHERE c.appointment_id=$1 AND cc.status='granted'`,[appt.id])).rows[0].count),{timeout:30000}).toBe(manual ? 1 : 3);
    await expect.poll(async()=>Number((await pool.query(`SELECT count(*) FROM consultation_consents cc JOIN consultations c ON c.id=cc.consultation_id WHERE c.appointment_id=$1`,[appt.id])).rows[0].count),{timeout:30000}).toBe(3);
    console.log("Consent recorded");
    if (manual) {
      await page.goto(`${url}?step=transcript`);
      await page.getByRole('button',{name:'Use approved fictional transcript'}).click();
      await measure('manual-transcript');
      await page.getByRole('button',{name:'Save Version'}).click();
      const recordings = await pool.query(`SELECT count(*)::int AS total FROM consultation_recordings r JOIN consultations c ON c.id=r.consultation_id WHERE c.appointment_id=$1`,[appt.id]);
      assert.equal(recordings.rows[0].total,0);
    } else {
      await page.goto(`${url}?step=recording`);
      await expect(page.getByRole('button',{name:'Use approved fixture'})).toBeVisible({timeout:45000});await measure('recording');
      await page.getByRole('button',{name:'Use approved fixture'}).click();await page.getByRole('button',{name:'Transcribe uploaded audio'}).click();
      await expect(page.getByText('Draft transcript ready',{exact:true})).toBeVisible({timeout:60000});
      await page.getByRole('button',{name:'Review transcript'}).click();await measure('transcript');
      await page.getByRole('button',{name:'Use approved fictional correction'}).click();await page.getByRole('button',{name:'Save Version'}).click();
    }
    await expect(page.getByRole('button',{name:'Approve Transcript'})).toBeEnabled({timeout:30000});
    await page.getByRole('button',{name:'Approve Transcript'}).click();
    const modal=page.getByRole('dialog');await modal.getByRole('button',{name:/approve/i}).last().click();
    console.log("Transcript approved"); await page.goto(`${url}?step=reports`);
    const {rows:[visit]}=await pool.query('SELECT id FROM consultations WHERE appointment_id=$1',[appt.id]);
    const settings=worker.config({...process.env,AGENT_API_URL:app.baseUrl+'/api/internal/agents/reports'});
    for(let i=0;i<15;i++){const row=(await pool.query("SELECT status,error_code FROM agent_executions WHERE consultation_id=$1 AND agent_code='agent_1_report_generation' ORDER BY created_at DESC LIMIT 1",[visit.id])).rows[0];if(row?.status==='succeeded')break;if(row?.status==='failed')throw Error('Live report run failed: '+row.error_code);await worker.runOnce(settings);}
    console.log("Live report worker checked"); await page.reload();await expect(page.getByText('Patient Visit Summary',{exact:true})).toBeVisible();await measure('reports');
    const report=(await pool.query("SELECT id FROM medical_reports WHERE consultation_id=$1 AND report_type='report_1_patient_summary'",[visit.id])).rows[0];assert.ok(report);
    await page.getByRole('button',{name:/^(Review|View)$/}).first().click();await expect(page.getByRole('dialog')).toBeVisible();await measure('review');
    await page.getByRole('button',{name:'Edit as new version'}).click();await measure('editor');
    const heading=page.getByLabel('Section heading',{exact:true}).first();await heading.fill((await heading.inputValue())+' (reviewed)');
    await page.getByRole('button',{name:'Save new version'}).click();await page.getByRole('button',{name:'Approve Report'}).click();
    const reportDialog=page.getByRole('dialog');
    await expect(reportDialog.getByRole('button',{name:'Publish to Patient'})).toBeVisible();
    const before=await fixtures.api(app.baseUrl,`/api/patient/reports/${report.id}`,{session:patSession});assert.equal(before.status,404);
    const {rows:[approved]}=await pool.query("SELECT id,version_number FROM report_versions WHERE report_id=$1 AND review_decision='approved' ORDER BY version_number DESC LIMIT 1",[report.id]);
    await reportDialog.getByRole('button',{name:'Edit as new version'}).click();
    const draftHeading=reportDialog.getByLabel('Section heading',{exact:true}).first();await draftHeading.fill((await draftHeading.inputValue())+' (draft refinement)');
    await reportDialog.getByRole('button',{name:'Save new version'}).click();
    await expect(reportDialog.getByRole('button',{name:'Approve Report'})).toBeVisible();
    await reportDialog.getByRole('button',{name:'Report version'}).click();
    await page.getByRole('option',{name:`v${approved.version_number} · approved`}).click();
    await reportDialog.getByRole('button',{name:'Publish to Patient'}).click();await expect(reportDialog.getByText('Published to patient',{exact:true})).toBeVisible();
    await pat.goto(`${origin}/patient/medical-records?report=${report.id}`);
    const released=await fixtures.api(app.baseUrl,`/api/patient/reports/${report.id}`,{session:patSession});assert.equal(released.status,200);assert.equal(released.body.report.publishedVersionId,approved.id);
    await expect(pat.getByRole("heading",{name:/\(reviewed\)/i})).toBeVisible({timeout:45000});
    await expect(pat.getByText(/draft refinement/i)).toHaveCount(0);
    await reportDialog.getByRole('button',{name:'Withdraw release'}).click();await page.getByLabel('Reason for withdrawing the patient release').fill('Synthetic academic verification');await page.getByRole('button',{name:'Confirm withdrawal'}).click();
    await expect.poll(async()=> (await fixtures.api(app.baseUrl,`/api/patient/reports/${report.id}`,{session:patSession})).status).toBe(404);
    await pat.reload();await expect(pat.getByText('Record unavailable',{exact:true})).toBeVisible({timeout:45000});
    await reportDialog.getByRole('button',{name:'Close',exact:true}).last().click();
    await page.getByRole('article').filter({hasText:'Structured Clinical Profile'}).getByRole('button',{name:'Review',exact:true}).click();
    await reportDialog.getByRole('button',{name:'Edit as new version'}).click();
    await expect(reportDialog.getByLabel('Treatment plan')).toBeVisible();
    const treatment=reportDialog.getByLabel('Treatment plan');await treatment.fill((await treatment.inputValue())+' Reviewed fictional plan.');
    await reportDialog.getByRole('button',{name:'Save new version'}).click();await reportDialog.getByRole('button',{name:'Approve Report'}).click();
    await expect(reportDialog.getByText(/Version .* approved/)).toBeVisible();
    await reportDialog.getByRole('button',{name:'Close',exact:true}).last().click();
    await page.getByRole('button',{name:'Record Updates',exact:true}).click();
    await expect(page.getByText('Proposed Record Updates',{exact:true})).toBeVisible();
    const plan = page.getByRole('checkbox',{name:'Select Treatment Plan'});
    await expect(plan).not.toBeChecked();
    await plan.focus(); await plan.press('Space');
    await measure('updates');
    await page.getByRole('button',{name:'Approve (1)',exact:true}).click();
    await expect(page.getByRole('button',{name:'Apply to chart (0)'})).toBeVisible();
    await page.reload();
    await expect(plan).toBeEnabled();
    await plan.focus(); await plan.press('Space');
    await page.getByRole('button',{name:'Apply to chart (1)'}).click();
    await expect(page.getByText('1 update applied to the patient record')).toBeVisible();
    const remaining = page.getByRole('checkbox',{name:/^Select /,disabled:false});
    const count = await remaining.count();
    if(count){
      for(const item of await remaining.all()){await item.focus();await item.press('Space');}
      await page.getByRole('button',{name:`Reject (${count})`}).click();
      await expect(page.getByRole('button',{name:'Continue to Follow-up'})).toBeVisible();
    }
    await page.goto(`${url}?step=completed`);await page.getByRole('button',{name:'Complete Consultation'}).click();
    await expect.poll(async()=> (await pool.query('SELECT status FROM appointments WHERE id=$1',[appt.id])).rows[0].status).toBe('completed');
    console.log('Browser workflow, exact-version release, withdrawal, Report 2 edit and completion verified');
  } catch (error) {
    if(doctorPage) await doctorPage.screenshot({path:path.join(dir,'failure-doctor.png')}).catch(()=>{});
    if(patientPage) await patientPage.screenshot({path:path.join(dir,'failure-patient.png')}).catch(()=>{});
    throw error;
  } finally {
    await fs.writeFile(path.join(dir,'measurements.json'),JSON.stringify(measurements,null,2));
    await fs.writeFile(path.join(dir,'contrast.json'),JSON.stringify(contrast,null,2));
    if(browser)await browser.close();if(frontend?.pid)spawnSync('taskkill',['/PID',String(frontend.pid),'/T','/F'],{windowsHide:true});if(server)await new Promise(resolve=>server.close(resolve));await pool.end();
  }
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
