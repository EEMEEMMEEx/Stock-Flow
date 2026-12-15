import { formatSerialsMultiline, parseSerialInput } from './stockInSerials.js';

export const parseCsvToRows = (csvText) => {
  if (typeof csvText !== 'string' || csvText.length === 0) return [];

  let cleanText = csvText.replace(/^[\uFEFF\uFFFE]/, '');
  const rows = [];
  let currentRow = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const char = cleanText[i];
    const nextChar = cleanText[i + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        currentField += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if ((char === '\r' || char === '\n') && !inQuotes) {
      if (char === '\r' && nextChar === '\n') {
        i++;
      }
      currentRow.push(currentField.trim());
      currentField = '';

      if (currentRow.some(cell => cell !== '')) {
        rows.push(currentRow);
      }
      currentRow = [];
    } else {
      currentField += char;
    }
  }

  if (currentField !== '' || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    if (currentRow.some(cell => cell !== '')) {
      rows.push(currentRow);
    }
  }

  return rows;
};

export const parseDopaStockRows = (rawRows) => {
  const rows = (Array.isArray(rawRows) ? rawRows : [])
    .map((row) => (Array.isArray(row) ? row.map((cell) => String(cell ?? '').trim()) : []))
    .filter((row) => row.some((cell) => cell !== ''));

  if (rows.length === 0) {
    return { items: [], detectedWarehouses: [], totalRows: 0 };
  }

  const cleanHeader = (h) => (h || '').toLowerCase().replace(/["'\s*]/g, '').trim();
  const isWarehouseColumnName = (cell) => {
    const lower = cleanHeader(cell);
    if (!lower) return false;
    const looksLikeWarehouse =
      lower.includes('คลัง') ||
      lower.includes('ตึก') ||
      lower.includes('อาคาร') ||
      lower.includes('warehouse') ||
      lower.includes('factory');
    return looksLikeWarehouse && !lower.includes('คงเหลือ') && !lower.includes('เบิก');
  };
  
  // 3. Scan for all distinct warehouse columns in file
  const warehouseColumnSet = new Set();
  for (const row of rows) {
    const isHeaderRow = row.some(cell => {
      const c = cleanHeader(cell);
      return c === 'ลำดับ' || c === 'รายการ' || c === 'partno.' || c === 'partno' || c === 'item_name' || c === 'itemname';
    });
    
    if (isHeaderRow) {
      row.forEach(cell => {
        if (isWarehouseColumnName(cell)) {
          warehouseColumnSet.add(cell.trim());
        }
      });
    }
  }
  
  const detectedWarehouses = Array.from(warehouseColumnSet);

  // 4. State-machine parsing across sections
  let currentHeaderIndices = null;
  let lastSeenParent = null;
  const parsedItems = [];

  const updateHeaderIndices = (headerRow) => {
    const hClean = headerRow.map(cleanHeader);
    return {
      noIdx: hClean.findIndex(h => h === 'no' || h === 'num' || h === 'number' || h.includes('ลำดับ')),
      partIdx: hClean.findIndex(h => h === 'part_number' || h === 'partnumber' || h === 'part' || h === 'pn' || h === 'part_no' || h === 'partno' || h === 'partno.'),
      typeIdx: hClean.findIndex(h => h === 'item_type' || h === 'itemtype' || h === 'type' || h.includes('ประเภท')),
      nameIdx: hClean.findIndex(h => h === 'item_name' || h === 'itemname' || h === 'name' || h === 'รายการ' || h === 'ชื่อวัสดุ' || h === 'ชื่อ'),
      modelIdx: hClean.findIndex(h => h === 'model' || h === 'brand' || h === 'รุ่น' || h === 'ยี่ห้อ' || h.includes('รุ่น/ยี่ห้อ') || h.includes('รุ่น')),
      qtyRemainingIdx: hClean.findIndex(h => h.includes('คงเหลือ') || h === 'remaining' || h === 'balance'),
      qtyGeneralIdx: hClean.findIndex(h => h === 'quantity' || h === 'qty' || h === 'amount' || h === 'count' || h === 'จำนวน'),
      issuedQtyIdx: hClean.findIndex(h => h.includes('เบิก') || h === 'issued' || h === 'withdrawn'),
      notesIdx: hClean.findIndex(h => h === 'remark' || h === 'remarks' || h === 'notes' || h === 'note' || h === 'หมายเหตุ'),
      serialIdx: hClean.findIndex(h => h === 'serial_number' || h === 'serialnumber' || h === 'serial' || h === 's/n' || h === 'sn' || h === 'serialno' || h === 'serialno.' || h.includes('serial') || h.includes('ซีเรียล')),
      skuIdx: hClean.findIndex(h => h === 'sku' || h.includes('รหัสวัสดุ') || h.includes('รหัส')),
      parentSkuIdx: hClean.findIndex(h => h === 'parent_sku' || h === 'parentsku' || h === 'parent_id'),
      warehouseMap: headerRow.reduce((acc, colName, idx) => {
        if (isWarehouseColumnName(colName)) {
          acc[colName.trim()] = idx;
        }
        return acc;
      }, {})
    };
  };

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.every(c => !c || c.trim() === '')) continue;

    // Check if this row is a header row
    const isHeaderRow = row.some(cell => {
      const c = cleanHeader(cell);
      return (c === 'ลำดับ' || c === 'no') && row.some(c2 => cleanHeader(c2) === 'รายการ' || cleanHeader(c2) === 'item_name' || cleanHeader(c2) === 'partno.' || cleanHeader(c2) === 'partno');
    });

    if (isHeaderRow) {
      currentHeaderIndices = updateHeaderIndices(row);
      continue;
    }

    if (!currentHeaderIndices) {
      currentHeaderIndices = {
        noIdx: 0,
        partIdx: 1,
        typeIdx: 2,
        nameIdx: 3,
        modelIdx: 4,
        qtyRemainingIdx: 8,
        qtyGeneralIdx: 6,
        issuedQtyIdx: 7,
        notesIdx: 9,
        serialIdx: -1,
        skuIdx: -1,
        parentSkuIdx: -1,
        warehouseMap: {}
      };
    }

    const {
      noIdx, partIdx, typeIdx, nameIdx, modelIdx,
      qtyRemainingIdx, qtyGeneralIdx, notesIdx, serialIdx, skuIdx, parentSkuIdx, warehouseMap
    } = currentHeaderIndices;

    const getCol = (idx) => {
      if (idx === -1 || idx === undefined || idx >= row.length) return '';
      return (row[idx] || '').toString().trim();
    };

    const rawNo = getCol(noIdx);
    const rawPart = getCol(partIdx);
    let rawType = getCol(typeIdx).toUpperCase();
    const rawSku = getCol(skuIdx);
    let rawParentSku = getCol(parentSkuIdx);
    let rawName = getCol(nameIdx);
    const rawModel = getCol(modelIdx);
    const rawNotes = getCol(notesIdx);
    const rawSerial = getCol(serialIdx);
    const parsedSerials = parseSerialInput(rawSerial === '-' ? '' : rawSerial);

    // Fallback if name is at another position
    if (!rawName) {
      if (getCol(3)) rawName = getCol(3);
      else if (getCol(0) && isNaN(parseInt(getCol(0)))) rawName = getCol(0);
      else if (getCol(1) && isNaN(parseInt(getCol(1)))) rawName = getCol(1);
    }

    if (!rawName) continue; // skip blank name rows

    // Detect Child from Name indentation (- ), explicit type, or missing seq under parent
    const isIndentedChild = rawName.startsWith('-') || rawName.startsWith('—') || rawName.includes('    -') || rawName.includes('   -');
    const isExplicitChild = rawType === 'CHILD';
    const isChild = isExplicitChild || (isIndentedChild && lastSeenParent) || (!rawNo && lastSeenParent && rawType !== 'PARENT');

    // Clean up Item Name (strip leading indentation dashes/spaces for clean DB record)
    const cleanedName = rawName.replace(/^[\s\-—•]+/, '').trim();

    // Determine Final Type
    const finalType = isChild ? 'CHILD' : 'PARENT';

    // Parse Quantities across columns
    const cleanNumber = (val) => {
      if (!val) return 0;
      const numStr = val.toString().replace(/,/g, '').trim();
      const p = parseFloat(numStr);
      return isNaN(p) ? 0 : p;
    };

    const warehouseValues = {};
    Object.keys(warehouseMap).forEach(whName => {
      const colIdx = warehouseMap[whName];
      const val = cleanNumber(getCol(colIdx));
      warehouseValues[whName] = val;
    });

    let qtyVal = 0;
    if (qtyRemainingIdx !== -1 && getCol(qtyRemainingIdx)) {
      qtyVal = cleanNumber(getCol(qtyRemainingIdx));
    } else if (qtyGeneralIdx !== -1 && getCol(qtyGeneralIdx)) {
      qtyVal = cleanNumber(getCol(qtyGeneralIdx));
    } else {
      const whVals = Object.values(warehouseValues);
      if (whVals.length > 0) {
        qtyVal = whVals.reduce((sum, v) => sum + v, 0);
      }
    }

    const validQty = qtyVal > 0 ? Math.round(qtyVal) : 1;

    // Generate deterministic internal SKU if none provided
    const generatedSku = rawSku || rawPart || (cleanedName ? `SKU-${Math.abs(cleanedName.split('').reduce((a, b) => ((a << 5) - a) + b.charCodeAt(0), 0)).toString(36).toUpperCase().slice(0, 8)}` : '');

    let effectiveParentSku = '';
    if (finalType === 'CHILD') {
      if (rawParentSku) {
        effectiveParentSku = rawParentSku;
      } else if (lastSeenParent) {
        effectiveParentSku = lastSeenParent.sku || lastSeenParent.part_number || lastSeenParent.name;
      }
    }

    const itemObj = {
      tempId: Date.now() + Math.random() + i,
      no: rawNo ? parseInt(rawNo, 10) || null : (finalType === 'PARENT' ? parsedItems.filter(x => x.item_type === 'PARENT').length + 1 : null),
      item_type: finalType,
      sku: generatedSku,
      parent_sku: effectiveParentSku,
      name: cleanedName || rawName,
      raw_name: rawName,
      model: rawModel === '-' ? '' : (rawModel || ''),
      quantity: validQty,
      original_qty: validQty,
      warehouse_quantities: warehouseValues,
      serial_numbers: parsedSerials.serials,
      serial_number: formatSerialsMultiline(parsedSerials.serials),
      part_number: rawPart || '',
      notes: rawNotes || ''
    };

    if (finalType === 'PARENT') {
      lastSeenParent = itemObj;
    }

    parsedItems.push(itemObj);
  }

  return {
    items: parsedItems,
    detectedWarehouses,
    totalRows: parsedItems.length
  };
};

export const parseDopaStockCsv = (csvText) => {
  return parseDopaStockRows(parseCsvToRows(csvText));
};

const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const GENERIC_WAREHOUSE_PREFIX_RE = /^(?:คลัง|ตึก|อาคาร|warehouse)\s*/i;

const stripLeadingProjectCodePrefix = (value, projectCode = '') => {
  let text = String(value ?? '').trim();
  if (!text) return '';

  // Drop bracketed code prefix such as "[20317-9999, 25310-9999] คลัง EMS".
  text = text.replace(/^\[[^\]]*\]\s*/, '');

  const code = String(projectCode ?? '').trim();
  if (code) {
    const codePattern = escapeRegExp(code).replace(/\s+/g, '\\s+');
    text = text.replace(
      new RegExp(`^${codePattern}(?=$|[\\s—–\\-|:])\\s*(?:[—–\\-|:]\\s*)?`, 'i'),
      ''
    );
  }

  // Drop a generic leading project-code prefix such as "20317-9999, 25310-9999 — ".
  text = text.replace(/^[0-9A-Za-z][0-9A-Za-z,\s-]*\d[A-Za-z0-9,\s-]*\s*[—–|]\s*/, '');
  return text;
};

export const normalizeWarehouseLabel = (value, projectCode = '') => {
  const stripped = stripLeadingProjectCodePrefix(value, projectCode);
  return stripped
    .replace(/โรงงาน/g, 'factory')
    .replace(/อีเอ็มเอส/g, 'ems')
    .replace(/ฟอร์ท/g, 'forth')
    .replace(/\bfactory\s*c\b/gi, 'factory c')
    .replace(/\bforth\s*3\b/gi, 'forth ชั้น 3')
    .replace(/\bpawn(?:shop)?\b/gi, 'โรงรับจำนำ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
};

const stripGenericWarehousePrefix = (normalizedLabel) =>
  normalizedLabel.replace(GENERIC_WAREHOUSE_PREFIX_RE, '').trim();

const containsAtLabelBoundary = (longer, shorter) => {
  if (!shorter || !longer) return false;
  if (longer === shorter) return true;
  const checkStart = /^[a-z0-9]/i.test(shorter);
  const checkEnd = /[a-z0-9]$/i.test(shorter);
  let fromIndex = 0;
  while (fromIndex <= longer.length - shorter.length) {
    const index = longer.indexOf(shorter, fromIndex);
    if (index === -1) return false;
    const before = index > 0 ? longer[index - 1] : '';
    const after = index + shorter.length < longer.length ? longer[index + shorter.length] : '';
    const startOk = !checkStart || !before || !/[a-z0-9]/i.test(before);
    const endOk = !checkEnd || !after || !/[a-z0-9]/i.test(after);
    if (startOk && endOk) return true;
    fromIndex = index + 1;
  }
  return false;
};

const isPartialWarehouseMatch = (warehouseLabel, locationLabel, projectCode = '') => {
  const warehouseNorm = normalizeWarehouseLabel(warehouseLabel, projectCode);
  const locationNorm = normalizeWarehouseLabel(locationLabel, projectCode);
  if (!warehouseNorm || !locationNorm || warehouseNorm === locationNorm) return false;

  const warehouseCore = stripGenericWarehousePrefix(warehouseNorm);
  const locationCore = stripGenericWarehousePrefix(locationNorm);
  if (!warehouseCore || !locationCore) return false;
  if (warehouseCore === locationCore) return true;

  const shorter = warehouseCore.length <= locationCore.length ? warehouseCore : locationCore;
  const longer = shorter === warehouseCore ? locationCore : warehouseCore;
  if (shorter.length < 2) return false;
  // Base-name containment must not map "EMS" to a different branch such as
  // "คลัง EMS 2", "คลัง EMS SAP", or "คลัง EMS (SAP)". Only a qualifier in
  // parentheses may supply the shorter value, e.g. "โรงรับจำนำ" in "Forth (โรงรับจำนำ)".
  if (!/[()]/.test(longer)) return false;
  const base = longer.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
  if (!base || containsAtLabelBoundary(base, shorter)) return false;
  return containsAtLabelBoundary(longer, shorter);
};

/**
 * Resolves one CSV warehouse column to the best project location using strict priority:
 * 1) exact location name, 2) normalized label (trim/case/whitespace/project-code prefix),
 * 3) partial match (ignoring generic warehouse prefixes / safe containment).
 * Returns null instead of guessing a different branch such as "คลัง EMS (SAP)" for "คลัง EMS".
 */
export const matchWarehouseToProject = (warehouseName, projects = []) => {
  const rawWarehouse = String(warehouseName ?? '');
  const warehouse = rawWarehouse.trim();
  if (!warehouse) return null;
  const usableProjects = (Array.isArray(projects) ? projects : []).filter((project) => project && project.id);

  const exact = usableProjects.find((project) => String(project.location ?? '') === rawWarehouse);
  if (exact) return { project: exact, matchType: 'exact' };

  const normalized = usableProjects.find((project) => {
    const locationNorm = normalizeWarehouseLabel(project.location, project.project_code);
    const warehouseNorm = normalizeWarehouseLabel(warehouse, project.project_code);
    return Boolean(locationNorm) && locationNorm === warehouseNorm;
  });
  if (normalized) return { project: normalized, matchType: 'normalized' };

  const partial = usableProjects.find((project) =>
    isPartialWarehouseMatch(warehouse, project.location, project.project_code)
  );
  if (partial) return { project: partial, matchType: 'partial' };

  return null;
};

/**
 * Matches a database project location name to one of the CSV detected warehouse column names.
 * Example: 'คลัง Forth ชั้น 3' -> 'คลัง Forth ชั้น 3', 'โรงงาน C' -> 'คลัง Factory C', 'EMS' -> 'คลัง EMS'
 */
export const matchLocationToWarehouseColumn = (locationName, detectedWarehouses = [], projectCode = '') => {
  const rawLocation = String(locationName ?? '');
  const location = rawLocation.trim();
  const warehouses = (Array.isArray(detectedWarehouses) ? detectedWarehouses : [])
    .map((warehouse) => String(warehouse ?? '').trim())
    .filter(Boolean);
  if (!location || warehouses.length === 0) return null;

  const exact = warehouses.find((warehouse) => warehouse === rawLocation);
  if (exact) return exact;

  const normalized = warehouses.find((warehouse) => {
    const warehouseNorm = normalizeWarehouseLabel(warehouse, projectCode);
    const locationNorm = normalizeWarehouseLabel(location, projectCode);
    return Boolean(warehouseNorm) && warehouseNorm === locationNorm;
  });
  if (normalized) return normalized;

  return warehouses.find((warehouse) => isPartialWarehouseMatch(warehouse, location, projectCode)) || null;
};

export const countWarehouseRows = (items = [], detectedWarehouses = []) => {
  const warehouses = [...new Set((detectedWarehouses || [])
    .map((warehouse) => String(warehouse ?? '').trim())
    .filter(Boolean))];
  const counts = new Map(warehouses.map((warehouse) => [warehouse, 0]));
  for (const item of Array.isArray(items) ? items : []) {
    const quantities = item?.warehouse_quantities || {};
    for (const warehouse of warehouses) {
      const quantity = Number(quantities[warehouse]);
      if (Number.isFinite(quantity) && quantity > 0) {
        counts.set(warehouse, counts.get(warehouse) + 1);
      }
    }
  }
  return counts;
};

/**
 * Resolves the import destination and quantity source from detected warehouse columns.
 * The warehouse with the most positive rows is preferred for auto-selection; if it has no
 * matching location, the next most-row warehouse that matches is used. When nothing matches
 * (or no warehouse column exists), the fallback project and total column are kept.
 */
export const resolveWarehouseImportSelection = ({
  detectedWarehouses = [],
  items = [],
  projects = [],
  fallbackProjectId = '',
} = {}) => {
  const uniqueWarehouses = [...new Set((Array.isArray(detectedWarehouses) ? detectedWarehouses : [])
    .map((warehouse) => String(warehouse ?? '').trim())
    .filter(Boolean))];
  const counts = countWarehouseRows(items, uniqueWarehouses);
  const warehouseStats = uniqueWarehouses.map((name, index) => ({
    name,
    rowCount: counts.get(name) || 0,
    index,
    match: matchWarehouseToProject(name, projects),
  }));
  const ranked = [...warehouseStats].sort((a, b) => b.rowCount - a.rowCount || a.index - b.index);
  const unmatchedWarehouses = warehouseStats.filter((stat) => !stat.match).map((stat) => stat.name);
  const selectedStat = ranked.find((stat) => Boolean(stat.match)) || null;
  const fallbackId = fallbackProjectId || projects?.[0]?.id || '';
  const dominantWarehouse = ranked[0]?.name || null;

  if (uniqueWarehouses.length === 0) {
    return {
      status: 'no-warehouse',
      hasWarehouseColumn: false,
      detectedWarehouses: uniqueWarehouses,
      warehouseStats,
      dominantWarehouse: null,
      selectedWarehouse: null,
      selectedQtySource: 'คงเหลือ',
      selectedProjectId: fallbackId,
      selectedProject: null,
      matchType: null,
      unmatchedWarehouses: [],
    };
  }

  if (!selectedStat) {
    return {
      status: 'no-match',
      hasWarehouseColumn: true,
      detectedWarehouses: uniqueWarehouses,
      warehouseStats,
      dominantWarehouse,
      selectedWarehouse: dominantWarehouse,
      selectedQtySource: 'คงเหลือ',
      selectedProjectId: fallbackId,
      selectedProject: null,
      matchType: null,
      unmatchedWarehouses,
    };
  }

  return {
    status: 'matched',
    hasWarehouseColumn: true,
    detectedWarehouses: uniqueWarehouses,
    warehouseStats,
    dominantWarehouse,
    selectedWarehouse: selectedStat.name,
    // A matched warehouse with no positive rows would empty the preview; keep the
    // total column as the source while still auto-selecting the matched destination.
    selectedQtySource: selectedStat.rowCount > 0 ? selectedStat.name : 'คงเหลือ',
    selectedProjectId: selectedStat.match.project.id,
    selectedProject: selectedStat.match.project,
    matchType: selectedStat.match.matchType,
    unmatchedWarehouses,
  };
};

/**
 * Filters and aggregates items list by a selected warehouse source column.
 * If source is 'คงเหลือ' / 'all' / 'total', returns all items with their total remaining balance.
 * If source is a specific warehouse (e.g. 'คลัง Factory C'), returns only items with stock > 0 in that warehouse
 * and sets item.quantity to the warehouse-specific balance.
 */
export const filterAndAggregateWarehouseItems = (
  allItems = [],
  warehouseSource = 'คงเหลือ',
  options = { filterZeroQty: true }
) => {
  if (!allItems || allItems.length === 0) return [];
  const { filterZeroQty = true } = options;

  if (warehouseSource === 'คงเหลือ' || warehouseSource === 'all' || warehouseSource === 'total') {
    return allItems.map((item, idx) => ({
      ...item,
      no: item.item_type === 'PARENT' ? (idx + 1) : null,
      quantity: item.original_qty || item.quantity || 1
    }));
  }

  // Filter items specifically for the target warehouse
  const filtered = [];
  let currentParent = null;

  for (let i = 0; i < allItems.length; i++) {
    const item = allItems[i];
    const whQty = item.warehouse_quantities?.[warehouseSource];
    const numQty = (whQty !== undefined && whQty !== null && !isNaN(whQty)) ? Math.round(whQty) : 0;

    if (filterZeroQty && numQty <= 0) {
      continue; // Skip items that have 0 balance in this specific warehouse
    }

    const effectiveQty = numQty > 0 ? numQty : (item.original_qty || 1);

    const aggregatedItem = {
      ...item,
      quantity: effectiveQty,
      selected_warehouse_source: warehouseSource
    };

    if (aggregatedItem.item_type === 'PARENT') {
      currentParent = aggregatedItem;
    } else if (aggregatedItem.item_type === 'CHILD' && currentParent) {
      // Re-link parent_sku if needed
      aggregatedItem.parent_sku = currentParent.sku || currentParent.part_number || currentParent.name;
    }

    filtered.push(aggregatedItem);
  }

  // Re-number sequence for clean display
  let parentSeq = 1;
  return filtered.map(item => {
    if (item.item_type === 'PARENT') {
      return { ...item, no: parentSeq++ };
    }
    return { ...item, no: null };
  });
};
