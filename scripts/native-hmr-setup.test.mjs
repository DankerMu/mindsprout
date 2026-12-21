import assert from 'node:assert/strict';
import test from 'node:test';
import * as nativeSupport from './native-hmr-support.mjs';

function registrationContext({
  registerStatus = 201,
  sessionStatus = 200,
  getStatuses = [],
  wrongUser = false,
  failureAt,
} = {}) {
  const calls = [];
  let registered;
  let gets = 0;
  const unread = () => assert.fail('Response credentials must not be inspected');
  const fail = () => {
    throw new Error(
      'native-probe-only mindsprout_session=synthetic-token-marker Set-Cookie private-body-marker',
    );
  };
  const context = {
    newPage: () => assert.fail('Sign-in must not open a page'),
    request: {
      async post(...args) {
        assert.equal(this, context.request);
        calls.push(['post', ...args]);
        if (failureAt === 'post') fail();
        registered = args[1].data.username;
        return { status: () => registerStatus, json: unread, headers: unread, body: unread };
      },
      async get(...args) {
        assert.equal(this, context.request);
        calls.push(['get', ...args]);
        if (failureAt === 'get') fail();
        const status = getStatuses[gets++] ?? sessionStatus;
        return {
          status: () => status,
          json: async () => {
            assert.equal(status, 200, 'A refused session body must not be read');
            if (failureAt === 'json') fail();
            return {
              username: wrongUser ? 'private-response-marker' : registered,
              token: 'private-token-marker',
            };
          },
          headers: unread,
          body: unread,
        };
      },
    },
  };
  return { context, calls };
}

test('native sign-in registers a fresh user and proves its session in the same context', async () => {
  const fixture = registrationContext();
  const first = await nativeSupport.registerNativeProbeUser(
    fixture.context,
    'http://localhost:3000',
  );
  assert.match(
    first,
    /^native-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  assert.equal(first.length, 43);
  assert.deepEqual(fixture.calls, [
    [
      'post',
      'http://localhost:3000/api/auth/register',
      { data: { username: first, password: 'native-probe-only' } },
    ],
    ['get', 'http://localhost:3000/api/auth/session'],
  ]);
  const second = await nativeSupport.registerNativeProbeUser(
    fixture.context,
    'http://localhost:3000',
  );
  assert.notEqual(second, first);
  assert.equal(fixture.calls.length, 4);
  assert.equal(fixture.calls[2][2].data.username, second);
});

for (const refusal of [
  { registerStatus: 200, message: 'Native probe registration must return 201', calls: 1 },
  { registerStatus: 409, message: 'Native probe registration must return 201', calls: 1 },
  { sessionStatus: 401, message: 'Native probe session must return 200', calls: 2 },
  { sessionStatus: 500, message: 'Native probe session must return 200', calls: 2 },
  { wrongUser: true, message: 'Native probe session username must match registration', calls: 2 },
]) {
  test(`native sign-in refuses ${JSON.stringify(refusal)} without leaking credentials`, async () => {
    const fixture = registrationContext(refusal);
    await assert.rejects(
      async () => nativeSupport.registerNativeProbeUser(fixture.context, 'http://localhost:3000'),
      (error) => {
        assert.equal(error.message, refusal.message);
        assert.equal(error.cause, undefined);
        assert.doesNotMatch(
          String(error),
          /native-probe-only|private-response-marker|private-token-marker|set-cookie/i,
        );
        return true;
      },
    );
    assert.equal(fixture.calls.length, refusal.calls);
  });
}

for (const [failureAt, message, expectedCalls] of [
  ['post', 'Native probe registration request failed', 1],
  ['get', 'Native probe session request failed', 2],
  ['json', 'Native probe session payload must be valid JSON', 2],
]) {
  test(`native sign-in redacts unexpected ${failureAt} failures from all error evidence`, async () => {
    const fixture = registrationContext({ failureAt });
    await assert.rejects(
      () => nativeSupport.registerNativeProbeUser(fixture.context, 'http://localhost:3000'),
      (error) => {
        assert.equal(error.message, message);
        assert.equal(error.cause, undefined);
        for (const evidence of [error.message, String(error), error.stack]) {
          assert.doesNotMatch(
            evidence,
            /native-probe-only|mindsprout_session|synthetic-token-marker|set-cookie|private-body-marker/i,
          );
        }
        return true;
      },
    );
    assert.equal(fixture.calls.length, expectedCalls);
  });
}

const warmOrigin = 'http://localhost:3000';
const warmOptions = { maxRedirects: 0, timeout: 30000 };
const warmCalls = (count) =>
  ['/', '/maps/warmup'].slice(0, count).map((route) => ['get', warmOrigin + route, warmOptions]);
const assertWarmRefusal = (message) => (error) => {
  assert.equal(error.message, message);
  assert.equal(error.cause, undefined);
  for (const evidence of [error.message, String(error), error.stack]) {
    assert.doesNotMatch(
      evidence,
      /native-probe-only|mindsprout_session|synthetic-token-marker|set-cookie|private-body-marker/i,
    );
  }
  return true;
};

test('native setup warm-up requests / then /maps/warmup unredirected and records each', async () => {
  const fixture = registrationContext();
  const records = await nativeSupport.warmSetupRoutes(fixture.context, warmOrigin);
  assert.deepEqual(fixture.calls, warmCalls(2));
  assert.deepEqual(
    records.map(({ path: route, status }) => [route, status]),
    [
      ['/', 200],
      ['/maps/warmup', 200],
    ],
  );
  for (const { elapsedMs } of records) {
    assert.ok(Number.isInteger(elapsedMs) && elapsedMs >= 0, `elapsedMs ${elapsedMs}`);
  }
  assert.deepEqual(Object.keys(records[0]), ['path', 'status', 'elapsedMs']);
});

for (const [getStatuses, message, calls] of [
  [[307], 'Native setup warm-up GET / must return 200, received 307', 1],
  [[500], 'Native setup warm-up GET / must return 200, received 500', 1],
  [[200, 307], 'Native setup warm-up GET /maps/warmup must return 200, received 307', 2],
  [[200, 500], 'Native setup warm-up GET /maps/warmup must return 200, received 500', 2],
]) {
  test(`native setup warm-up refuses ${JSON.stringify(getStatuses)} naming path and status`, async () => {
    const fixture = registrationContext({ getStatuses });
    await assert.rejects(
      () => nativeSupport.warmSetupRoutes(fixture.context, warmOrigin),
      assertWarmRefusal(message),
    );
    assert.deepEqual(fixture.calls, warmCalls(calls));
  });
}

test('native setup warm-up redacts a thrown request behind a fixed message', async () => {
  const fixture = registrationContext({ failureAt: 'get' });
  await assert.rejects(
    () => nativeSupport.warmSetupRoutes(fixture.context, warmOrigin),
    assertWarmRefusal('Native setup warm-up GET / request failed'),
  );
  assert.deepEqual(fixture.calls, warmCalls(1));
});
