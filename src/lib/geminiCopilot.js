import { supabase } from './supabase.js';

const LEGACY_LOCAL_STORAGE_KEY = 'stockflow_gemini_api_key';
const COPILOT_API_ENDPOINT = '/api/gemini-copilot';

/**
 * Purge any legacy browser-stored Gemini API key so secrets never persist in localStorage.
 */
function purgeLegacyBrowserKey() {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(LEGACY_LOCAL_STORAGE_KEY);
    }
  } catch {
    // Ignore in restricted storage environments
  }
}

/**
 * Client-side API key access is intentionally disabled.
 * All Gemini requests are proxied through /api/gemini-copilot using server-side credentials.
 */
export function getGeminiApiKey() {
  purgeLegacyBrowserKey();
  return '';
}

/**
 * Return server-managed Gemini integration metadata without exposing any client secret.
 */
export function getGeminiApiKeyDetails() {
  purgeLegacyBrowserKey();
  return {
    hasKey: false,
    source: 'server',
    managedByServer: true,
    endpoint: COPILOT_API_ENDPOINT,
    activeKey: '',
    localKey: '',
    hasEnvKey: false
  };
}

/**
 * Browser-side API key storage is disabled for security; always purges any legacy key.
 */
export function saveGeminiApiKey() {
  purgeLegacyBrowserKey();
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent('stockflow:gemini-key-updated', {
      detail: { hasKey: false, mode: 'server' }
    }));
  }
  return false;
}

/**
 * Gather live summary of inventory for Gemini context grounding
 */
export async function fetchLiveInventoryContext() {
  try {
    const [
      { data: projects },
      { data: items },
      { data: balances },
      { data: recentWithdrawals }
    ] = await Promise.all([
      supabase.from('projects').select('id, name, project_code, location').eq('status', 'active'),
      supabase.from('items').select('id, name, sku, model, unit, category_id').limit(200),
      supabase.from('stock_balance').select('project_id, item_id, balance'),
      supabase.from('withdrawal_orders')
        .select('id, work_order_no, project_id, status, requested_at, profiles:requested_by(full_name), projects(name)')
        .order('requested_at', { ascending: false })
        .limit(8)
    ]);

    const projectMap = new Map((projects || []).map(p => [p.id, p]));
    const itemMap = new Map((items || []).map(i => [i.id, i]));

    const enrichedBalances = (balances || []).map(b => {
      const itm = itemMap.get(b.item_id);
      const prj = projectMap.get(b.project_id);
      return {
        itemId: b.item_id,
        projectId: b.project_id,
        name: itm?.name || 'Unknown Item',
        sku: itm?.sku || '',
        unit: itm?.unit || 'ชิ้น',
        warehouseName: prj?.location ? `${prj.name} (${prj.location})` : (prj?.name || 'Unknown Warehouse'),
        balance: Number(b.balance) || 0
      };
    });

    const lowStockItems = enrichedBalances
      .filter(b => b.balance <= 5)
      .sort((a, b) => a.balance - b.balance)
      .slice(0, 15);

    const topStockItems = [...enrichedBalances]
      .sort((a, b) => b.balance - a.balance)
      .slice(0, 10);

    const recentActivities = (recentWithdrawals || []).map(w => ({
      type: 'Withdrawal',
      orderNumber: w.work_order_no || w.id?.slice(0, 8) || '-',
      projectName: w.projects?.name || '-',
      requester: w.profiles?.full_name || '-',
      status: w.status || '-',
      date: w.requested_at
    }));

    return {
      projects: (projects || []).map(p => ({
        id: p.id,
        name: p.name,
        code: p.project_code,
        location: p.location
      })),
      totalItems: items?.length || 0,
      lowStockItems,
      topStockItems,
      recentActivities
    };
  } catch (err) {
    console.warn('[Gemini Copilot] Failed to fetch full inventory context:', err);
    return null;
  }
}

/**
 * Ask StockFlow Copilot exclusively via the server-side /api/gemini-copilot proxy.
 */
export async function askStockFlowCopilot({ query, conversationHistory = [] }) {
  if (!query || typeof query !== 'string' || !query.trim()) {
    throw new Error('กรุณาระบุข้อความคำถาม');
  }

  purgeLegacyBrowserKey();
  const clientContext = await fetchLiveInventoryContext();

  try {
    const { data: { session } } = await supabase.auth.getSession();
    const headers = { 'Content-Type': 'application/json' };
    if (session?.access_token) {
      headers.Authorization = `Bearer ${session.access_token}`;
    }

    const res = await fetch(COPILOT_API_ENDPOINT, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        query,
        conversationHistory,
        clientContext
      }),
      signal: AbortSignal.timeout(30000)
    });

    const data = await res.json().catch(() => null);

    if (res.ok && data?.success && data?.answer) {
      return {
        answer: data.answer,
        source: 'serverless',
        model: data.model || 'gemini-3.5-flash-lite'
      };
    }

    if (data?.needsKey) {
      return {
        needsKey: true,
        answer: 'ยังไม่ได้กำหนดค่า **GEMINI_API_KEY** บนเซิร์ฟเวอร์ (Vercel Environment Variables)\n\nกรุณากำหนดค่า `GEMINI_API_KEY` ใน Server Environment Variables ของโครงการแล้วลองใหม่อีกครั้ง'
      };
    }

    if (res.status === 404 || res.status === 405) {
      throw new Error('ไม่พบบริการ StockFlow Copilot API (/api/gemini-copilot) ในสภาพแวดล้อมนี้');
    }
    if (res.status === 503) {
      throw new Error(data?.message || 'ขณะนี้โมเดล Gemini มีผู้ใช้งานหนาแน่นชั่วคราว (503) กรุณารอสักครู่แล้วลองใหม่อีกครั้ง');
    }
    if (res.status === 429) {
      throw new Error(data?.message || 'เกินโควตาคำขอชั่วคราวของ Gemini API (429) กรุณารอสักครู่แล้วลองใหม่อีกครั้ง');
    }

    throw new Error(data?.message || `ไม่สามารถรับคำตอบจาก StockFlow Copilot ได้ (HTTP ${res.status})`);
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw new Error('การเชื่อมต่อ StockFlow Copilot ใช้เวลานานเกินกำหนด (Timeout) กรุณาลองใหม่อีกครั้ง', { cause: err });
    }
    console.error('[Gemini Copilot API Error]', err);
    throw new Error(err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อกับ StockFlow Copilot', { cause: err });
  }
}
