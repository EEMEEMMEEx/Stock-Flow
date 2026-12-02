import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { executeItemStockAdjustment } from './itemStockAdjustment.js';

function createMockSupabase({ rpcResult }) {
  const rpcCalls = [];
  const fromCalls = [];
  return {
    rpcCalls,
    fromCalls,
    client: {
      async rpc(fnName, params) {
        rpcCalls.push({ fnName, params });
        return typeof rpcResult === 'function' ? rpcResult(fnName, params) : rpcResult;
      },
      from(table) {
        fromCalls.push(table);
        throw new Error(`Unexpected direct table write to ${table}`);
      }
    }
  };
}

describe('executeItemStockAdjustment', () => {
  it('calls adjust_item_current_stock RPC for stock decrease without direct table writes', async () => {
    const mock = createMockSupabase({
      rpcResult: {
        data: {
          success: true,
          changed: true,
          previous_quantity: 4,
          new_quantity: 2,
          difference: -2,
          message: 'Adjusted'
        },
        error: null
      }
    });

    const result = await executeItemStockAdjustment(mock.client, {
      itemId: 'item-1',
      projectId: 'proj-1',
      newQuantity: 2,
      reason: '  ปรับยอด  ',
      actorId: 'user-1'
    });

    assert.equal(result.success, true);
    assert.equal(result.difference, -2);
    assert.equal(mock.rpcCalls.length, 1);
    assert.deepEqual(mock.rpcCalls[0], {
      fnName: 'adjust_item_current_stock',
      params: {
        p_item_id: 'item-1',
        p_project_id: 'proj-1',
        p_new_quantity: 2,
        p_reason: 'ปรับยอด',
        p_actor_id: 'user-1'
      }
    });
    assert.deepEqual(mock.fromCalls, []);
  });

  it('rethrows RPC errors and never falls back to writing stock_transactions or stock_adjustment_logs', async () => {
    const rpcErr = Object.assign(new Error('column "order_number" does not exist'), {
      code: '42703'
    });
    const mock = createMockSupabase({
      rpcResult: { data: null, error: rpcErr }
    });

    await assert.rejects(
      () =>
        executeItemStockAdjustment(mock.client, {
          itemId: 'item-1',
          projectId: 'proj-1',
          newQuantity: 2,
          reason: 'ปรับยอด',
          actorId: 'user-1'
        }),
      (err) => err === rpcErr
    );

    assert.deepEqual(mock.fromCalls, []);
  });

  it('throws when RPC returns an unsuccessful or empty payload', async () => {
    const mockFalse = createMockSupabase({
      rpcResult: { data: { success: false, message: 'Integrity check failed' }, error: null }
    });
    await assert.rejects(
      () =>
        executeItemStockAdjustment(mockFalse.client, {
          itemId: 'item-1',
          projectId: 'proj-1',
          newQuantity: 5,
          reason: 'Count audit'
        }),
      /Integrity check failed/
    );

    const mockNull = createMockSupabase({
      rpcResult: { data: null, error: null }
    });
    await assert.rejects(
      () =>
        executeItemStockAdjustment(mockNull.client, {
          itemId: 'item-1',
          projectId: 'proj-1',
          newQuantity: 5,
          reason: 'Count audit'
        }),
      /did not return a success payload/
    );
  });

  it('validates required inputs before calling RPC', async () => {
    const mock = createMockSupabase({
      rpcResult: { data: { success: true }, error: null }
    });

    await assert.rejects(
      () =>
        executeItemStockAdjustment(mock.client, {
          itemId: 'item-1',
          projectId: 'proj-1',
          newQuantity: -1,
          reason: 'Invalid negative'
        }),
      /non-negative integer/
    );

    await assert.rejects(
      () =>
        executeItemStockAdjustment(mock.client, {
          itemId: 'item-1',
          projectId: 'proj-1',
          newQuantity: 2,
          reason: '   '
        }),
      /reason is required/i
    );

    assert.equal(mock.rpcCalls.length, 0);
  });
});
