/**
 * Profile-picture authorization and validation.
 *
 * No database is touched: every case here is decided before a row is written
 * (authentication, CSRF, signature detection). The upload path itself needs a
 * real account and is covered in the deferred testing phase.
 */
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");

const pool = require("../config/db");
const authService = require("../services/authService");
const avatarService = require("../services/avatarService");

const USER_ID = "11111111-1111-4111-8111-111111111111";

describe("avatar signature detection", () => {
  it("accepts a PNG", () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    assert.equal(avatarService.detectMime(png), "image/png");
  });

  it("accepts a JPEG", () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    assert.equal(avatarService.detectMime(jpeg), "image/jpeg");
  });

  it("accepts a WebP", () => {
    const webp = Buffer.concat([
      Buffer.from("RIFF"),
      Buffer.from([0, 0, 0, 0]),
      Buffer.from("WEBP"),
      Buffer.from([0, 0, 0, 0]),
    ]);
    assert.equal(avatarService.detectMime(webp), "image/webp");
  });

  it("rejects a PDF with an image extension", () => {
    const pdf = Buffer.from("%PDF-1.7\n........");
    assert.equal(avatarService.detectMime(pdf), null);
  });

  it("rejects a truncated buffer", () => {
    assert.equal(avatarService.detectMime(Buffer.from([0xff, 0xd8])), null);
  });
});

describe("avatar routes — authorization", () => {
  let app;
  let server;
  let baseUrl;

  const originalQuery = pool.query;
  const originalGetSession = authService.getSessionByToken;

  before(async () => {
    authService.getSessionByToken = async () => null;
    pool.query = async () => ({ rows: [], rowCount: 0 });
    app = require("../server");
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    pool.query = originalQuery;
    authService.getSessionByToken = originalGetSession;
  });

  it("401 for an anonymous upload", async () => {
    const response = await fetch(`${baseUrl}/api/avatars/me`, { method: "POST" });
    assert.equal(response.status, 401);
  });

  it("401 for an anonymous read", async () => {
    const response = await fetch(`${baseUrl}/api/avatars/${USER_ID}`);
    assert.equal(response.status, 401);
  });

  it("401 for an anonymous delete", async () => {
    const response = await fetch(`${baseUrl}/api/avatars/me`, { method: "DELETE" });
    assert.equal(response.status, 401);
  });

  it("does not leak whether an account has a picture without a session", async () => {
    const known = await fetch(`${baseUrl}/api/avatars/${USER_ID}`);
    const unknown = await fetch(`${baseUrl}/api/avatars/${crypto.randomUUID()}`);
    assert.equal(known.status, unknown.status);
  });
});
