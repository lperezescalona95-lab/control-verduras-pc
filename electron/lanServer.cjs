const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const express = require('express');
const cors = require('cors');
const { WebSocketServer } = require('ws');

function getLocalIPv4Addresses() {
  const interfaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        ips.push(iface.address);
      }
    }
  }
  return ips;
}

function normalizeText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function startLanServer({ port = 4789, dataDir, distDir, appVersion = '1.0.0' }) {
  fs.mkdirSync(dataDir, { recursive: true });
  const dataFile = path.join(dataDir, 'mercado-data.json');
  const tempFile = path.join(dataDir, 'mercado-data.tmp.json');
  const a2File = path.join(dataDir, 'a2-catalog.json');
  const a2TempFile = path.join(dataDir, 'a2-catalog.tmp.json');

  let state = {
    products: [],
    movements: [],
    costHistory: [],
    priceComparisons: [],
    updatedAt: new Date().toISOString(),
  };

  if (fs.existsSync(dataFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
      state = {
        products: Array.isArray(parsed.products) ? parsed.products : [],
        movements: Array.isArray(parsed.movements) ? parsed.movements : [],
        costHistory: Array.isArray(parsed.costHistory) ? parsed.costHistory : [],
        priceComparisons: Array.isArray(parsed.priceComparisons) ? parsed.priceComparisons : [],
        updatedAt: parsed.updatedAt || new Date().toISOString(),
      };
    } catch (err) {
      console.error('Error reading mercado-data.json, starting fresh:', err);
    }
  }

  // Indice en RAM para los 13,000+ productos de a2 (separado de mercado-data.json)
  let a2Index = [];
  let a2ByCode = new Map();
  let a2Meta = null;

  function rebuildA2Index(items, meta) {
    const safeItems = Array.isArray(items) ? items : [];
    const nextIndex = new Array(safeItems.length);
    const nextByCode = new Map();
    for (let i = 0; i < safeItems.length; i += 1) {
      const item = safeItems[i];
      nextByCode.set(item.code, item);
      nextIndex[i] = {
        item,
        search: normalizeText(
          `${item.name || ''} ${item.code || ''} ${item.reference || ''} ${item.brand || ''} ${item.categoryName || ''}`
        ),
      };
    }
    a2Index = nextIndex;
    a2ByCode = nextByCode;
    a2Meta = meta || null;
  }

  if (fs.existsSync(a2File)) {
    try {
      const parsedA2 = JSON.parse(fs.readFileSync(a2File, 'utf8'));
      if (parsedA2 && Array.isArray(parsedA2.items)) {
        rebuildA2Index(parsedA2.items, parsedA2.meta || null);
      }
    } catch (err) {
      console.error('Error reading a2-catalog.json:', err);
    }
  }

  function saveState() {
    state.updatedAt = new Date().toISOString();
    fs.writeFileSync(tempFile, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tempFile, dataFile);
  }

  function saveA2CatalogToDisk(items, meta) {
    const payload = JSON.stringify({ meta, items });
    fs.writeFileSync(a2TempFile, payload, 'utf8');
    fs.renameSync(a2TempFile, a2File);
  }

  function refreshComparisonsFromA2(nowIso) {
    if (!Array.isArray(state.priceComparisons) || state.priceComparisons.length === 0) {
      return false;
    }
    let changed = false;
    state.priceComparisons = state.priceComparisons.map((list) => {
      if (!Array.isArray(list.items) || list.items.length === 0) return list;
      let listChanged = false;
      const nextItems = list.items.map((row) => {
        if (!row.a2Code) return row;
        const a2 = a2ByCode.get(row.a2Code);
        if (!a2) return row;
        const nextOurPrice = Number.isFinite(a2.salePrice) ? a2.salePrice : row.ourPrice;
        const nextCost = Number.isFinite(a2.cost) ? a2.cost : row.cost;
        const nextCat = a2.categoryName || row.categoryName;
        if (
          nextOurPrice !== row.ourPrice ||
          nextCost !== row.cost ||
          nextCat !== row.categoryName
        ) {
          listChanged = true;
          return {
            ...row,
            ourPrice: nextOurPrice,
            cost: nextCost,
            categoryName: nextCat,
            updatedAt: nowIso,
          };
        }
        return row;
      });
      if (listChanged) {
        changed = true;
        return {
          ...list,
          items: nextItems,
          updatedAt: nowIso,
        };
      }
      return list;
    });
    return changed;
  }

  function getA2VerdurasItems() {
    const list = [];
    for (let i = 0; i < a2Index.length; i += 1) {
      const item = a2Index[i].item;
      if (item.isVerdura) list.push(item);
    }
    return list;
  }

  function applyA2CatalogData({ items, meta }) {
    const safeItems = Array.isArray(items) ? items : [];
    const safeMeta = meta || {
      totalCount: safeItems.length,
      verdurasCount: safeItems.filter((x) => x.isVerdura).length,
      generalCount: safeItems.filter((x) => !x.isVerdura).length,
      importedAt: new Date().toISOString(),
      sourcePath: '',
      categories: [],
    };
    saveA2CatalogToDisk(safeItems, safeMeta);
    rebuildA2Index(safeItems, safeMeta);

    const nowIso = new Date().toISOString();
    const compsChanged = refreshComparisonsFromA2(nowIso);
    if (compsChanged) {
      saveState();
      broadcastState();
    }
    broadcast({ type: 'a2-catalog-updated', meta: a2Meta });

    return {
      ok: true,
      meta: a2Meta,
      verdurasItems: getA2VerdurasItems(),
      comparisonsUpdated: compsChanged,
    };
  }

  const app = express();
  app.use(cors());

  // Ruta de importacion masiva de a2 con limite mayor (definida antes del parser global de 10mb)
  app.post('/api/a2-catalog/import', express.json({ limit: '25mb' }), (req, res) => {
    const { items, meta } = req.body || {};
    if (!Array.isArray(items)) {
      return res.status(400).json({ error: 'Catálogo a2 inválido' });
    }
    try {
      const result = applyA2CatalogData({ items, meta });
      return res.json(result);
    } catch (err) {
      console.error('Error importing a2 catalog:', err);
      return res.status(500).json({ error: 'No se pudo guardar el catálogo a2.' });
    }
  });

  app.use(express.json({ limit: '10mb' }));

  const server = http.createServer(app);
  const sockets = new Set();
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  const wss = new WebSocketServer({ server, path: '/ws' });
  const connectedClients = new Map();
  let clientSeq = 0;

  function normalizeClientIp(rawIp) {
    if (!rawIp) return '';
    if (rawIp === '::1') return '127.0.0.1';
    if (rawIp.startsWith('::ffff:')) return rawIp.slice(7);
    return rawIp;
  }

  function getConnectedUsers() {
    const users = [];
    for (const [client, info] of connectedClients.entries()) {
      if (client.readyState === 1) {
        users.push(info);
      }
    }
    users.sort((a, b) => {
      if (a.role === 'host' && b.role !== 'host') return -1;
      if (a.role !== 'host' && b.role === 'host') return 1;
      return String(a.name || '').localeCompare(String(b.name || ''), 'es');
    });
    return users;
  }

  function getClientsCount() {
    return getConnectedUsers().length;
  }

  function broadcast(messageObj) {
    const raw = JSON.stringify(messageObj);
    for (const client of wss.clients) {
      if (client.readyState === 1) {
        client.send(raw);
      }
    }
  }

  function broadcastState() {
    broadcast({ type: 'state', payload: state });
  }

  function broadcastClientsInfo() {
    const users = getConnectedUsers();
    broadcast({ type: 'clients', count: users.length, users });
  }

  wss.on('connection', (ws, req) => {
    clientSeq += 1;
    const clientInfo = {
      id: `lan-${Date.now()}-${clientSeq}`,
      name: 'Conectando...',
      role: 'client',
      ip: normalizeClientIp(req?.socket?.remoteAddress),
      connectedAt: new Date().toISOString(),
    };
    connectedClients.set(ws, clientInfo);

    ws.send(JSON.stringify({ type: 'state', payload: state }));
    broadcastClientsInfo();

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(String(data));
        if (msg && msg.type === 'hello') {
          const current = connectedClients.get(ws);
          if (!current) return;
          const cleanName = typeof msg.name === 'string' ? msg.name.trim() : '';
          const validRole = ['host', 'client', 'web'].includes(msg.role) ? msg.role : current.role;
          const cleanHostName = typeof msg.hostName === 'string' && msg.hostName.trim()
            ? msg.hostName.trim()
            : current.hostName;
          connectedClients.set(ws, {
            ...current,
            name: cleanName || 'Sin nombre',
            role: validRole,
            hostName: cleanHostName,
          });
          broadcastClientsInfo();
        }
      } catch {
        // ignore malformed WS message
      }
    });

    ws.on('close', () => {
      connectedClients.delete(ws);
      broadcastClientsInfo();
    });
  });

  // API endpoints
  app.get('/api/ping', (_req, res) => {
    const connectedUsers = getConnectedUsers();
    res.json({
      ok: true,
      app: 'control-verduras',
      version: appVersion,
      hostName: os.hostname(),
      ips: getLocalIPv4Addresses(),
      clientsCount: connectedUsers.length,
      connectedUsers,
    });
  });

  app.get('/api/state', (_req, res) => {
    res.json(state);
  });

  app.post('/api/seed', (req, res) => {
    const { products } = req.body || {};
    if (state.products.length === 0 && Array.isArray(products) && products.length > 0) {
      state.products = products;
      saveState();
      broadcastState();
    }
    res.json(state);
  });

  app.post('/api/movements', (req, res) => {
    const { movement, costRecord } = req.body || {};
    if (!movement || !movement.id || !movement.productId) {
      return res.status(400).json({ error: 'Movimiento inválido' });
    }

    let changed = false;
    if (!state.movements.some((m) => m.id === movement.id)) {
      state.movements = [movement, ...state.movements];
      changed = true;
    }
    if (costRecord && costRecord.id && !state.costHistory.some((c) => c.id === costRecord.id)) {
      state.costHistory = [costRecord, ...state.costHistory];
      changed = true;
    }

    if (changed) {
      saveState();
      broadcastState();
    }
    return res.json(state);
  });

  app.put('/api/movements/:id', (req, res) => {
    const { id } = req.params;
    const { quantity, billedQuantity, cost, unit, date, note } = req.body || {};
    const index = state.movements.findIndex((m) => m.id === id);
    if (index === -1) {
      return res.status(404).json({ error: 'Movimiento no encontrado' });
    }

    const current = state.movements[index];
    state.movements[index] = {
      ...current,
      quantity: quantity !== undefined ? quantity : current.quantity,
      billedQuantity: billedQuantity !== undefined ? billedQuantity : current.billedQuantity,
      cost: cost !== undefined ? cost : current.cost,
      unit: unit !== undefined ? unit : current.unit,
      date: date !== undefined ? date : current.date,
      note: note !== undefined ? note || undefined : current.note,
    };

    saveState();
    broadcastState();
    return res.json(state);
  });

  app.delete('/api/movements/:id', (req, res) => {
    const { id } = req.params;
    state.movements = state.movements.filter((m) => m.id !== id);
    saveState();
    broadcastState();
    return res.json(state);
  });

  app.post('/api/costs', (req, res) => {
    const costRecord = req.body;
    if (!costRecord || !costRecord.id || !costRecord.productId) {
      return res.status(400).json({ error: 'Registro de costo inválido' });
    }
    if (!state.costHistory.some((c) => c.id === costRecord.id)) {
      state.costHistory = [costRecord, ...state.costHistory];
      saveState();
      broadcastState();
    }
    return res.json(state);
  });

  app.delete('/api/costs/:id', (req, res) => {
    const { id } = req.params;
    state.costHistory = state.costHistory.filter((c) => c.id !== id);
    saveState();
    broadcastState();
    return res.json(state);
  });

  app.post('/api/products', (req, res) => {
    const product = req.body;
    if (!product || !product.id || !product.name) {
      return res.status(400).json({ error: 'Producto inválido' });
    }
    if (state.products.some((p) => p.id === product.id)) {
      return res.json(state);
    }
    const exists = state.products.some(
      (p) => normalizeText(p.name) === normalizeText(product.name)
    );
    if (exists) {
      return res.status(409).json({ error: `"${product.name}" ya existe en tu lista.` });
    }
    state.products = [...state.products, product];
    saveState();
    broadcastState();
    return res.json(state);
  });

  app.put('/api/products/:id', (req, res) => {
    const { id } = req.params;
    const { name, category, defaultUnit, utilityPercent, salePrice, a2Code } = req.body || {};
    const index = state.products.findIndex((p) => p.id === id);
    if (index === -1) {
      return res.status(404).json({ error: 'Producto no encontrado' });
    }

    const current = state.products[index];
    const updated = { ...current };

    if (typeof name === 'string' && name.trim()) {
      const cleanName = name.trim();
      const duplicate = state.products.some(
        (p) => p.id !== id && normalizeText(p.name) === normalizeText(cleanName)
      );
      if (duplicate) {
        return res.status(409).json({ error: `"${cleanName}" ya existe en tu lista.` });
      }
      updated.name = cleanName;
    }
    if (category !== undefined) updated.category = category;
    if (defaultUnit !== undefined) updated.defaultUnit = defaultUnit;
    if (utilityPercent === null) {
      delete updated.utilityPercent;
    } else if (utilityPercent !== undefined) {
      const num = Number(utilityPercent);
      if (Number.isFinite(num) && num >= 0) {
        updated.utilityPercent = Number(num.toFixed(2));
      }
    }
    if (salePrice === null) {
      delete updated.salePrice;
    } else if (salePrice !== undefined) {
      const num = Number(salePrice);
      if (Number.isFinite(num) && num >= 0) {
        updated.salePrice = Number(num.toFixed(2));
      }
    }
    if (a2Code === null) {
      delete updated.a2Code;
    } else if (typeof a2Code === 'string' && a2Code.trim()) {
      updated.a2Code = a2Code.trim();
    }

    state.products[index] = updated;
    saveState();
    broadcastState();
    return res.json(state);
  });

  app.delete('/api/products/:id', (req, res) => {
    const { id } = req.params;
    state.products = state.products.filter((p) => p.id !== id);
    saveState();
    broadcastState();
    return res.json(state);
  });

  app.post('/api/products/reset', (req, res) => {
    const { products } = req.body || {};
    if (!Array.isArray(products)) {
      return res.status(400).json({ error: 'Lista de productos inválida' });
    }
    state.products = products;
    saveState();
    broadcastState();
    return res.json(state);
  });

  // Endpoints de catalogo a2 (paginado estricto max 50 por pagina)
  app.get('/api/a2-catalog/meta', (_req, res) => {
    res.json(a2Meta || null);
  });

  app.get('/api/a2-catalog/search', (req, res) => {
    const q = normalizeText(req.query.q || '');
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    const category = String(req.query.category || 'all').trim();
    const scope = String(req.query.scope || 'all').trim().toLowerCase();
    const rawLimit = Number.parseInt(String(req.query.limit || '50'), 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(50, Math.max(1, rawLimit)) : 50;
    const rawPage = Number.parseInt(String(req.query.page || '1'), 10);
    const requestedPage = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;

    const filterByCat = category && category !== 'all';
    const onlyGeneral = scope === 'general';
    const onlyVerduras = scope === 'verduras';

    let total = 0;
    const preliminarySkip = (requestedPage - 1) * limit;
    const pageItems = [];

    for (let i = 0; i < a2Index.length; i += 1) {
      const entry = a2Index[i];
      const item = entry.item;

      if (onlyGeneral && item.isVerdura) continue;
      if (onlyVerduras && !item.isVerdura) continue;
      if (filterByCat && item.categoryCode !== category) continue;

      if (tokens.length > 0) {
        let matched = true;
        for (let t = 0; t < tokens.length; t += 1) {
          if (!entry.search.includes(tokens[t])) {
            matched = false;
            break;
          }
        }
        if (!matched) continue;
      }

      if (total >= preliminarySkip && pageItems.length < limit) {
        pageItems.push(item);
      }
      total += 1;
    }

    const totalPages = Math.max(1, Math.ceil(total / limit));
    let page = requestedPage;
    let items = pageItems;

    // Si la pagina solicitada excede el total real, devolver la ultima pagina valida
    if (requestedPage > totalPages && total > 0) {
      page = totalPages;
      const skip = (page - 1) * limit;
      items = [];
      let seen = 0;
      for (let i = 0; i < a2Index.length; i += 1) {
        const entry = a2Index[i];
        const item = entry.item;
        if (onlyGeneral && item.isVerdura) continue;
        if (onlyVerduras && !item.isVerdura) continue;
        if (filterByCat && item.categoryCode !== category) continue;
        if (tokens.length > 0) {
          let matched = true;
          for (let t = 0; t < tokens.length; t += 1) {
            if (!entry.search.includes(tokens[t])) {
              matched = false;
              break;
            }
          }
          if (!matched) continue;
        }
        if (seen >= skip && items.length < limit) {
          items.push(item);
        }
        seen += 1;
        if (items.length >= limit) break;
      }
    }

    return res.json({
      items,
      total,
      page,
      totalPages,
      limit,
    });
  });

  app.get('/api/a2-catalog/verduras', (_req, res) => {
    res.json({
      items: getA2VerdurasItems(),
      meta: a2Meta || null,
    });
  });

  app.post('/api/a2-catalog/apply-verduras', (req, res) => {
    const { updates } = req.body || {};
    if (!Array.isArray(updates) || updates.length === 0) {
      return res.status(400).json({ error: 'No hay actualizaciones de verduras para aplicar.' });
    }

    const nowIso = new Date().toISOString();
    const todayFallback = nowIso.slice(0, 10);
    const productIndexMap = new Map();
    for (let i = 0; i < state.products.length; i += 1) {
      productIndexMap.set(state.products[i].id, i);
    }

    const newCosts = [];
    let updatedCount = 0;
    const updateByProductId = new Map();
    const updateByA2Code = new Map();

    for (let i = 0; i < updates.length; i += 1) {
      const upd = updates[i];
      if (!upd || !upd.productId) continue;
      const idx = productIndexMap.get(upd.productId);
      if (idx === undefined) continue;

      const current = state.products[idx];
      const next = { ...current };

      if (typeof upd.a2Code === 'string' && upd.a2Code.trim()) {
        next.a2Code = upd.a2Code.trim();
      }
      if (upd.utilityPercent !== undefined && upd.utilityPercent !== null) {
        const uNum = Number(upd.utilityPercent);
        if (Number.isFinite(uNum) && uNum >= 0) {
          next.utilityPercent = Number(uNum.toFixed(2));
        }
      }
      if (upd.salePrice !== undefined && upd.salePrice !== null) {
        const pNum = Number(upd.salePrice);
        if (Number.isFinite(pNum) && pNum >= 0) {
          next.salePrice = Number(pNum.toFixed(2));
        }
      }

      state.products[idx] = next;
      updatedCount += 1;
      updateByProductId.set(upd.productId, upd);
      if (next.a2Code) updateByA2Code.set(next.a2Code, upd);

      const costNum = Number(upd.cost);
      if (Number.isFinite(costNum) && costNum > 0) {
        newCosts.push({
          id: `a2-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          productId: upd.productId,
          cost: Number(costNum.toFixed(2)),
          date: typeof upd.date === 'string' && upd.date.trim() ? upd.date.trim() : todayFallback,
          createdBy:
            typeof upd.createdBy === 'string' && upd.createdBy.trim()
              ? upd.createdBy.trim()
              : 'Sync a2',
          createdAt: nowIso,
        });
      }
    }

    if (newCosts.length > 0) {
      state.costHistory = [...newCosts, ...state.costHistory];
    }

    // Actualizar tambien listas de comparacion si algun item coincide por productId o a2Code
    if (Array.isArray(state.priceComparisons) && state.priceComparisons.length > 0) {
      state.priceComparisons = state.priceComparisons.map((list) => {
        if (!Array.isArray(list.items)) return list;
        let listChanged = false;
        const nextItems = list.items.map((row) => {
          const upd =
            (row.productId && updateByProductId.get(row.productId)) ||
            (row.a2Code && updateByA2Code.get(row.a2Code));
          if (!upd) return row;
          const nextOurPrice =
            upd.salePrice !== undefined && Number.isFinite(Number(upd.salePrice))
              ? Number(Number(upd.salePrice).toFixed(2))
              : row.ourPrice;
          const nextCost =
            upd.cost !== undefined && Number.isFinite(Number(upd.cost)) && Number(upd.cost) > 0
              ? Number(Number(upd.cost).toFixed(2))
              : row.cost;
          if (nextOurPrice !== row.ourPrice || nextCost !== row.cost) {
            listChanged = true;
            return { ...row, ourPrice: nextOurPrice, cost: nextCost, updatedAt: nowIso };
          }
          return row;
        });
        return listChanged ? { ...list, items: nextItems, updatedAt: nowIso } : list;
      });
    }

    if (updatedCount > 0) {
      saveState();
      broadcastState();
    }

    return res.json({ state, updatedCount });
  });

  // Endpoints de listas de comparacion de precios
  app.post('/api/comparisons', (req, res) => {
    const list = req.body;
    if (!list || !list.id || !Array.isArray(list.items)) {
      return res.status(400).json({ error: 'Lista de comparación inválida' });
    }
    const existingIdx = state.priceComparisons.findIndex((c) => c.id === list.id);
    if (existingIdx >= 0) {
      state.priceComparisons[existingIdx] = list;
    } else {
      state.priceComparisons = [list, ...state.priceComparisons];
    }
    saveState();
    broadcastState();
    return res.json(state);
  });

  app.put('/api/comparisons/:id', (req, res) => {
    const { id } = req.params;
    const { title, ourMarketName, competitorName, items, updatedAt } = req.body || {};
    const index = state.priceComparisons.findIndex((c) => c.id === id);
    if (index === -1) {
      return res.status(404).json({ error: 'Lista de comparación no encontrada' });
    }
    const current = state.priceComparisons[index];
    state.priceComparisons[index] = {
      ...current,
      title: typeof title === 'string' ? title : current.title,
      ourMarketName: typeof ourMarketName === 'string' ? ourMarketName : current.ourMarketName,
      competitorName: typeof competitorName === 'string' ? competitorName : current.competitorName,
      items: Array.isArray(items) ? items : current.items,
      updatedAt: updatedAt || new Date().toISOString(),
    };
    saveState();
    broadcastState();
    return res.json(state);
  });

  app.delete('/api/comparisons/:id', (req, res) => {
    const { id } = req.params;
    state.priceComparisons = state.priceComparisons.filter((c) => c.id !== id);
    saveState();
    broadcastState();
    return res.json(state);
  });

  app.post('/api/backup/restore', (req, res) => {
    const { products, movements, costHistory, priceComparisons } = req.body || {};
    if (!Array.isArray(products) || !Array.isArray(movements)) {
      return res.status(400).json({ error: 'Respaldo inválido' });
    }
    state.products = products;
    state.movements = movements;
    state.costHistory = Array.isArray(costHistory) ? costHistory : [];
    if (Array.isArray(priceComparisons)) {
      state.priceComparisons = priceComparisons;
    }
    saveState();
    broadcastState();
    return res.json(state);
  });

  if (distDir && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
  }

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '0.0.0.0', () => {
      resolve({
        port,
        getClientsCount,
        importA2Catalog: applyA2CatalogData,
        getA2Meta: () => a2Meta,
        close: () =>
          new Promise((resClose) => {
            let resolved = false;
            const done = () => {
              if (!resolved) {
                resolved = true;
                clearTimeout(timer);
                resClose();
              }
            };
            const timer = setTimeout(done, 400);

            for (const client of wss.clients) {
              try {
                client.terminate();
              } catch {
                // ignore
              }
            }
            for (const socket of sockets) {
              try {
                socket.destroy();
              } catch {
                // ignore
              }
            }
            if (typeof server.closeAllConnections === 'function') {
              try {
                server.closeAllConnections();
              } catch {
                // ignore
              }
            }
            wss.close(() => {
              server.close(() => done());
            });
          }),
      });
    });
  });
}

module.exports = {
  startLanServer,
  getLocalIPv4Addresses,
};
