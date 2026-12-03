import assert from "node:assert/strict";
import test from "node:test";
import { retryRequest } from "../retry_request.mjs";

test("returns a successful result without retrying", async () => {
  let calls = 0;
  const response = { messages: [{ id: "m1", text: "Hello" }] };

  const result = await retryRequest(async () => {
    calls += 1;
    return response;
  }, {
    wait: () => assert.fail("A successful request should not wait"),
  });

  assert.strictEqual(result, response);
  assert.equal(calls, 1);
});

test("retries temporary failures with increasing delays", async () => {
  let calls = 0;
  const delays = [];
  const unavailable = Object.assign(new Error("Server unavailable"), {
    status: 503,
  });

  const result = await retryRequest(async () => {
    calls += 1;
    if (calls < 3) throw unavailable;
    return "messages loaded";
  }, {
    shouldRetry: async (error) => error.status === 503,
    wait: (ms) => delays.push(ms),
  });

  assert.equal(result, "messages loaded");
  assert.equal(calls, 3);
  assert.deepEqual(delays, [250, 500]);
});

test("does not retry a permission error", async () => {
  let calls = 0;
  const denied = Object.assign(new Error("Access denied"), { status: 403 });

  await assert.rejects(retryRequest(() => {
    calls += 1;
    throw denied;
  }, {
    shouldRetry: (error) => error.status === 503,
    wait: () => assert.fail("A permission error should not wait"),
  }), (error) => error === denied);

  assert.equal(calls, 1);
});

test("does not retry without permission from the caller", async () => {
  let calls = 0;
  const failure = new Error("Request failed");

  await assert.rejects(retryRequest(() => {
    calls += 1;
    throw failure;
  }, {
    wait: () => assert.fail("Retries were not enabled"),
  }), (error) => error === failure);

  assert.equal(calls, 1);
});

test("stops at the attempt limit and returns the last error", async () => {
  let calls = 0;
  let waits = 0;
  const failures = [
    new Error("First failure"),
    new Error("Second failure"),
    new Error("Third failure"),
  ];

  await assert.rejects(retryRequest(() => {
    throw failures[calls++];
  }, {
    shouldRetry: () => true,
    wait: () => { waits += 1; },
  }), (error) => error === failures[2]);

  assert.equal(calls, 3);
  assert.equal(waits, 2);
});

test("one attempt never checks or waits for another retry", async () => {
  let calls = 0;
  const failure = new Error("Request failed");

  await assert.rejects(retryRequest(() => {
    calls += 1;
    throw failure;
  }, {
    maxAttempts: 1,
    shouldRetry: () => assert.fail("No attempts remain"),
    wait: () => assert.fail("No attempts remain"),
  }), (error) => error === failure);

  assert.equal(calls, 1);
});

test("caps retry delays at thirty seconds", async () => {
  let calls = 0;
  const delays = [];

  const result = await retryRequest(() => {
    calls += 1;
    if (calls < 4) throw new Error("Connection lost");
    return "loaded";
  }, {
    maxAttempts: 4,
    baseDelayMs: 20000,
    shouldRetry: () => true,
    wait: (ms) => delays.push(ms),
  });

  assert.equal(result, "loaded");
  assert.deepEqual(delays, [20000, 30000, 30000]);
});

test("rejects invalid arguments before making a request", async () => {
  let calls = 0;
  const invalidOptions = [
    [{ maxAttempts: 0 }, RangeError],
    [{ maxAttempts: 1.5 }, RangeError],
    [{ maxAttempts: 11 }, RangeError],
    [{ maxAttempts: NaN }, RangeError],
    [{ maxAttempts: "3" }, RangeError],
    [{ baseDelayMs: -1 }, RangeError],
    [{ baseDelayMs: Infinity }, RangeError],
    [{ baseDelayMs: 30001 }, RangeError],
    [{ baseDelayMs: "250" }, RangeError],
    [{ shouldRetry: false }, TypeError],
    [{ wait: null }, TypeError],
  ];

  for (const [options, errorType] of invalidOptions) {
    await assert.rejects(retryRequest(() => {
      calls += 1;
    }, options), errorType);
  }

  for (const request of [null, undefined, 42, {}]) {
    await assert.rejects(retryRequest(request), TypeError);
  }

  assert.equal(calls, 0);
});

test("keeps simultaneous requests independent", async () => {
  const calls = { first: 0, second: 0 };

  const load = (name) => retryRequest(async () => {
    calls[name] += 1;
    if (calls[name] === 1) throw new Error("Connection lost");
    return name;
  }, {
    shouldRetry: () => true,
    wait: async () => {},
  });

  const results = await Promise.all([load("first"), load("second")]);

  assert.deepEqual(results, ["first", "second"]);
  assert.deepEqual(calls, { first: 2, second: 2 });
});

test("uses the normal timer when no custom wait is supplied", async () => {
  let calls = 0;

  const result = await retryRequest(() => {
    calls += 1;
    if (calls === 1) throw new Error("Connection lost");
    return "loaded";
  }, {
    baseDelayMs: 0,
    shouldRetry: () => true,
  });

  assert.equal(result, "loaded");
  assert.equal(calls, 2);
});
