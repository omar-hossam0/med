/**
 * RAG document lifecycle: the two operations the worker needs.
 *
 * These are the contract tests for `GET /rag/documents/:id/status` and
 * `DELETE /rag/documents/:id`. They run without a database, a Qdrant instance
 * or the Python service: `fetch` is replaced.
 */
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

const { createRagClient, RagServiceError } = require("../integrations/ragClient");

const CONFIG = {
  baseUrl: "http://rag.internal:8000",
  apiKey: "rag-service-key",
  timeoutMs: 5_000,
  statusTimeoutMs: 2_000,
  healthTimeoutMs: 1_000,
  readRetries: 1,
  ingestRetries: 1,
  retryBaseDelayMs: 1,
};

const PATIENT_ID = "11111111-1111-4111-8111-111111111111";
const DOCUMENT_ID = "doc:99999999-9999-4999-8999-999999999999";

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    text: async () => JSON.stringify(body),
  };
}

function silent() {
  return { warn: () => {}, log: () => {}, error: () => {} };
}

function clientWith(handler) {
  return createRagClient({
    config: CONFIG,
    logger: silent(),
    fetchImpl: async (url, init) => handler(url, init),
  });
}

describe("RAG document status", () => {
  it("asks with the patient scope and reads the terminal state", async () => {
    let seen = null;
    const client = clientWith((url, init) => {
      seen = { url, init };
      return jsonResponse(200, {
        patient_id: PATIENT_ID,
        document_id: DOCUMENT_ID,
        status: "indexed",
        version: "abc123",
        error_code: null,
        updated_at: "2026-12-09T10:00:00Z",
      });
    });

    const result = await client.getDocumentStatus({ patientId: PATIENT_ID, documentId: DOCUMENT_ID });

    assert.equal(seen.init.method, "GET");
    assert.equal(seen.init.body, undefined);
    assert.equal(seen.init.headers["X-API-Key"], "rag-service-key");
    assert.ok(seen.url.includes(`/rag/documents/${encodeURIComponent(DOCUMENT_ID)}/status`));
    assert.ok(seen.url.includes(`patient_id=${PATIENT_ID}`));
    assert.equal(result.status, "indexed");
    assert.equal(result.version, "abc123");
  });

  it("treats 404 as a state, not an exception", async () => {
    const client = clientWith(() => jsonResponse(404, { error: { code: "not_found" } }));
    const result = await client.getDocumentStatus({ patientId: PATIENT_ID, documentId: DOCUMENT_ID });
    assert.equal(result.status, "not_found");
  });

  it("rejects a status the contract does not define", async () => {
    const client = clientWith(() =>
      jsonResponse(200, {
        patient_id: PATIENT_ID,
        document_id: DOCUMENT_ID,
        status: "probably-fine",
        updated_at: null,
      })
    );
    await assert.rejects(
      () => client.getDocumentStatus({ patientId: PATIENT_ID, documentId: DOCUMENT_ID }),
      (err) => err instanceof RagServiceError
    );
  });

  it("never retries a status read: the worker owns the cadence", async () => {
    let calls = 0;
    const client = clientWith(() => {
      calls += 1;
      return jsonResponse(500, { error: { code: "internal_error" } });
    });
    await assert.rejects(() =>
      client.getDocumentStatus({ patientId: PATIENT_ID, documentId: DOCUMENT_ID })
    );
    assert.equal(calls, 1);
  });
});

describe("RAG document deletion", () => {
  it("sends a DELETE scoped to the patient", async () => {
    let seen = null;
    const client = clientWith((url, init) => {
      seen = { url, init };
      return jsonResponse(200, {
        patient_id: PATIENT_ID,
        document_id: DOCUMENT_ID,
        status: "deleted",
        existed: true,
        already_deleted: false,
      });
    });

    const result = await client.deleteDocument({ patientId: PATIENT_ID, documentId: DOCUMENT_ID });

    assert.equal(seen.init.method, "DELETE");
    assert.ok(seen.url.includes(`patient_id=${PATIENT_ID}`));
    assert.equal(result.status, "deleted");
    assert.equal(result.alreadyDeleted, false);
  });

  it("accepts an already-deleted answer", async () => {
    const client = clientWith(() =>
      jsonResponse(200, { document_id: DOCUMENT_ID, status: "deleted", already_deleted: true })
    );
    const result = await client.deleteDocument({ patientId: PATIENT_ID, documentId: DOCUMENT_ID });
    assert.equal(result.alreadyDeleted, true);
  });

  it("refuses a response that does not confirm deletion", async () => {
    const client = clientWith(() => jsonResponse(200, { status: "processing" }));
    await assert.rejects(
      () => client.deleteDocument({ patientId: PATIENT_ID, documentId: DOCUMENT_ID }),
      (err) => err instanceof RagServiceError
    );
  });
});
