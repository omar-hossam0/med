// Targeted real-browser journey using a disposable database, real Express
// sessions and a deterministic Scheduler response. No live provider is called.
const assert = require("node:assert/strict");
const { spawn, spawnSync } = require("node:child_process");
const net = require("node:net");
const fs = require("node:fs/promises");
const path = require("node:path");
const { chromium } = require("playwright");
const { expect } = require("@playwright/test");
const { randomBytes } = require("node:crypto");
const pool = require("../Backend/config/testDb");
const fixtures = require("../Backend/tests/helpers/fixtures");
const config = require("../Backend/config/schedulerConfig");
const scheduler = require("../Backend/integrations/schedulerClient");
const { localDateIn, zonedTimeToUtc } = require("../Backend/utils/dbHelpers");

async function freePort() {
  const server = net.createServer();
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const port=server.address().port;
  await new Promise(resolve=>server.close(resolve));
  return port;
}

async function authenticated(browser, origin, session) {
  const context=await browser.newContext();
  await context.addCookies(session.cookie.split("; ").map(raw=>{
    const [name,...rest]=raw.split("=");return {name,value:rest.join("="),url:origin};
  }));
  const page=await context.newPage();
  page.setDefaultTimeout(90000);
  return {context,page};
}

async function contrastCheck(page, locator, label, results) {
  for (const theme of ["light", "dark"]) {
    await page.evaluate(theme=>document.documentElement.setAttribute("data-theme",theme),theme);
    const measure=()=>locator.evaluate(el=>{
      const parse=color=>color.match(/[\d.]+/g).map(Number);
      const lum=rgb=>rgb.slice(0,3).map(value=>{const s=value/255;return s<=0.04045?s/12.92:((s+0.055)/1.055)**2.4;}).reduce((sum,value,index)=>sum+value*[0.2126,0.7152,0.0722][index],0);
      const foreground=parse(getComputedStyle(el).color);
      let background=[255,255,255];
      const layers=[];
      for(let node=el;node;node=node.parentElement)layers.push(parse(getComputedStyle(node).backgroundColor));
      for(const layer of layers.reverse()){const alpha=layer[3]??1;background=background.map((channel,i)=>layer[i]*alpha+channel*(1-alpha));}
      const a=lum(foreground),b=lum(background);
      return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
    });
    // Theme transitions are animated. Measure the settled control colors.
    await expect.poll(measure,{message:`${label} in ${theme} should meet AA`,timeout:3000}).toBeGreaterThanOrEqual(4.5);
    const ratio=await measure();
    results.push({label,theme,ratio:Number(ratio.toFixed(2))});
  }
  await page.evaluate(()=>document.documentElement.setAttribute("data-theme","light"));
}

async function main() {
  const users=[], hashes=[];
  let server, frontend, browser;
  let output="";
  const receptionistWorkspace = process.argv.includes("--reception-workspace");
  const patientTracking = process.argv.includes("--patient-tracking");
  const evidence=path.resolve(patientTracking ? ".test-artifacts/ux-patient-tracking-browser" : receptionistWorkspace ? ".test-artifacts/ux-reception-browser" : ".test-artifacts/ux-scheduling-browser");
  const contrast=[];
  const patientMeasurements=[];
  await fs.mkdir(evidence,{recursive:true});
  const measurePatientSurface=async(page,surface)=>{
    const previous=page.viewportSize();
    for(const theme of ["light","dark"]){
      await page.evaluate(theme=>{localStorage.setItem("medora-theme",theme);document.documentElement.setAttribute("data-theme",theme);},theme);
      for(const width of [1920,1440,1280,1024,768,390,360]){
        await page.setViewportSize({width,height:900});
        const measureOverflow=()=>page.evaluate(()=>Math.max(0,document.documentElement.scrollWidth-window.innerWidth));
        try { await expect.poll(measureOverflow,{timeout:3000}).toBe(0); } catch {
          const offenders=await page.evaluate(()=>Array.from(document.querySelectorAll("body *")).filter(el=>el.getBoundingClientRect().right>innerWidth+1).slice(0,20).map(el=>({tag:el.tagName,classes:el.getAttribute("class"),right:el.getBoundingClientRect().right})));
          console.error(JSON.stringify({surface,theme,width,offenders}));
        }
        const overflow=await measureOverflow();
        patientMeasurements.push({surface,theme,width,overflow});
        assert.equal(overflow,0,`${surface} overflow ${theme} ${width}`);
        if(width===1440||width===390)await page.screenshot({path:path.join(evidence,`${surface}-${theme}-${width}.png`)});
      }
    }
    if(previous)await page.setViewportSize(previous);
  };
  try {
    const refs=await fixtures.referenceIds();
    if (receptionistWorkspace) require("../Backend/services/emailService").isMailConfigured = () => false;
    const label=`ui-scheduling-${randomBytes(3).toString("hex")}`;
    const doctorName=`Fixture ${label} Doctor`, patientName=`Fixture ${label} Patient`;
    const doctor=await fixtures.createDoctor(label,users,refs);
    const staff=await fixtures.createStaff("ui-scheduling",users,refs);
    const handover=await fixtures.createStaff("ui-scheduling-handover",users,refs);
    const patient=await fixtures.createPatient(label,users);
    const sessions=await Promise.all([doctor,staff,handover,patient].map(user=>fixtures.mintSession(user.id,hashes)));
    const date=localDateIn(refs.timezone,new Date(Date.now()+3*86400000));
    await pool.query(`INSERT INTO doctor_availability(doctor_user_id,clinic_location_id,weekday,start_time,end_time,slot_minutes,consultation_type)
      VALUES($1,$2,extract(dow FROM $3::date),'09:00','17:00',30,'both')`,[doctor.id,refs.locationId,date]);
    Object.assign(config,{enabled:true,allowRealPatients:true,baseUrl:"http://127.0.0.1:1",apiKey:"synthetic-test"});
    let calls=0;
    scheduler.generateSchedule=async payload=>{
      if(payload.patients[0]?.id==="booking") return [{level:4}];
      calls++;
      return {generatedAt:new Date(),rows:payload.patients.map((patient,index)=>({patientId:patient.id,level:4,reason:"Synthetic scheduling assessment",redFlags:[],score:1,maxSafeWaitHours:168,latestSafeSlot:null,needsHumanReview:true,appointment:new Date(payload.freedate[index]),statusCode:"proposed"}))};
    };
    const app=await fixtures.startServer();server=app.server;
    const frontendPort=await freePort(),origin=`http://127.0.0.1:${frontendPort}`;
    frontend=spawn(process.execPath,[require.resolve("next/dist/bin/next"),"dev","--hostname","127.0.0.1","--port",String(frontendPort)],{windowsHide:true,env:{...process.env,NEXT_DIST_DIR:".next-ux-scheduling",BACKEND_INTERNAL_URL:app.baseUrl},stdio:["ignore","pipe","pipe"]});
    for(const stream of [frontend.stdout,frontend.stderr])stream.on("data",data=>{output=(output+data.toString()).slice(-12000);});
    for(let i=0;i<90;i++){
      if(frontend.exitCode!==null)throw Error("Frontend process exited during startup");
      try{if((await fetch(`${origin}/api/health`,{signal:AbortSignal.timeout(1000)})).status<500)break;}catch{}
      if(i===89)throw Error("Frontend did not start");
      await new Promise(resolve=>setTimeout(resolve,1000));
    }
    browser=await chromium.launch({channel:"msedge",headless:true});
    const [doc,rec,rec2,pat]=await Promise.all(sessions.map(s=>authenticated(browser,origin,s)));
    // The request enters through the real patient endpoint, in a separate
    // patient browser session. Reception and doctor actions run through the UI.
    await pat.page.goto(`${origin}/patient/appointments`);
    let created;
    if (patientTracking) {
      await pat.page.goto(`${origin}/patient/appointments?view=book&doctor=${doctor.id}`);
      await pat.page.getByRole("checkbox",{name:/don't have a preferred time/i}).check();
      await pat.page.getByRole("button",{name:"Continue to Details"}).click();
      await pat.page.getByPlaceholder("Describe your symptoms, when they started, and how severe they are.").fill("Fictional routine follow-up demonstration, no real patient data.");
      await pat.page.getByRole("button",{name:"Continue to Review"}).click();
      await contrastCheck(pat.page,pat.page.getByRole("button",{name:"Submit Request"}),"Patient submit request",contrast);
      await measurePatientSurface(pat.page,"booking-review");
      let lost=false;
      await pat.page.route("**/api/patient/appointments",async route=>{
        if (route.request().method()!=="POST" || lost) return route.continue();
        const response=await route.fetch();assert.equal(response.status(),201);lost=true;await route.abort();
      });
      await pat.page.getByRole("button",{name:"Submit Request"}).click();
      await expect.poll(()=>lost).toBe(true);
      await pat.page.getByRole("button",{name:"Submit Request"}).click();
      await expect(pat.page.getByText("Appointment request submitted",{exact:true})).toBeVisible({timeout:120000});
      await expect(pat.page.getByRole("dialog").getByText("Time being arranged",{exact:true})).toBeVisible();
      await measurePatientSurface(pat.page,"booking-success");
      await pat.page.unroute("**/api/patient/appointments");
      const rows=(await pool.query("SELECT id FROM appointments WHERE patient_user_id=$1 AND doctor_user_id=$2",[patient.id,doctor.id])).rows;
      assert.equal(rows.length,1);
      created={status:201,body:{appointment:{id:rows[0].id}}};
      await pat.page.goto(`${origin}/patient/appointments?appointment=${rows[0].id}`);
      await expect(pat.page.getByRole("region",{name:"Scheduling progress"}).getByText("Request received",{exact:true})).toBeVisible();
      await pat.page.reload(); await expect(pat.page.getByRole("region",{name:"Scheduling progress"}).getByText("Request received",{exact:true})).toBeVisible();
      await contrastCheck(pat.page,pat.page.getByRole("region",{name:"Scheduling progress"}).getByText("Request received",{exact:true}),"Patient scheduling progress",contrast);
      await measurePatientSurface(pat.page,"pending-appointment");
      await pat.page.screenshot({path:path.join(evidence,"patient-request-received.png")});
    } else created=await pat.page.evaluate(async({doctorId,csrf})=>{
      const r=await fetch("/api/patient/appointments",{method:"POST",headers:{"Content-Type":"application/json","x-csrf-token":csrf},body:JSON.stringify({doctor_id:doctorId,consultation_type:"in_person",reason:"Fictional demonstration request",flexible:true})});return {status:r.status,body:await r.json()};
    },{doctorId:doctor.id,csrf:sessions[3].csrf});
    assert.equal(created.status,201,JSON.stringify(created.body));
    const appointmentId=created.body.appointment.id;
    const saved=`${origin}/receptionist/appointments?tab=ai-scheduling`;
    await rec.page.goto(saved);
    await expect(rec.page.getByRole("heading",{name:"AI Scheduling Requests"})).toBeVisible({timeout:120000});
    await rec.page.getByRole("button",{name:"Generate Schedule",exact:true}).click();
    const dialog=rec.page.getByRole("dialog");
    await dialog.getByRole("button",{name:"Doctor",exact:true}).click();
    await rec.page.getByRole("option",{name:new RegExp(doctorName)}).click();
    await dialog.getByLabel("From",{exact:true}).fill(date);
    await dialog.getByLabel("To",{exact:true}).fill(date);
    await expect(dialog.getByText(/1 new eligible request/)).toBeVisible();
    await contrastCheck(rec.page,dialog.getByRole("button",{name:"Generate Schedule",exact:true}),"Generate Schedule",contrast);
    await dialog.getByRole("button",{name:"Generate Schedule",exact:true}).click();
    await expect(dialog.getByText(patientName,{exact:true})).toBeVisible();
    assert.equal(calls,1);
    const {rows:[proposal]}=await pool.query("SELECT id,run_id,suggested_start_at FROM appointment_scheduling_results WHERE appointment_id=$1",[appointmentId]);
    if (patientTracking) {
      await pat.page.evaluate(()=>window.dispatchEvent(new Event("focus")));
      await expect(pat.page.getByRole("region",{name:"Scheduling progress"}).getByText("Awaiting doctor review",{exact:true})).toBeVisible({timeout:45000});
      await expect(pat.page.getByRole("region",{name:"Appointment Details"}).getByText("Time being arranged",{exact:true})).toBeVisible();
      await pat.page.screenshot({path:path.join(evidence,"patient-awaiting-review.png")});
    }
    if (receptionistWorkspace) {
      await rec2.page.goto(`${origin}/receptionist/overview`);
      await expect(rec2.page.getByRole("link",{name:/Awaiting doctor review/}).locator("span").last()).toHaveText(/^[1-9]\d*$/,{timeout:120000});
      await expect(rec2.page.getByRole("link",{name:/Flexible requests/}).locator("span").last()).toHaveText(/^[1-9]\d*$/);
    }
    await rec.context.close();
    await doc.page.goto(`${origin}/doctor/appointments`);
    await doc.page.getByRole("button",{name:/Notifications/}).click();
    await doc.page.getByText("AI scheduling review requested",{exact:true}).click();
    await expect(doc.page).toHaveURL(new RegExp(`review=${proposal.id}`));
    const doctorRow=doc.page.locator("li").filter({hasText:patientName}).filter({has:doc.page.getByRole("button",{name:"Approve",exact:true})});
    await expect(doctorRow).toBeVisible({timeout:120000});
    await contrastCheck(doc.page,doctorRow.getByRole("button",{name:"Approve",exact:true}),"Approve recommendation",contrast);
    await doc.page.screenshot({path:path.join(evidence,"doctor-pending-review.png")});
    await doctorRow.getByRole("button",{name:"Approve",exact:true}).click();
    await expect(doctorRow).toHaveCount(0);
    if (patientTracking) {
      await pat.page.evaluate(()=>window.dispatchEvent(new Event("focus")));
      await expect(pat.page.getByRole("region",{name:"Scheduling progress"}).getByText("Awaiting clinic confirmation",{exact:true})).toBeVisible({timeout:45000});
      await expect(pat.page.getByRole("button",{name:"Add to Calendar"})).toHaveCount(0);
      await pat.page.screenshot({path:path.join(evidence,"patient-awaiting-confirmation.png")});
    }
    if (receptionistWorkspace) {
      await rec2.page.getByRole("button",{name:"Refresh",exact:true}).click();
      await expect(rec2.page.getByRole("link",{name:/Ready to confirm/}).locator("span").last()).toHaveText(/^[1-9]\d*$/);
    }
    await rec2.page.goto(`${saved}&proposal=${proposal.id}`);
    const row=rec2.page.locator("li").filter({hasText:patientName});
    await expect(row).toContainText("Ready to confirm",{timeout:120000});
    await rec2.page.reload();await expect(row).toContainText("Ready to confirm");
    await contrastCheck(rec2.page,row.getByRole("button",{name:"Confirm",exact:true}),"Confirm proposal",contrast);
    await rec2.page.screenshot({path:path.join(evidence,"reception-ready-to-confirm.png")});
    await row.getByRole("button",{name:"Confirm",exact:true}).click();
    const confirm=rec2.page.getByRole("dialog",{name:"Confirm AI scheduling proposal"});
    await expect(confirm).toContainText(doctorName);
    await contrastCheck(rec2.page,confirm.getByRole("button",{name:"Confirm appointment",exact:true}),"Confirm appointment dialog",contrast);
    await confirm.getByRole("button",{name:"Confirm appointment",exact:true}).click();
    await expect(row).toContainText("Confirmed");
    if (patientTracking) {
      await pat.page.evaluate(()=>window.dispatchEvent(new Event("focus")));
      await expect(pat.page.getByRole("region",{name:"Scheduling progress"}).getByText("Appointment confirmed",{exact:true})).toBeVisible({timeout:45000});
      await expect(pat.page.getByRole("button",{name:"Add to Calendar"})).toBeVisible();
      const doctorApi=(path,body)=>fixtures.api(app.baseUrl,`/api/doctor/${path}`,{session:sessions[0],method:"POST",body});
      const makeReport=async(days,text)=>{
        const start=new Date(Date.now()-days*86400000),end=new Date(start.getTime()+1800000);
        const visit=(await pool.query(`INSERT INTO appointments(patient_user_id,doctor_user_id,specialty_id,clinic_location_id,consultation_type,status,scheduled_start_at,scheduled_end_at,confirmed_at,completed_at,booked_by_user_id) VALUES($1,$2,$3,$4,'in_person','completed',$5,$6,$5,$6,$2) RETURNING id`,[patient.id,doctor.id,refs.specialtyId,refs.locationId,start,end])).rows[0];
        const consultation=(await pool.query(`INSERT INTO consultations(appointment_id,patient_user_id,doctor_user_id,status,started_at,ended_at) VALUES($1,$2,$3,'completed',$4,$5) RETURNING id`,[visit.id,patient.id,doctor.id,start,end])).rows[0];
        const transcript=await doctorApi("transcripts",{consultation_id:consultation.id,content:"Fictional report linkage fixture."});
        assert.equal(transcript.status,201,JSON.stringify(transcript.body));
        assert.equal((await doctorApi(`transcript-versions/${transcript.body.version.id}/review`,{decision:"approved"})).status,200);
        const report=(await pool.query(`INSERT INTO medical_reports(consultation_id,patient_user_id,doctor_user_id,report_type) VALUES($1,$2,$3,'report_1_patient_summary') RETURNING id`,[consultation.id,patient.id,doctor.id])).rows[0];
        const version=await doctorApi(`reports/${report.id}/versions`,{source_transcript_version_id:transcript.body.version.id,content:{sections:[{heading:"Summary",body:text}]}});
        assert.equal(version.status,201,JSON.stringify(version.body));
        assert.equal((await doctorApi(`report-versions/${version.body.version.id}/review`,{decision:"approved"})).status,200);
        const published=await doctorApi(`reports/${report.id}/publish`,{version_id:version.body.version.id});assert.equal(published.status,200,JSON.stringify(published.body));
        return {id:report.id,consultationId:consultation.id,versionId:version.body.version.id,text};
      };
      const firstReport=await makeReport(2,"Synthetic released summary alpha.");
      await pat.page.goto(`${origin}/patient/dashboard`);
      const openReportNotification=async report=>{
        await pat.page.getByRole("button",{name:/Notifications/}).click();
        await pat.page.locator(`a[href="/patient/medical-records?report=${report.id}"]`).click();
        await expect(pat.page.locator("article").getByText(report.text,{exact:true})).toBeVisible({timeout:120000});
      };
      await pat.page.getByRole("button",{name:/A new report is available/}).click();
      await expect(pat.page.locator("article").getByText(firstReport.text,{exact:true})).toBeVisible({timeout:120000});
      const secondReport=await makeReport(3,"Synthetic released summary beta.");
      await openReportNotification(secondReport);
      await contrastCheck(pat.page,pat.page.getByRole("button",{name:"Download",exact:true}),"Download released report",contrast);
      await measurePatientSurface(pat.page,"released-report");
      await expect(pat.page.getByText(firstReport.text,{exact:true})).toHaveCount(0);
      const downloadPromise=pat.page.waitForEvent("download");
      await pat.page.getByRole("button",{name:/Download/}).first().click();
      const download=await downloadPromise;
      assert.ok((await fs.readFile(await download.path(),"utf8")).includes(secondReport.text));
      await pat.page.getByRole("button",{name:"Related Visit",exact:true}).click();
      await expect(pat.page).toHaveURL(new RegExp(`visit=${secondReport.consultationId}`));
      await expect(pat.page.getByRole("button",{name:/View.*report/i})).toBeVisible();
      assert.equal((await doctorApi(`reports/${secondReport.id}/withdraw`,{reason:"Synthetic demonstration withdrawal"})).status,200);
      await pat.page.goto(`${origin}/patient/medical-records?report=${secondReport.id}`);
      await expect(pat.page.getByText("This record is not available in your account.")).toBeVisible();
      const document=(await pool.query(`INSERT INTO patient_documents(patient_user_id,uploaded_by_user_id,user_selected_type,title) VALUES($1,$1,'medical_report','Synthetic linked document') RETURNING id`,[patient.id])).rows[0];
      await pool.query(`INSERT INTO notifications(recipient_user_id,category,channel,title,body,related_entity_type,related_entity_id,status) VALUES($1,'appointment','in_app','Synthetic linked document is available','Open your document.','patient_document',$2,'sent')`,[patient.id,document.id]);
      await pat.page.getByRole("button",{name:/Notifications/}).click();
      await pat.page.locator(`a[href="/patient/medical-records?tab=documents&document=${document.id}"]`).click();
      await expect(pat.page.locator(`#doc-${document.id}`)).toContainText("Synthetic linked document");
      await measurePatientSurface(pat.page,"linked-document");
      // Create an approved-source follow-up and use the real doctor's proposal
      // endpoint, patient selection, and staff confirmation.
      const followUp=(await pool.query(`INSERT INTO follow_ups(patient_user_id,doctor_user_id,consultation_id,source_report_version_id,recommendation,recommended_interval_days,status) VALUES($1,$2,$3,$4,'Synthetic follow-up recommendation',14,'recommended') RETURNING id`,[patient.id,doctor.id,firstReport.consultationId,firstReport.versionId])).rows[0];
      const slotsResponse=await fixtures.api(app.baseUrl,`/api/patient/availability/slots?doctor_id=${doctor.id}&date=${date}&consultation_type=in_person`,{session:sessions[3]});
      const slots=slotsResponse.body.slots.filter(s=>s.available).slice(0,2);assert.equal(slots.length,2);
      const proposed=await doctorApi(`follow-ups/${followUp.id}/proposals`,{slots:slots.map(s=>({proposed_start_at:s.startsAt,proposed_end_at:s.endsAt,consultation_type:"in_person",expires_at:new Date(Date.now()+86400000).toISOString(),clinic_location_id:refs.locationId}))});
      assert.equal(proposed.status,201,JSON.stringify(proposed.body));
      await pat.page.goto(`${origin}/patient/dashboard?followUp=${followUp.id}#follow-up-plan`);
      await expect(pat.page.getByText("Synthetic follow-up recommendation",{exact:true})).toBeVisible();
      await contrastCheck(pat.page,pat.page.getByRole("button",{name:/^Select /}).first(),"Select follow-up slot",contrast);
      await measurePatientSurface(pat.page,"follow-up-dashboard");
      await pat.page.getByRole("button",{name:/^Select /}).first().click();
      await expect(pat.page.getByText(/Selected time:.*Awaiting clinic confirmation/)).toBeVisible();
      const selected=(await pool.query("SELECT id FROM appointment_proposals WHERE follow_up_id=$1 AND status='selected'",[followUp.id])).rows[0];
      const other=proposed.body.proposalIds.find(id=>id!==selected.id);
      assert.equal((await fixtures.api(app.baseUrl,`/api/patient/appointment-proposals/${other}/select`,{session:sessions[3],method:"POST",body:{}})).status,409);
      const booked=await fixtures.api(app.baseUrl,`/api/staff/appointment-proposals/${selected.id}/book`,{session:sessions[2],method:"POST",body:{}});
      assert.equal(booked.status,201,JSON.stringify(booked.body));
      await expect(pat.page.getByRole("link",{name:/Booked · View appointment/})).toBeVisible({timeout:45000});
    }
    await rec2.page.reload();await expect(row).toContainText("Confirmed");
    if (receptionistWorkspace) {
      await rec2.page.goto(`${origin}/receptionist/overview`);
      await expect(rec2.page.getByRole("heading",{name:"Requires Attention"})).toBeVisible({timeout:120000});
      await expect(rec2.page.getByText(/Last updated/)).toBeVisible();
      await rec2.page.route("**/api/staff/dashboard",route=>route.abort());
      await rec2.page.getByRole("button",{name:"Refresh",exact:true}).click();
      await expect(rec2.page.getByText(/showing last successful snapshot/)).toBeVisible();
      await rec2.page.unroute("**/api/staff/dashboard");
      await rec2.page.getByRole("button",{name:"Retry",exact:true}).click();
      await expect(rec2.page.getByText(/showing last successful snapshot/)).toHaveCount(0);
      const attention = rec2.page.getByRole("link",{name:/Ready to confirm/});
      await contrastCheck(rec2.page,attention,"Ready to confirm dashboard link",contrast);
      for (const theme of ["light","dark"]) {
        await rec2.page.evaluate(theme=>document.documentElement.setAttribute("data-theme",theme),theme);
        for (const width of [1920,1440,1280,1024,768,390,360]) {
          await rec2.page.setViewportSize({width,height:900});
          assert.equal(await rec2.page.evaluate(()=>Math.max(0,document.documentElement.scrollWidth-window.innerWidth)),0,`Dashboard overflow ${theme} ${width}`);
          if(width===1440 || width===390)await rec2.page.screenshot({path:path.join(evidence,`overview-${theme}-${width}.png`)});
        }
      }
      await rec2.page.setViewportSize({width:1440,height:900});
      await attention.click();
      await expect(rec2.page).toHaveURL(/status=ready_to_confirm/);
      await expect(rec2.page.getByRole("heading",{name:"AI Scheduling Requests"})).toBeVisible();
      await rec2.page.goto(`${origin}/receptionist/appointments`);
      await expect(rec2.page.getByRole("heading",{name:"Appointments",exact:true})).toBeVisible({timeout:120000});
      await rec2.page.getByRole("button",{name:"List",exact:true}).click();
      const search = rec2.page.getByRole("textbox",{name:"Search appointments"});
      await search.fill(patientName);
      await rec2.page.getByRole("button",{name:`View ${patientName}`}).click();
      await expect(rec2.page.getByRole("heading",{name:"Appointment Details"})).toBeVisible();
      await rec2.page.getByRole("button",{name:"Check In",exact:true}).click();
      await rec2.page.getByRole("button",{name:"Confirm Check In"}).click();
      await expect(rec2.page.getByRole("button",{name:"Move to Waiting"})).toBeVisible();
      await rec2.page.getByRole("button",{name:"Move to Waiting"}).click();
      await expect(rec2.page.getByText("Patient moved to the waiting area.")).toBeVisible();
      const state = (await pool.query("SELECT status, checked_in_at, waiting_at FROM appointments WHERE id=$1",[appointmentId])).rows[0];
      assert.equal(state.status,"waiting");assert.ok(state.checked_in_at&&state.waiting_at);
      await rec2.page.getByRole("button",{name:"Appointments",exact:true}).first().click();
      await expect(search).toHaveValue(patientName);
      await expect(rec2.page.getByRole("cell",{name:/Waiting Waiting \d+ min/})).toBeVisible();
      // Register a fictional patient through the actual directory wizard and
      // carry the returned ID directly into the booking wizard.
      await rec2.page.goto(`${origin}/receptionist/patients?register=1`);
      const registration = rec2.page.getByRole("dialog",{name:"Register Patient"});
      const newName = `Fixture ${label} New Patient`, newEmail = `${label}@medora.example`;
      await registration.getByPlaceholder("Enter full name").fill(newName);
      await registration.locator('input[type="date"]').fill("1995-01-01");
      await registration.getByRole("button",{name:"Gender",exact:true}).click();
      await rec2.page.getByRole("option",{name:"Female",exact:true}).click();
      await registration.getByRole("button",{name:"Next",exact:true}).click();
      await registration.getByPlaceholder("Enter phone number").fill("01000000000");
      await registration.getByPlaceholder("Enter email address").fill(newEmail);
      await registration.getByRole("button",{name:"Next",exact:true}).click();
      await registration.getByRole("button",{name:"Confirm Registration"}).click();
      await expect(rec2.page.getByText("Patient Registered Successfully!")).toBeVisible({timeout:120000});
      const newPatient = (await pool.query("SELECT id FROM users WHERE email=$1",[newEmail])).rows[0];
      assert.ok(newPatient?.id);
      await rec2.page.getByRole("button",{name:"Book appointment",exact:true}).click();
      await expect(rec2.page).toHaveURL(new RegExp(`patient=${newPatient.id}`));
      const booking=rec2.page.getByRole("dialog",{name:"Book Appointment"});
      await expect(booking.getByText(/Step 2 of 4/)).toBeVisible();
      await booking.getByRole("button",{name:new RegExp(doctorName)}).click();
      await booking.getByRole("button",{name:"Next",exact:true}).click();
      const dateLabel=new Date(`${date}T00:00:00`).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"});
      await booking.getByRole("button",{name:dateLabel,exact:true}).click();
      const slotList=await rec2.page.evaluate(async({doctorId,date})=>{const response=await fetch(`/api/staff/availability/slots?doctor_id=${doctorId}&date=${date}&consultation_type=in_person`);return response.json();},{doctorId:doctor.id,date});
      const available=slotList.slots?.find(s=>s.available);
      assert.ok(available,"A fixture slot must be available");
      await booking.getByRole("button",{name:available.time,exact:true}).click();
      await booking.getByRole("button",{name:"Next",exact:true}).click();
      await expect(booking.getByText(newName,{exact:true})).toBeVisible();
      for (const theme of ["light","dark"]) {
        await rec2.page.evaluate(theme=>document.documentElement.setAttribute("data-theme",theme),theme);
        for (const width of [1920,1440,1280,1024,768,390,360]) {
          await rec2.page.setViewportSize({width,height:900});
          assert.equal(await rec2.page.evaluate(()=>Math.max(0,document.documentElement.scrollWidth-window.innerWidth)),0,`Booking wizard overflow ${theme} ${width}`);
          if(width===1440 || width===390)await rec2.page.screenshot({path:path.join(evidence,`booking-${theme}-${width}.png`)});
        }
      }
      await rec2.page.setViewportSize({width:1440,height:900});
      // Commit the real booking on the server, then simulate a lost response
      // at the browser. The wizard must discover the committed booking.
      let lostBookingResponse=false;
      await rec2.page.route("**/api/staff/appointments",async route=>{
        if (route.request().method() !== "POST") return route.continue();
        const response=await route.fetch();
        assert.equal(response.status(),201);
        lostBookingResponse=true;
        await route.abort();
      });
      await booking.getByRole("button",{name:"Confirm Booking"}).click();
      await expect(booking.getByText("Appointment Booked!")).toBeVisible();
      assert.equal(lostBookingResponse,true);
      await rec2.page.unroute("**/api/staff/appointments");
      assert.equal((await pool.query("SELECT count(*)::int n FROM appointments WHERE patient_user_id=$1 AND doctor_user_id=$2 AND status='confirmed'",[newPatient.id,doctor.id])).rows[0].n,1);
      // Seed a confirmed morning visit for today's clinic day so the real
      // waiting-list journey is repeatable even when the test runs at night.
      const [year,month,day]=localDateIn(refs.timezone).split("-").map(Number);
      const startsAt=zonedTimeToUtc(year,month,day,9,0,refs.timezone), endsAt=new Date(startsAt.getTime()+30*60000);
      const todayVisit=(await pool.query(`INSERT INTO appointments (patient_user_id,doctor_user_id,specialty_id,clinic_location_id,consultation_type,visit_type,status,booked_by_user_id,requested_start_at,requested_end_at,scheduled_start_at,scheduled_end_at,confirmed_at,confirmed_by_user_id,version) VALUES ($1,$2,$3,$4,'in_person','consultation','confirmed',$5,$6,$7,$6,$7,now(),$5,1) RETURNING id`,[newPatient.id,doctor.id,refs.specialtyId,refs.locationId,staff.id,startsAt,endsAt])).rows[0];
      await doc.page.goto(`${origin}/doctor/waiting-queue`);
      await expect(doc.page.getByRole("heading",{name:"Waiting Queue"})).toBeVisible({timeout:120000});
      await rec2.page.goto(`${origin}/receptionist/appointments/${todayVisit.id}`);
      await rec2.page.getByRole("button",{name:"Check In",exact:true}).click();
      await rec2.page.getByRole("button",{name:"Confirm Check In"}).click();
      await rec2.page.getByRole("button",{name:"Move to Waiting"}).click();
      await expect(rec2.page.getByText(/Patient moved to the waiting area/)).toBeVisible();
      await rec2.page.goto(`${origin}/receptionist/waiting-queue`);
      const staffQueueRow=rec2.page.getByRole("row").filter({hasText:newName});
      await expect(staffQueueRow).toContainText(/Waiting/);
      const doctorQueueRow=doc.page.getByRole("row").filter({hasText:newName});
      await expect(doctorQueueRow.getByRole("button",{name:"Start",exact:true})).toBeVisible({timeout:45000});
      await doctorQueueRow.getByRole("button",{name:"Start",exact:true}).click();
      await expect(doc.page).toHaveURL(new RegExp(`/doctor/consultation/${todayVisit.id}`),{timeout:45000});
      await expect(staffQueueRow).toContainText(/In Consultation/,{timeout:45000});
      assert.equal((await pool.query("SELECT status FROM appointments WHERE id=$1",[todayVisit.id])).rows[0].status,"in_progress");
      await doc.page.goto(`${origin}/doctor/appointments`);
      await rec2.page.goto(`${saved}&proposal=${proposal.id}`);
      await expect(row).toContainText("Confirmed");
    }
    await pat.page.goto(`${origin}/patient/appointments?appointment=${appointmentId}`);
    const patientResult=await pat.page.evaluate(async id=>{const r=await fetch(`/api/patient/appointments/${id}`);return r.json();},appointmentId);
    assert.equal(patientResult.appointment.rawStatus,receptionistWorkspace ? "waiting" : "confirmed");
    await expect(pat.page.getByText("Appointment Details",{exact:true})).toBeVisible();
    assert.equal(calls,1);
    const widths=[1920,1440,1280,1024,768,390,360];
    const measurements=[];
    for(const [role,page] of [["reception",rec2.page],["doctor",doc.page],["patient",pat.page]]){
      for(const theme of ["light","dark"]){
        await page.evaluate(theme=>{localStorage.setItem("medora-theme",theme);document.documentElement.setAttribute("data-theme",theme);},theme);
        for(const width of widths){
          await page.setViewportSize({width,height:900});
          const measurement=await page.evaluate(()=>({overflow:Math.max(0,document.documentElement.scrollWidth-window.innerWidth),theme:document.documentElement.getAttribute("data-theme")}));
          assert.equal(measurement.theme,theme);
          const overflow=measurement.overflow;
          measurements.push({role,theme,width,overflow});
          if(width===1440 || width===390)await page.screenshot({path:path.join(evidence,`${role}-${theme}-${width}.png`)});
        }
      }
    }
    // Check the new controls with keyboard navigation and the generator at all
    // supported viewport sizes. Theme switching uses the application's token.
    const filter=rec2.page.getByRole("button",{name:"Proposal status",exact:true});
    await contrastCheck(rec2.page,filter.locator("span").first(),"Proposal status filter",contrast);
    await filter.focus();await filter.press("Enter");
    await expect(filter).toHaveAttribute("aria-expanded","true");
    await rec2.page.keyboard.press("Escape");
    await expect(filter).toHaveAttribute("aria-expanded","false");
    await rec2.page.getByRole("button",{name:"Generate Schedule",exact:true}).click();
    await expect(rec2.page.getByRole("dialog",{name:"AI Smart Scheduling"})).toBeVisible();
    for(const theme of ["light","dark"]){
      await rec2.page.evaluate(theme=>{localStorage.setItem("medora-theme",theme);document.documentElement.setAttribute("data-theme",theme);},theme);
      for(const width of widths){
        await rec2.page.setViewportSize({width,height:900});
        const overflow=await rec2.page.evaluate(()=>Math.max(0,document.documentElement.scrollWidth-window.innerWidth));
        measurements.push({role:"generator",theme,width,overflow});
        if(width===390 || width===1440)await rec2.page.screenshot({path:path.join(evidence,`generator-${theme}-${width}.png`)});
      }
    }
    await fs.writeFile(path.join(evidence,"measurements.json"),JSON.stringify(measurements,null,2));
    if(patientTracking)await fs.writeFile(path.join(evidence,"patient-measurements.json"),JSON.stringify(patientMeasurements,null,2));
    await fs.writeFile(path.join(evidence,"contrast.json"),JSON.stringify(contrast,null,2));
    assert.equal(measurements.filter(item=>item.overflow>0).length,0,JSON.stringify(measurements.filter(item=>item.overflow>0)));
    console.log(`Browser journey passed: one generated run, doctor review, second receptionist reload/confirmation, patient verified, ${measurements.length + (receptionistWorkspace ? 28 : 0) + patientMeasurements.length} viewport/theme checks.${receptionistWorkspace ? " Reception dashboard, registration, booking and same-day cross-role queue verified." : ""}${patientTracking ? " Patient booking retry, tracking, release links and follow-up selection verified." : ""}`);
  } catch(error){
    console.error(error.message);
    if(browser) {
      const pages=browser.contexts().flatMap(context=>context.pages());
      for (let i=0;i<pages.length;i++) await pages[i].screenshot({path:path.join(evidence,`failure-${i}.png`)}).catch(()=>{});
    }
    if(output)console.error(output.slice(-3000));
    throw error;
  } finally {
    if(browser)await browser.close();
    if(frontend?.pid && frontend.exitCode===null){
      if(process.platform==="win32")spawnSync("taskkill",["/PID",String(frontend.pid),"/T","/F"],{windowsHide:true,stdio:"ignore"});else frontend.kill();
    }
    if(server)await new Promise(resolve=>server.close(resolve));
    await pool.end();
  }
}
main().catch(()=>{process.exitCode=1;});
