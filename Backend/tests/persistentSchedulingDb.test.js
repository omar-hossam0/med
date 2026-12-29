const assert = require("node:assert/strict");
const { test } = require("node:test");
const pool = require("../config/db");
const fixtures = require("./helpers/fixtures");
const schedulerConfig = require("../config/schedulerConfig");
const scheduler = require("../integrations/schedulerClient");
const { localDateIn } = require("../utils/dbHelpers");
const { randomUUID } = require("node:crypto");

test("persistent scheduling: interrupted reception, review, retry and replacement", { skip: !pool.isTestDatabase }, async (t) => {
  let server;
  let releaseProvider;
  t.after(async () => {
    releaseProvider?.();
    if (server?.listening) {
      await new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
        server.closeAllConnections();
      });
    }
    await pool.end();
  });

  const users = [], hashes = [];
  const refs = await fixtures.referenceIds();
  const doctor = await fixtures.createDoctor("saved-ai", users, refs);
  const outsider = await fixtures.createDoctor("saved-ai-outsider", users, refs);
  const patient = await fixtures.createPatient("saved-ai", users);
  const otherPatient = await fixtures.createPatient("saved-ai-other", users);
  const staff = await fixtures.createStaff("saved-ai", users, refs);
  const staff2 = await fixtures.createStaff("saved-ai-handover", users, refs);
  const [doctorSession, outsiderSession, patientSession, staffSession, staff2Session] = await Promise.all(
    [doctor, outsider, patient, staff, staff2].map(u=>fixtures.mintSession(u.id, hashes)));
  const otherPatientSession = await fixtures.mintSession(otherPatient.id, hashes);
  const date = localDateIn(refs.timezone, new Date(Date.now() + 5 * 86400000));
  await pool.query(`INSERT INTO doctor_availability (doctor_user_id, clinic_location_id, weekday,start_time,end_time,slot_minutes,consultation_type)
     VALUES ($1,$2,extract(dow FROM $3::date),'08:00','20:00',30,'both')`, [doctor.id,refs.locationId,date]);
  // No provider calls or configuration changes outside this synthetic test.
  const savedConfig = { enabled:schedulerConfig.enabled, allowRealPatients:schedulerConfig.allowRealPatients, baseUrl:schedulerConfig.baseUrl,apiKey:schedulerConfig.apiKey };
  Object.assign(schedulerConfig,{enabled:true,allowRealPatients:true,baseUrl:"http://127.0.0.1:1",apiKey:"fixture-key"});
  t.after(()=>Object.assign(schedulerConfig,savedConfig));
  let providerCalls=0, startedProvider, shouldFail=false, noSlot=false;
  t.mock.method(scheduler,"generateSchedule",async payload=>{
    if(payload.patients[0]?.id === "booking") return [{level:4}];
    providerCalls++;
    if(startedProvider) {startedProvider();startedProvider=null;await new Promise(resolve=>{releaseProvider=resolve;});}
    if(shouldFail) throw new scheduler.SchedulerError({code:"scheduler_unavailable",message:"Fixture provider unavailable"});
    return {generatedAt:new Date(), rows:payload.patients.map((p,index)=>({patientId:p.id,level:4,reason:"Synthetic assessment",redFlags:[],score:1,maxSafeWaitHours:240,latestSafeSlot:null,needsHumanReview:true,appointment:noSlot?null:new Date(payload.freedate[index]),statusCode:noSlot?"waiting_list":"proposed"}))};
  });
  const startedServer=await fixtures.startServer();
  server=startedServer.server;
  const {baseUrl}=startedServer;
  // All records are isolated in the explicitly authorized disposable DB; its
  // owner removes the entire test database after the suite, preserving audit.
  const call=(path,session,body,method=body?"POST":"GET")=>fixtures.api(baseUrl,`/api/${path}`,{session,body,method});
  const runs="staff/ai-scheduling/runs", proposals="staff/ai-scheduling/proposals", reviews="doctor/ai-scheduling/reviews";
  const payload={doctor_id:doctor.id,consultation_type:"in_person",from:date,to:date};
  const request=async(extra={})=>{
    const response=await call("patient/appointments",patientSession,{doctor_id:doctor.id,consultation_type:"in_person",reason:"Fictional scheduling fixture",flexible:true,...extra});
    assert.equal(response.status,201,JSON.stringify(response.body));return response.body.appointment;
  };
  const query=async(session,filter="")=>{const result=await call(`${proposals}?doctor_id=${doctor.id}&${filter}`,session);assert.equal(result.status,200,JSON.stringify(result.body));return result.body;};
  const review=(id,decision="approved",session=doctorSession)=>call(`${reviews}/${id}/decision`,session,{decision});

  const clientRequestId = randomUUID();
  const [first, replay] = await Promise.all([request({ client_request_id: clientRequestId }), request({ client_request_id: clientRequestId })]);
  assert.equal(first.id, replay.id);
  assert.equal(first.id, clientRequestId);
  assert.equal((await pool.query("SELECT count(*)::int n FROM audit_logs WHERE entity_id=$1 AND event_type='appointment.created'", [first.id])).rows[0].n,1);
  const changed = await call("patient/appointments",patientSession,{doctor_id:doctor.id,consultation_type:"in_person",flexible:true,reason:"Different fictional request",client_request_id:clientRequestId});
  assert.equal(changed.status,409);
  const foreignReplay = await call("patient/appointments",otherPatientSession,{doctor_id:doctor.id,consultation_type:"in_person",flexible:true,reason:"Fictional scheduling fixture",client_request_id:clientRequestId});
  assert.equal(foreignReplay.status,409);
  assert.equal(foreignReplay.body.appointment,undefined);
  const progress = async (id,stage,hasTime=false) => {
    const item=await call(`patient/appointments/${id}`,patientSession);
    assert.equal(item.status,200,JSON.stringify(item.body));
    assert.equal(item.body.appointment.schedulingProgress.stage,stage);
    assert.equal(Boolean(item.body.appointment.startsAt),hasTime);
    assert.deepEqual(Object.keys(item.body.appointment.schedulingProgress).sort(),["stage","updatedAt"]);
    assert.equal(item.body.appointment.aiReason,undefined);
    const list=await call("patient/appointments?limit=100",patientSession);
    assert.equal(list.body.appointments.find(row=>row.id===id).schedulingProgress.stage,stage);
    return item.body.appointment;
  };
  await progress(first.id,"request_received");
  assert.equal((await call(`patient/appointments/${first.id}`,otherPatientSession)).status,404);
  const starting=new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error("Scheduling provider was not called within 10 seconds.")),10000);
    startedProvider=()=>{clearTimeout(timer);resolve();};
  });
  const generating=call(runs,staffSession,payload);
  await starting;
  await progress(first.id,"request_received");
  const pending=await call(`${runs}?status=pending&doctor_id=${doctor.id}`,staff2Session);
  assert.equal(pending.status,200,JSON.stringify(pending.body));assert.equal(pending.body.runs.length,1);
  const repeat=await call(runs,staff2Session,payload);
  assert.equal(repeat.status,201,JSON.stringify(repeat.body));assert.equal(repeat.body.run.id,pending.body.runs[0].id);assert.equal(repeat.body.run.status,"pending");
  releaseProvider();
  const result=await generating;
  assert.equal(result.status,201,JSON.stringify(result.body));assert.equal(providerCalls,1);
  const proposal=result.body.results[0];
  assert.equal(proposal.appointmentId,first.id);
  await progress(first.id,"awaiting_review");
  assert.equal((await query(staff2Session,"status=awaiting_review")).proposals[0].id,proposal.id);
  assert.equal((await call(proposals,patientSession)).status,403);
  assert.equal((await review(proposal.id,"approved",outsiderSession)).status,404);
  assert.equal((await call(`${proposals}/${proposal.id}/confirm`,staff2Session,{version:first.version})).status,409);
  assert.equal((await review(proposal.id)).status,200);
  await progress(first.id,"awaiting_confirmation");
  assert.equal((await review(proposal.id)).status,409);
  const recovered=await query(staff2Session,"status=ready_to_confirm");
  assert.equal(recovered.proposals[0].id,proposal.id);assert.equal(recovered.counts.ready_to_confirm,1);
  assert.equal(recovered.proposals[0].aiReason,undefined);assert.equal(recovered.proposals[0].caseDescription,undefined);
  const notices=await pool.query(`SELECT recipient_user_id FROM notifications WHERE related_entity_id=$1`,[proposal.id]);
  assert.deepEqual(notices.rows.map(r=>r.recipient_user_id).sort(),[doctor.id,staff.id].sort());
  const next=await call(runs,staffSession,payload);
  assert.equal(next.status,201);assert.equal(next.body.results.length,0);assert.equal(providerCalls,1);
  const confirmed=await Promise.all([staffSession,staff2Session].map(session=>call(`${proposals}/${proposal.id}/confirm`,session,{version:first.version})));
  assert.deepEqual(confirmed.map(x=>x.status).sort(),[200,409]);
  const patientView=await call(`patient/appointments/${first.id}`,patientSession);
  assert.equal(patientView.status,200);assert.equal(patientView.body.appointment.rawStatus,"confirmed");
  await progress(first.id,"confirmed",true);
  const dbState=await pool.query(`SELECT (SELECT count(*)::int FROM consultations WHERE appointment_id=$1) encounters,
    (SELECT count(*)::int FROM notifications WHERE related_entity_id=$1 AND recipient_user_id=$2 AND title='Appointment confirmed') notices`,[first.id,patient.id]);
  assert.deepEqual(dbState.rows[0],{encounters:1,notices:1});

  const second=await request();
  const secondRun=await call(runs,staffSession,payload);assert.equal(secondRun.status,201,JSON.stringify(secondRun.body));
  const rejected=secondRun.body.results[0];assert.equal(rejected.appointmentId,second.id);
  assert.equal((await review(rejected.id,"rejected")).status,200);
  await progress(second.id,"needs_scheduling");
  assert.equal((await query(staffSession,"status=needs_attention")).proposals.find(p=>p.id===rejected.id).canReplace,true);
  assert.equal((await call(runs,staffSession,payload)).body.results.length,0);
  const replacement=await call(runs,staffSession,{...payload,replace_proposal_id:rejected.id});
  assert.equal(replacement.status,201,JSON.stringify(replacement.body));const fresh=replacement.body.results[0];
  assert.notEqual(fresh.id,rejected.id);assert.equal(fresh.reviewStatus,"pending");assert.equal(fresh.canConfirm,false);
  assert.equal((await query(staffSession,`proposal_id=${rejected.id}`)).proposals[0].proposalStatus,"superseded");
  // Expiry is visible on read and persisted even when approval is refused.
  await pool.query("UPDATE appointment_scheduling_runs SET expires_at=now()-interval '1 second' WHERE id=$1",[replacement.body.run.id]);
  await progress(second.id,"needs_scheduling");
  assert.equal((await query(staffSession,`proposal_id=${fresh.id}`)).proposals[0].proposalStatus,"expired");
  assert.equal((await review(fresh.id)).status,409);
  assert.equal((await pool.query("SELECT proposal_status FROM appointment_scheduling_results WHERE id=$1",[fresh.id])).rows[0].proposal_status,"expired");
  noSlot=true;
  const waiting=await call(runs,staffSession,{...payload,replace_proposal_id:fresh.id});assert.equal(waiting.status,201,JSON.stringify(waiting.body));
  const waitingRow=waiting.body.results[0];assert.equal(waitingRow.schedulingStatus,"waiting_list");assert.equal((await review(waitingRow.id)).status,200);
  await progress(second.id,"needs_scheduling");
  assert.equal((await query(staffSession,`proposal_id=${waitingRow.id}`)).proposals[0].canConfirm,false);
  noSlot=false;
  shouldFail=true;
  const fail=await call(runs,staffSession,{...payload,replace_proposal_id:waitingRow.id});assert.equal(fail.status,503,JSON.stringify(fail.body));
  assert.ok((await call(`${runs}?status=failed&doctor_id=${doctor.id}`,staffSession)).body.runs.length);
  assert.equal((await query(staff2Session,`proposal_id=${waitingRow.id}`)).proposals[0].canReplace,true);
  shouldFail=false;
  const abandoned=await pool.query(`INSERT INTO appointment_scheduling_runs(doctor_user_id,consultation_type,window_from,window_to,status,created_at)
    VALUES($1,'in_person',$2,$2,'pending',now()-interval '7 minutes') RETURNING id`,[doctor.id,date]);
  const afterAbandoned=await call(runs,staffSession,{...payload,replace_proposal_id:waitingRow.id});assert.equal(afterAbandoned.status,201,JSON.stringify(afterAbandoned.body));
  assert.equal((await call(`${runs}/${abandoned.rows[0].id}`,staff2Session)).body.run.status,"failed");
  const approved=afterAbandoned.body.results[0];
  assert.equal((await review(approved.id)).status,200);
  // Reproduce historical duplicate active proposals. The approved original
  // remains authoritative; a later pending duplicate is history.
  const duplicateRun=await pool.query(`INSERT INTO appointment_scheduling_runs(doctor_user_id,consultation_type,window_from,window_to,status,generated_at,expires_at)
    VALUES($1,'in_person',$2,$2,'completed',now(),now()+interval '1 day') RETURNING id`,[doctor.id,date]);
  const duplicate=await pool.query(`INSERT INTO appointment_scheduling_results(run_id,appointment_id,source_appointment_version,urgency_level,
    suggested_start_at,suggested_end_at,status_code,review_status,proposal_status)
    SELECT $1,appointment_id,source_appointment_version,urgency_level,suggested_start_at,suggested_end_at,status_code,'pending','active'
    FROM appointment_scheduling_results WHERE id=$2 RETURNING id`,[duplicateRun.rows[0].id,approved.id]);
  assert.equal((await query(staff2Session,`proposal_id=${duplicate.rows[0].id}`)).proposals[0].proposalStatus,"superseded");
  assert.equal((await review(duplicate.rows[0].id)).status,409);
  assert.equal((await pool.query("SELECT proposal_status FROM appointment_scheduling_results WHERE id=$1",[duplicate.rows[0].id])).rows[0].proposal_status,"superseded");
  const actionable=await call(`${runs}?doctor_id=${doctor.id}&queue_status=ready_to_confirm`,staff2Session);
  assert.equal(actionable.status,200,JSON.stringify(actionable.body));assert.equal(actionable.body.runs[0].id,afterAbandoned.body.run.id);
  // An ordinary staff booking occupies the suggested slot while review is
  // open. Confirmation must fail and offer explicit replacement.
  const collision=await call("staff/appointments",staffSession,{doctor_id:doctor.id,patient_id:patient.id,consultation_type:"in_person",
    scheduled_start_at:approved.suggestedAppointmentAt,scheduled_end_at:approved.suggestedAppointmentEndAt});
  assert.equal(collision.status,201,JSON.stringify(collision.body));
  const conflict=await call(`${proposals}/${approved.id}/confirm`,staff2Session,{version:second.version});
  assert.equal(conflict.status,409);assert.equal(conflict.body.code,"slot_taken");
  assert.equal((await query(staff2Session,`proposal_id=${approved.id}`)).proposals[0].canReplace,true);
  const state=await pool.query("SELECT status FROM appointments WHERE id=$1",[second.id]);assert.equal(state.rows[0].status,"requested");

  const third=await request();
  const thirdRun=await call(runs,staffSession,payload);
  assert.equal(thirdRun.status,201,JSON.stringify(thirdRun.body));
  const old=thirdRun.body.results.find(row=>row.appointmentId===third.id);
  assert.ok(old);
  const cancellation=await call(`patient/appointments/${third.id}/cancel`,patientSession,{version:third.version,cancellation_reason:"Schedule conflict"});
  assert.equal(cancellation.status,200,JSON.stringify(cancellation.body));
  await progress(third.id,"closed");
  const stale=(await query(staff2Session,`proposal_id=${old.id}`)).proposals[0];
  assert.equal(stale.proposalStatus,"invalidated");assert.equal(stale.canConfirm,false);assert.equal(stale.canReplace,false);
  assert.ok([403,409].includes((await review(old.id)).status));
  const slots=await call(`patient/availability/slots?doctor_id=${doctor.id}&date=${date}&consultation_type=in_person`,patientSession);
  const slot=slots.body.slots.find(value=>value.available);
  assert.ok(slot);
  const fixed=await request({flexible:false,requested_start_at:slot.startsAt,requested_end_at:slot.endsAt});
  await progress(fixed.id,"awaiting_confirmation",true);
  assert.equal((await call(runs,staffSession,payload)).body.results.length,0);
  assert.equal((await call(`staff/appointments/${fixed.id}/confirm`,staffSession,{version:fixed.version})).status,200);
  const confirmedFixed = await progress(fixed.id,"confirmed",true);
  const freshSlots=await call(`patient/availability/slots?doctor_id=${doctor.id}&date=${date}&consultation_type=in_person`,patientSession);
  const replacementSlot=freshSlots.body.slots.find(value=>value.available && value.startsAt!==slot.startsAt);
  assert.ok(replacementSlot);
  const changedSlot=await call(`patient/appointments/${fixed.id}/reschedule`,patientSession,{version:confirmedFixed.version,requested_start_at:replacementSlot.startsAt,requested_end_at:replacementSlot.endsAt});
  assert.equal(changedSlot.status,200,JSON.stringify(changedSlot.body));
  assert.equal((await progress(fixed.id,"closed",true)).replacementId,changedSlot.body.appointment.id);
  assert.equal((await progress(changedSlot.body.appointment.id,"awaiting_confirmation",true)).rescheduledFromId,fixed.id);
});
