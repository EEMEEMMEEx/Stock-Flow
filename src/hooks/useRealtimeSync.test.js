import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeRealtimeTables,
  createRealtimeSyncController,
} from './useRealtimeSync.js';

function createMockSupabase() {
  const handlers = [];
  const removedChannels = [];
  let subscribedName = null;
  let statusCallback = null;

  const channelObj = {
    on(type, config, cb) {
      handlers.push({ type, config, cb });
      return channelObj;
    },
    subscribe(cb) {
      statusCallback = cb;
      if (typeof cb === 'function') cb('SUBSCRIBED');
      return channelObj;
    },
  };

  const client = {
    channel(name) {
      subscribedName = name;
      return channelObj;
    },
    removeChannel(ch) {
      removedChannels.push(ch);
    },
  };

  return {
    client,
    handlers,
    removedChannels,
    getSubscribedName: () => subscribedName,
    emitStatus: (status) => statusCallback?.(status),
  };
}

function createMockDocument(initialState = 'visible') {
  const listeners = new Map();
  return {
    visibilityState: initialState,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type) {
      for (const fn of listeners.get(type) || []) fn();
    },
    listenerCount(type) {
      return listeners.get(type)?.size || 0;
    },
  };
}

test('normalizeRealtimeTables supports string names, object descriptors, and skips invalid entries', () => {
  const normalized = normalizeRealtimeTables([
    'projects',
    '  items  ',
    { table: 'profiles', event: 'UPDATE', filter: 'id=eq.123' },
    '',
    null,
    {},
  ]);

  assert.deepEqual(normalized, [
    { event: '*', schema: 'public', table: 'projects' },
    { event: '*', schema: 'public', table: 'items' },
    { event: 'UPDATE', schema: 'public', table: 'profiles', filter: 'id=eq.123' },
  ]);
});

test('createRealtimeSyncController coalesces burst realtime events into a single debounced callback', async () => {
  const mock = createMockSupabase();
  const doc = createMockDocument();
  let calls = 0;
  let lastPayload = null;
  const statuses = [];

  const controller = createRealtimeSyncController({
    channelName: 'test-sync-channel',
    tables: ['projects', 'items'],
    debounceMs: 30,
    client: mock.client,
    doc,
    onSync: (meta) => {
      calls += 1;
      lastPayload = meta;
    },
    onStatusChange: (status) => statuses.push(status),
  });

  assert.equal(mock.getSubscribedName(), 'test-sync-channel');
  assert.equal(mock.handlers.length, 2);
  assert.deepEqual(statuses, ['SUBSCRIBED']);

  // Burst 4 events across both tables within debounce window
  mock.handlers[0].cb({ seq: 1 });
  mock.handlers[1].cb({ seq: 2 });
  mock.handlers[0].cb({ seq: 3 });
  mock.handlers[1].cb({ seq: 4 });

  assert.equal(calls, 0);
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(calls, 1);
  assert.deepEqual(lastPayload, { source: 'realtime', payload: { seq: 4 } });

  controller.dispose();
  assert.equal(mock.removedChannels.length, 1);
  assert.equal(doc.listenerCount('visibilitychange'), 0);
});

test('dispose cancels pending debounced callback so unmounted consumers never fire', async () => {
  const mock = createMockSupabase();
  const doc = createMockDocument();
  let calls = 0;

  const controller = createRealtimeSyncController({
    channelName: 'cancel-timer-channel',
    tables: ['stock_transactions'],
    debounceMs: 40,
    client: mock.client,
    doc,
    onSync: () => {
      calls += 1;
    },
  });

  mock.handlers[0].cb({ eventType: 'INSERT' });
  controller.dispose();

  await new Promise((resolve) => setTimeout(resolve, 70));
  assert.equal(calls, 0);
  assert.equal(mock.removedChannels.length, 1);
});

test('visibilitychange sync triggers only when visible and respects visibilityThrottleMs', () => {
  const mock = createMockSupabase();
  const doc = createMockDocument('hidden');
  let clock = 10_000;
  const events = [];

  const controller = createRealtimeSyncController({
    channelName: 'visibility-channel',
    tables: ['withdrawal_orders'],
    visibilityThrottleMs: 5000,
    client: mock.client,
    doc,
    now: () => clock,
    onSync: (meta) => events.push(meta.source),
  });

  // Hidden tab must not trigger
  doc.dispatch('visibilitychange');
  assert.deepEqual(events, []);

  // Returning to visible triggers sync
  doc.visibilityState = 'visible';
  doc.dispatch('visibilitychange');
  assert.deepEqual(events, ['visibility']);

  // Immediate second trigger inside throttle window is ignored
  clock += 2000;
  doc.dispatch('visibilitychange');
  assert.deepEqual(events, ['visibility']);

  // After throttle window expires, sync fires again
  clock += 3500;
  doc.dispatch('visibilitychange');
  assert.deepEqual(events, ['visibility', 'visibility']);

  controller.dispose();
});

test('enabled=false skips channel creation and event listener registration', () => {
  const mock = createMockSupabase();
  const doc = createMockDocument();

  const controller = createRealtimeSyncController({
    channelName: 'disabled-channel',
    tables: ['projects'],
    enabled: false,
    client: mock.client,
    doc,
    onSync: () => {
      throw new Error('Should never run when disabled');
    },
  });

  assert.equal(mock.getSubscribedName(), null);
  assert.equal(mock.handlers.length, 0);
  assert.equal(doc.listenerCount('visibilitychange'), 0);
  controller.dispose();
});
