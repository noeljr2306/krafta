import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";

import { EmailNotifier } from "../src/notifications/email-notifier.js";

const MESSAGE = { to: "ada@private.example", subject: "Hello", text: "Text" };

describe("EmailNotifier", () => {
  afterEach(() => mock.restoreAll());

  const notifier = new EmailNotifier("re_secret", "Krafta <no-reply@example.com>", [0, 0]);
  /** Answers each request with the next status, or fails when it is an error. */
  const answer = (...answers: (number | Error)[]) => {
    const calls: { url: unknown; init: RequestInit | undefined }[] = [];
    mock.method(globalThis, "fetch", (url: unknown, init?: RequestInit) => {
      calls.push({ url, init });
      const next = answers.shift();
      if (next === undefined) throw new Error("Too many requests were made");
      if (next instanceof Error) return Promise.reject(next);
      return Promise.resolve(new Response(JSON.stringify({ message: `Not to ${MESSAGE.to}` }), { status: next }));
    });
    return calls;
  };

  it("sends the message as plain text, once", async () => {
    const calls = answer(200);
    await notifier.send(MESSAGE);
    assert.equal(calls.length, 1);
    const { url, init } = calls[0] ?? {};
    assert.equal(url, "https://api.resend.com/emails");
    assert.equal(init?.method, "POST");
    const headers = new Headers(init.headers);
    assert.equal(headers.get("authorization"), "Bearer re_secret");
    assert.ok(headers.get("user-agent"));
    assert.deepEqual(JSON.parse(init.body as string), { from: "Krafta <no-reply@example.com>", ...MESSAGE });
  });

  it("tries again with the same key after a temporary failure, and uses a new key for the next message", async () => {
    const calls = answer(new Error("connection reset"), 503, 200, 429, 409, 200);
    await notifier.send(MESSAGE);
    await notifier.send(MESSAGE);
    const keys = calls.map(({ init }) => new Headers(init?.headers).get("idempotency-key"));
    assert.equal(keys.length, 6);
    assert.ok(keys[0] && keys[3]);
    assert.deepEqual(keys, [keys[0], keys[0], keys[0], keys[3], keys[3], keys[3]]);
    assert.notEqual(keys[0], keys[3]);
  });

  it("gives up after three attempts, or at once when trying again cannot help", async () => {
    const failing = answer(500, 500, 500);
    await assert.rejects(notifier.send(MESSAGE), /status 500/);
    assert.equal(failing.length, 3);
    mock.restoreAll();

    const refused = answer(403);
    await assert.rejects(notifier.send(MESSAGE), (error: Error) => {
      assert.match(error.message, /status 403/);
      assert.doesNotMatch(error.message, /private\.example|secret/);
      return true;
    });
    assert.equal(refused.length, 1);
  });
});
