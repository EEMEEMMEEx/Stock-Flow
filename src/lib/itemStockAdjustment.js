export async function executeItemStockAdjustment(
  supabaseClient,
  { itemId, projectId, newQuantity, reason, actorId = null } = {}
) {
  if (!supabaseClient || typeof supabaseClient.rpc !== 'function') {
    throw new Error('Supabase client with rpc() is required.');
  }
  if (!itemId) {
    throw new Error('Item ID is required.');
  }
  if (!projectId) {
    throw new Error('Project ID is required.');
  }

  const parsedQty = Number(newQuantity);
  if (!Number.isInteger(parsedQty) || parsedQty < 0) {
    throw new Error('New quantity must be a non-negative integer.');
  }

  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (!trimmedReason) {
    throw new Error('Adjustment reason is required.');
  }

  const { data, error } = await supabaseClient.rpc('adjust_item_current_stock', {
    p_item_id: itemId,
    p_project_id: projectId,
    p_new_quantity: parsedQty,
    p_reason: trimmedReason,
    p_actor_id: actorId || null
  });

  if (error) {
    throw error;
  }

  if (!data || data.success === false) {
    throw new Error(data?.message || 'Stock adjustment RPC did not return a success payload.');
  }

  return data;
}
