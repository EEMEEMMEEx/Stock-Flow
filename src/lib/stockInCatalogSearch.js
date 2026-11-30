const normalize = (value) => String(value ?? '').trim().toLowerCase();

export function findExactMasterMatch(masterItems = [], { item_id, sku, name } = {}) {
  if (!Array.isArray(masterItems) || masterItems.length === 0) return null;

  if (item_id) {
    const byId = masterItems.find((item) => item?.id === item_id);
    if (byId) return byId;
  }

  const skuKey = normalize(sku);
  if (skuKey) {
    const bySku = masterItems.find((item) => normalize(item?.sku) === skuKey);
    if (bySku) return bySku;
  }

  const nameKey = normalize(name);
  if (nameKey) {
    const byName = masterItems.find((item) => normalize(item?.name) === nameKey);
    if (byName) return byName;
  }

  return null;
}

export function searchMasterItems(masterItems = [], query = '', { limit = 8 } = {}) {
  if (!Array.isArray(masterItems) || masterItems.length === 0) return [];

  const trimmed = normalize(query);
  if (!trimmed) {
    return masterItems.slice(0, limit);
  }

  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const scored = [];

  for (const item of masterItems) {
    if (!item?.id) continue;
    const sku = normalize(item.sku);
    const name = normalize(item.name);
    const model = normalize(item.model);
    const haystack = `${sku} ${name} ${model}`;

    if (!tokens.every((token) => haystack.includes(token))) {
      continue;
    }

    let score = 10;
    if (sku && sku === trimmed) score = 100;
    else if (name === trimmed) score = 95;
    else if (sku && sku.startsWith(trimmed)) score = 85;
    else if (name.startsWith(trimmed)) score = 75;
    else if (sku && sku.includes(trimmed)) score = 60;
    else if (name.includes(trimmed)) score = 50;
    else if (model && model.includes(trimmed)) score = 30;

    scored.push({ item, score, sku, name });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.sku && b.sku && a.sku !== b.sku) return a.sku.localeCompare(b.sku);
    return a.name.localeCompare(b.name, 'th');
  });

  return scored.slice(0, limit).map((entry) => entry.item);
}
