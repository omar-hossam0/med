const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fixtures = require('./helpers/fixtures');

test('durable RAG request prevents parallel duplicate and recovers a lost answer', {skip:!fixtures.DB_ENABLED}, async t => {
  const pool = require('../config/db');
  const rag = require('../integrations/ragClient');
  const service = require('../services/medicalRagService');
  const refs = await fixtures.referenceIds();
  const users=[];
  const patient=await fixtures.createPatient('ux06.rag',users);
  const doctor=await fixtures.createDoctor('ux06.rag',users,refs);
  const outsider=await fixtures.createDoctor('ux06.outside',users,refs);
  await pool.query(`INSERT INTO care_relationships(patient_user_id,doctor_user_id,source,granted_by_user_id,status)
    VALUES($1,$2,'admin_assignment',$2,'active')`,[patient.id,doctor.id]);
  let finish, entered;
  const enteredPromise = new Promise(resolve=>{entered=resolve;});
  const resultPromise = new Promise(resolve=>{finish=resolve;});
  let upstreamCalls=0;
  t.mock.method(rag,'askQuestion',async()=>{upstreamCalls++;entered();return resultPromise;});
  const id=crypto.randomUUID();
  const ctx={actorId:doctor.id,params:{id:patient.id},body:{question:'Fictional question with absent evidence',client_request_id:id},context:{}};
  try {
    const first=service.ask(ctx);
    await enteredPromise;
    const pending = await service.listConversations(ctx);
    assert.equal(pending.conversations.length, 1);
    const pendingThread = await service.getConversation({...ctx,params:{id:pending.conversations[0].id}});
    assert.equal(pendingThread.conversation.messages[0].clientRequestId,id);
    assert.equal(pendingThread.conversation.messages[0].answerStatus,"pending");
    await assert.rejects(service.ask(ctx),{code:'rag_request_pending'});
    finish({answer:'Insufficient evidence in the fictional records.',sources:[],durationMs:1});
    const persisted=await first;
    const replay=await service.ask(ctx);
    assert.equal(upstreamCalls,1);
    assert.equal(replay.queryId,persisted.queryId);
    assert.equal(replay.conversationId,persisted.conversationId);
    const history = await service.getConversation({...ctx,params:{id:replay.conversationId}});
    assert.equal(history.conversation.messages.length,1);
    assert.equal(history.conversation.messages[0].answer,replay.answer);
    await assert.rejects(service.ask({...ctx,body:{...ctx.body,question:'Different question'}}),{code:'rag_request_conflict'});
    await assert.rejects(service.ask({...ctx,actorId:outsider.id}),{code:'clinical_access_denied'});
    const {rows:[count]}=await pool.query('SELECT count(*)::int AS count FROM rag_queries WHERE conversation_id=$1',[persisted.conversationId]);
    assert.equal(count.count,1);
  } finally {
    finish({answer:'Insufficient evidence.',sources:[],durationMs:1});
    await pool.end();
  }
});
