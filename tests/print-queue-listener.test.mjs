import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { startPrintQueueListener } from '../listeners/printQueueListener.js';

function createMocks(upsertImpl = async () => ({})) {
  const calls = {
    complete: [],
    abandon: [],
    upsert: [],
    subscribeOptions: null,
  };

  let registeredHandler = null;
  const container = {
    items: {
      async upsert(doc) {
        calls.upsert.push(doc);
        return upsertImpl(doc);
      },
    },
  };

  const receiver = {
    subscribe(handlers, options) {
      registeredHandler = handlers.processMessage;
      calls.subscribeOptions = options;
    },
    async completeMessage(msg) {
      calls.complete.push(msg);
    },
    async abandonMessage(msg) {
      calls.abandon.push(msg);
    },
    async close() {},
  };

  startPrintQueueListener(container, receiver);
  return { calls, processMessage: (msg) => registeredHandler(msg) };
}

describe('Queue-Service printQueueListener explicit settlement', () => {
  it('subscribes with autoCompleteMessages: false', () => {
    const { calls } = createMocks();
    assert.deepEqual(calls.subscribeOptions, { autoCompleteMessages: false });
  });

  it('completes message after successful upsert', async () => {
    const { calls, processMessage } = createMocks();
    const msg = {
      body: {
        event: 'file_uploaded',
        fileId: 'test.gcode',
        originalFileName: 'test.gcode',
        userId: 'user-1',
        userEmail: 'user@example.com',
      },
    };

    await processMessage(msg);

    assert.equal(calls.upsert.length, 1);
    assert.equal(calls.upsert[0].fileId, 'test.gcode');
    assert.deepEqual(calls.complete, [msg]);
    assert.deepEqual(calls.abandon, []);
  });

  it('abandons message without completing when upsert fails', async () => {
    const { calls, processMessage } = createMocks(async () => {
      throw new Error('cosmos unavailable');
    });
    const msg = {
      body: {
        event: 'file_uploaded',
        fileId: 'fail.gcode',
        userId: 'user-1',
        userEmail: 'user@example.com',
      },
    };

    await processMessage(msg);

    assert.equal(calls.upsert.length, 1);
    assert.deepEqual(calls.complete, []);
    assert.deepEqual(calls.abandon, [msg]);
  });

  it('abandons message without completing on invalid JSON string', async () => {
    const { calls, processMessage } = createMocks();
    const msg = { body: '{invalid json' };

    await processMessage(msg);

    assert.equal(calls.upsert.length, 0);
    assert.deepEqual(calls.complete, []);
    assert.deepEqual(calls.abandon, [msg]);
  });

  it('completes ignored events without upserting', async () => {
    const { calls, processMessage } = createMocks();
    const msg = { body: { event: 'other_event' } };

    await processMessage(msg);

    assert.equal(calls.upsert.length, 0);
    assert.deepEqual(calls.complete, [msg]);
    assert.deepEqual(calls.abandon, []);
  });
});
