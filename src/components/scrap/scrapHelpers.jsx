import { Recycle, Trash2, Cpu } from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '@/lib/supabase';
import { resolveDefectiveSerial, formatDefectiveSerial } from '@/lib/scrapSerial';

export function filterOutboundItems(items, searchTerm, selectedProjectId) {
  const q = searchTerm.toLowerCase();
  const hasQuery = Boolean(searchTerm.trim());
  return items.filter((item) => {
    const matchesSearch =
      !hasQuery ||
      (item.checkout_items?.items?.name || '').toLowerCase().includes(q) ||
      resolveDefectiveSerial(item).toLowerCase().includes(q) ||
      (item.checkout_orders?.order_number || '').toLowerCase().includes(q) ||
      (item.checkout_orders?.borrower_name || '').toLowerCase().includes(q);
    const itemProjectId = item.destination_project_id || item.checkout_orders?.project_id;
    return matchesSearch && (selectedProjectId === 'all' || itemProjectId === selectedProjectId);
  });
}

export function filterInboundItems(items, searchTerm, selectedProjectId) {
  const q = searchTerm.toLowerCase();
  const hasQuery = Boolean(searchTerm.trim());
  return items.filter((item) => {
    const payload = item.caim_inbound_payload || {};
    const serialNo = payload.newSerialNo || payload.replacedNewSerialNo || payload.serialNo || resolveDefectiveSerial(item);
    const matchesSearch =
      !hasQuery ||
      (item.checkout_items?.items?.name || '').toLowerCase().includes(q) ||
      (item.caim_ticket_id || '').toLowerCase().includes(q) ||
      serialNo.toLowerCase().includes(q) ||
      (item.checkout_orders?.order_number || '').toLowerCase().includes(q);
    const itemProjectId = item.destination_project_id || item.checkout_orders?.project_id;
    return matchesSearch && (selectedProjectId === 'all' || itemProjectId === selectedProjectId);
  });
}

export function filterPendingItems(items, searchTerm, selectedProjectId) {
  const q = searchTerm.toLowerCase();
  const hasQuery = Boolean(searchTerm.trim());
  return items.filter((item) => {
    const matchesSearch =
      !hasQuery ||
      (item.checkout_items?.items?.name || '').toLowerCase().includes(q) ||
      resolveDefectiveSerial(item).toLowerCase().includes(q) ||
      (item.checkout_orders?.order_number || '').toLowerCase().includes(q) ||
      (item.checkout_orders?.borrower_name || '').toLowerCase().includes(q);
    const itemProjectId = item.destination_project_id || item.checkout_orders?.project_id;
    return matchesSearch && (selectedProjectId === 'all' || itemProjectId === selectedProjectId);
  });
}

export function filterDisposedItems(items, searchTerm, selectedProjectId, selectedMethod) {
  const q = searchTerm.toLowerCase();
  const hasQuery = Boolean(searchTerm.trim());
  return items.filter((item) => {
    const matchesSearch =
      !hasQuery ||
      (item.items?.name || '').toLowerCase().includes(q) ||
      (item.serial_number || '').toLowerCase().includes(q) ||
      (item.checkout_orders?.order_number || '').toLowerCase().includes(q) ||
      (item.checkout_orders?.borrower_name || '').toLowerCase().includes(q) ||
      (item.reason || '').toLowerCase().includes(q);
    return (
      matchesSearch &&
      (selectedProjectId === 'all' || item.project_id === selectedProjectId) &&
      (selectedMethod === 'all' || item.disposal_method === selectedMethod)
    );
  });
}

export function formatScrapDate(dateString, language) {
  if (!dateString) return '-';
  try {
    const date = new Date(dateString);
    return date.toLocaleDateString(language === 'th' ? 'th-TH' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return dateString;
  }
}

export function renderConditionBadge(condition) {
  switch (condition) {
    case 'consumed':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-slate-500/10 text-slate-700 dark:text-slate-300 border border-slate-500/20">
          ใช้งานทดแทน
        </span>
      );
    case 'needs_repair':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/20">
          ส่งซ่อม
        </span>
      );
    case 'damaged':
    default:
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20">
          ชำรุดเสียหาย
        </span>
      );
  }
}

export function renderDisposalBadge(method, t) {
  switch (method) {
    case 'parts_harvest':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
          <Recycle className="w-3 h-3" aria-hidden="true" />
          {t('scrap.disposalHarvest')}
        </span>
      );
    case 'electronic_waste':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20">
          <Cpu className="w-3 h-3" aria-hidden="true" />
          {t('scrap.disposalElectronic')}
        </span>
      );
    case 'recycle':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-blue-500/10 text-blue-700 dark:text-blue-400 border border-blue-500/20">
          <Recycle className="w-3 h-3" aria-hidden="true" />
          {t('scrap.disposalRecycle')}
        </span>
      );
    case 'dispose':
    default:
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/20">
          <Trash2 className="w-3 h-3" aria-hidden="true" />
          {t('scrap.disposalDispose')}
        </span>
      );
  }
}

export async function fetchScrapProjects() {
  try {
    const { data, error } = await supabase
      .from('projects')
      .select('id, name, project_code')
      .order('name');
    if (error) return { ok: false, data: [] };
    return { ok: true, data: data || [] };
  } catch (err) {
    console.warn('Fetch projects failed:', err);
    return { ok: false, data: [] };
  }
}

export async function fetchOutboundClaimsQuery() {
  try {
    const { data, error } = await supabase
      .from('checkout_return_logs')
      .select(`
        id,
        returned_at,
        returned_quantity,
        item_condition,
        damage_notes,
        repair_resolution_status,
        replaced_serial_number,
        returned_serial_number,
        caim_ticket_id,
        caim_sync_status,
        caim_sync_error,
        checkout_order_id,
        destination_project_id,
        destination_project:projects!destination_project_id (id, name, project_code),
        evidence_photo_url,
        checkout_orders (
          id,
          order_number,
          borrower_name,
          project_id,
          projects (id, name, project_code)
        ),
        checkout_items (
          id,
          serial_number,
          items (id, name, model, unit, sku, vendor)
        )
      `)
      .in('item_condition', ['consumed', 'damaged', 'needs_repair'])
      .eq('is_reverted', false)
      .eq('verification_status', 'confirmed')
      .is('caim_ticket_id', null)
      .neq('caim_sync_status', 'synced')
      .eq('repair_resolution_status', 'unresolved')
      .eq('caim_inbound_status', 'none')
      .order('returned_at', { ascending: false });

    if (error) throw error;
    return { ok: true, data: data || [] };
  } catch (err) {
    console.error('Fetch outbound claims failed:', err);
    return { ok: false, error: err };
  }
}

export async function fetchInboundCaimQuery() {
  try {
    const { data, error } = await supabase
      .from('checkout_return_logs')
      .select(`
        id,
        returned_at,
        returned_quantity,
        item_condition,
        damage_notes,
        repair_resolution_status,
        replaced_serial_number,
        returned_serial_number,
        caim_ticket_id,
        caim_ticket_url,
        caim_repair_result,
        caim_closed_at,
        caim_inbound_status,
        caim_inbound_payload,
        checkout_order_id,
        destination_project_id,
        destination_project:projects!destination_project_id (id, name, project_code),
        evidence_photo_url,
        checkout_orders (
          id,
          order_number,
          borrower_name,
          project_id,
          projects (id, name, project_code)
        ),
        checkout_items (
          id,
          serial_number,
          items (id, name, model, unit, sku)
        )
      `)
      .eq('is_reverted', false)
      .eq('caim_inbound_status', 'pending_confirmation')
      .order('caim_closed_at', { ascending: false, nullsFirst: false });

    if (error) throw error;
    return { ok: true, data: data || [] };
  } catch (err) {
    console.error('Fetch inbound caim items failed:', err);
    return { ok: false, error: err };
  }
}

export async function fetchPendingDamagedQuery() {
  try {
    const { data, error } = await supabase
      .from('checkout_return_logs')
      .select(`
        id,
        returned_at,
        returned_quantity,
        item_condition,
        damage_notes,
        repair_resolution_status,
        replaced_serial_number,
        returned_serial_number,
        destination_project_id,
        destination_project:projects!destination_project_id (id, name, project_code),
        evidence_photo_url,
        caim_ticket_id,
        checkout_order_id,
        checkout_orders (
          id,
          order_number,
          borrower_name,
          project_id,
          projects (id, name, project_code)
        ),
        checkout_items (
          id,
          serial_number,
          items (id, name, model, unit, sku)
        )
      `)
      .eq('is_reverted', false)
      .eq('verification_status', 'confirmed')
      .eq('repair_resolution_status', 'unresolved')
      .in('caim_inbound_status', ['internal_repair', 'retried_internal'])
      .order('returned_at', { ascending: false });

    if (error) throw error;
    return { ok: true, data: data || [] };
  } catch (err) {
    console.error('Fetch pending damaged returns failed:', err);
    return { ok: false, error: err };
  }
}

export async function fetchDisposedScrapQuery() {
  try {
    const { data, error } = await supabase
      .from('scrap_disposal_items')
      .select(`
        id,
        project_id,
        checkout_return_log_id,
        checkout_order_id,
        disposed_at,
        quantity,
        serial_number,
        reason,
        disposal_method,
        notes,
        closed_by,
        caim_ticket_id,
        is_reverted,
        items (id, name, model, unit, sku),
        projects (id, name, project_code),
        checkout_orders (id, order_number, borrower_name)
      `)
      .eq('is_reverted', false)
      .order('disposed_at', { ascending: false });

    if (error) throw error;
    return { ok: true, data: data || [] };
  } catch (err) {
    console.error('Fetch disposed scrap failed:', err);
    return { ok: false, error: err };
  }
}

export async function exportScrapTabToExcel({
  activeTab,
  filteredOutbound,
  filteredInbound,
  filteredPending,
  filteredDisposed,
  formatDate,
  t
}) {
  let targetData = [];
  let sheetName = 'Scrap_Export';

  if (activeTab === 'outbound_claim') {
    targetData = filteredOutbound.map((row, idx) => ({
      '#': idx + 1,
      [t('scrap.orderNumber')]: row.checkout_orders?.order_number || '-',
      [t('scrap.borrower')]: row.checkout_orders?.borrower_name || '-',
      [t('scrap.itemName')]: row.checkout_items?.items?.name || '-',
      [t('scrap.serialNumber')]: formatDefectiveSerial(row),
      [t('scrap.condition')]: row.item_condition || '-',
      [t('scrap.quantity')]: `${row.returned_quantity} ${row.checkout_items?.items?.unit || ''}`.trim(),
      [t('scrap.project')]: row.checkout_orders?.projects?.name || '-',
      [t('scrap.damagedDate')]: formatDate(row.returned_at),
      [t('scrap.damageNotes')]: row.damage_notes || '-'
    }));
    sheetName = 'Pending_CAIM_Claims';
  } else if (activeTab === 'inbound_caim') {
    targetData = filteredInbound.map((row, idx) => ({
      '#': idx + 1,
      [t('scrap.caimTicket')]: row.caim_ticket_id || '-',
      [t('scrap.orderNumber')]: row.checkout_orders?.order_number || '-',
      [t('scrap.itemName')]: row.checkout_items?.items?.name || '-',
      [t('scrap.serialNumber')]: row.caim_inbound_payload?.newSerialNo || row.caim_inbound_payload?.replacedNewSerialNo || row.caim_inbound_payload?.serialNo || formatDefectiveSerial(row),
      [t('scrap.caimResult')]: row.caim_repair_result || '-',
      [t('scrap.project')]: row.checkout_orders?.projects?.name || '-',
      [t('scrap.disposedDate')]: formatDate(row.caim_closed_at),
      [t('scrap.damageNotes')]: row.caim_inbound_payload?.notes || '-'
    }));
    sheetName = 'CAIM_Inbound_Confirmations';
  } else if (activeTab === 'pending') {
    targetData = filteredPending.map((row, idx) => ({
      '#': idx + 1,
      [t('scrap.orderNumber')]: row.checkout_orders?.order_number || '-',
      [t('scrap.borrower')]: row.checkout_orders?.borrower_name || '-',
      [t('scrap.itemName')]: row.checkout_items?.items?.name || '-',
      [t('scrap.serialNumber')]: formatDefectiveSerial(row),
      [t('scrap.quantity')]: `${row.returned_quantity} ${row.checkout_items?.items?.unit || ''}`.trim(),
      [t('scrap.project')]: row.checkout_orders?.projects?.name || '-',
      [t('scrap.damagedDate')]: formatDate(row.returned_at),
      [t('scrap.damageNotes')]: row.damage_notes || '-'
    }));
    sheetName = 'Pending_Inhouse_Repairs';
  } else {
    targetData = filteredDisposed.map((row, idx) => ({
      '#': idx + 1,
      [t('scrap.disposedDate')]: formatDate(row.disposed_at),
      [t('scrap.itemName')]: row.items?.name || '-',
      [t('scrap.serialNumber')]: row.serial_number || '-',
      [t('scrap.quantity')]: `${row.quantity} ${row.items?.unit || ''}`.trim(),
      [t('scrap.project')]: row.projects?.name || '-',
      [t('scrap.disposalMethod')]: row.disposal_method || '-',
      [t('scrap.orderNumber')]: row.checkout_orders?.order_number || '-',
      [t('scrap.caimTicket')]: row.caim_ticket_id || '-',
      [t('scrap.damageNotes')]: row.reason || row.notes || '-',
      [t('scrap.disposedBy')]: row.closed_by || '-'
    }));
    sheetName = 'Scrap_Register';
  }

  if (!targetData || targetData.length === 0) {
    toast.error(t('common.noDataToExport', 'No data to export'));
    return;
  }

  const { utils, writeFile } = await import('xlsx');
  const worksheet = utils.json_to_sheet(targetData);
  const workbook = utils.book_new();
  utils.book_append_sheet(workbook, worksheet, sheetName);

  const fileName = `StockFlow_${sheetName}_${new Date().toISOString().slice(0, 10)}.xlsx`;
  writeFile(workbook, fileName);
  toast.success(t('common.exportSuccess', 'Exported successfully'));
}
