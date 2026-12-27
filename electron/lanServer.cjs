const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const { WebSocketServer } = require('ws');

const DEFAULT_ADMIN_PERMISSIONS = {
  merma: true,
  recepcion: true,
  excel: true,
  comparacion: true,
  carne: true,
  ventas: true,
  catalogo: true,
  actualizarData: true,
  usuarios: true,
};

const DEFAULT_OPERATOR_PERMISSIONS = {
  merma: true,
  recepcion: true,
  excel: true,
  comparacion: true,
  carne: true,
  ventas: true,
  catalogo: true,
  actualizarData: false,
  usuarios: false,
};

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPasswordHash(password, salt, expectedHash) {
  if (!salt || !expectedHash) return false;
  try {
    const derived = crypto.scryptSync(String(password), String(salt), 64);
    const expectedBuf = Buffer.from(String(expectedHash), 'hex');
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}

function normalizePermissions(input, fallback = DEFAULT_OPERATOR_PERMISSIONS) {
  const src = input && typeof input === 'object' ? input : {};
  return {
    merma: src.merma !== undefined ? Boolean(src.merma) : Boolean(fallback.merma),
    recepcion: src.recepcion !== undefined ? Boolean(src.recepcion) : Boolean(fallback.recepcion),
    excel: src.excel !== undefined ? Boolean(src.excel) : Boolean(fallback.excel),
    comparacion: src.comparacion !== undefined ? Boolean(src.comparacion) : Boolean(fallback.comparacion),
    carne: src.carne !== undefined ? Boolean(src.carne) : Boolean(fallback.carne),
    ventas: src.ventas !== undefined ? Boolean(src.ventas) : Boolean(fallback.ventas),
    catalogo: src.catalogo !== undefined ? Boolean(src.catalogo) : Boolean(fallback.catalogo),
    actualizarData: src.actualizarData !== undefined ? Boolean(src.actualizarData) : Boolean(fallback.actualizarData),
    usuarios: src.usuarios !== undefined ? Boolean(src.usuarios) : Boolean(fallback.usuarios),
  };
}

function createDefaultAdminUser() {
  const { salt, hash } = hashPassword('admin123');
  return {
    id: 'user-admin-default',
    username: 'admin',
    displayName: 'Administrador',
    role: 'admin',
    active: true,
    permissions: { ...DEFAULT_ADMIN_PERMISSIONS },
    passwordSalt: salt,
    passwordHash: hash,
    createdAt: new Date().toISOString(),
  };
}

function sanitizeUser(u) {
  if (!u) return null;
  const { passwordHash: _h, passwordSalt: _s, ...safe } = u;
  return safe;
}

function sanitizeSecurity(sec) {
  return {
    enabled: Boolean(sec && sec.enabled),
    users: Array.isArray(sec?.users) ? sec.users.map(sanitizeUser).filter(Boolean) : [],
    updatedAt: sec?.updatedAt || new Date().toISOString(),
  };
}

function normalizeClientIpRaw(rawIp) {
  if (!rawIp) return '';
  if (rawIp === '::1') return '127.0.0.1';
  if (rawIp.startsWith('::ffff:')) return rawIp.slice(7);
  return rawIp;
}

function isLocalHostRequest(req) {
  const ip = normalizeClientIpRaw(req?.socket?.remoteAddress || req?.ip || '');
  return ip === '127.0.0.1' || ip === '::1';
}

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
  const salesFile = path.join(dataDir, 'sales-history.json');
  const salesTempFile = path.join(dataDir, 'sales-history.tmp.json');

  let state = {
    products: [],
    movements: [],
    costHistory: [],
    priceComparisons: [],
    meatReconciliations: [],
    meatCutsCatalog: [],
    security: {
      enabled: false,
      users: [createDefaultAdminUser()],
      updatedAt: new Date().toISOString(),
    },
    updatedAt: new Date().toISOString(),
  };

  if (fs.existsSync(dataFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
      const rawSec = parsed.security;
      const hasUsers = rawSec && Array.isArray(rawSec.users) && rawSec.users.length > 0;
      state = {
        products: Array.isArray(parsed.products) ? parsed.products : [],
        movements: Array.isArray(parsed.movements) ? parsed.movements : [],
        costHistory: Array.isArray(parsed.costHistory) ? parsed.costHistory : [],
        priceComparisons: Array.isArray(parsed.priceComparisons) ? parsed.priceComparisons : [],
        meatReconciliations: Array.isArray(parsed.meatReconciliations) ? parsed.meatReconciliations : [],
        meatCutsCatalog: Array.isArray(parsed.meatCutsCatalog) ? parsed.meatCutsCatalog : [],
        security: {
          enabled: Boolean(rawSec && rawSec.enabled),
          users: hasUsers ? rawSec.users : [createDefaultAdminUser()],
          updatedAt: rawSec?.updatedAt || new Date().toISOString(),
        },
        updatedAt: parsed.updatedAt || new Date().toISOString(),
      };
    } catch (err) {
      console.error('Error reading mercado-data.json, starting fresh:', err);
    }
  }

  function sanitizeStateForClient() {
    return {
      ...state,
      security: sanitizeSecurity(state.security),
    };
  }

  // Historial diario de ventas (Caja + Notas de entrega) separado y sin duplicados
  let salesData = {
    byDay: {},
    meta: null,
  };

  if (fs.existsSync(salesFile)) {
    try {
      const parsedSales = JSON.parse(fs.readFileSync(salesFile, 'utf8'));
      if (parsedSales && parsedSales.byDay && typeof parsedSales.byDay === 'object') {
        salesData = {
          byDay: parsedSales.byDay,
          meta: parsedSales.meta || null,
        };
      }
    } catch (err) {
      console.error('Error reading sales-history.json:', err);
    }
  }

  function saveSalesToDisk() {
    fs.writeFileSync(salesTempFile, JSON.stringify(salesData), 'utf8');
    fs.renameSync(salesTempFile, salesFile);
  }

  function mergeSalesByDay(incomingSales) {
    if (!incomingSales || !incomingSales.byDay || typeof incomingSales.byDay !== 'object') {
      return salesData.meta;
    }

    // Regla anti-duplicados: cada fecha presente en el archivo nuevo REEMPLAZA ese dia completo
    const incomingDates = Object.keys(incomingSales.byDay);
    for (let i = 0; i < incomingDates.length; i += 1) {
      const dateKey = incomingDates[i];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
      salesData.byDay[dateKey] = incomingSales.byDay[dateKey];
    }

    const allDates = Object.keys(salesData.byDay).sort();
    const nowIso = new Date().toISOString();
    salesData.meta = {
      totalDays: allDates.length,
      minDate: allDates[0] || '',
      maxDate: allDates[allDates.length - 1] || '',
      importedAt: nowIso,
      lastCajaRows: Number(incomingSales.stats?.cajaRows || 0),
      lastNotaRows: Number(incomingSales.stats?.notaRows || 0),
    };

    saveSalesToDisk();
    broadcast({ type: 'sales-updated', meta: salesData.meta });
    return salesData.meta;
  }

  function aggregateSalesRange({ startDate, endDate, channel = 'all', category = 'all', q = '' }) {
    const minD = typeof startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(startDate) ? startDate : '';
    const maxD = typeof endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(endDate) ? endDate : '';
    const filterCat = category && category !== 'all';
    const normQ = normalizeText(q || '');
    const tokens = normQ ? normQ.split(/\s+/).filter(Boolean) : [];

    const byCode = new Map();
    const dayKeys = Object.keys(salesData.byDay);

    for (let i = 0; i < dayKeys.length; i += 1) {
      const day = dayKeys[i];
      if (minD && day < minD) continue;
      if (maxD && day > maxD) continue;

      const dayMap = salesData.byDay[day];
      if (!dayMap) continue;
      const codes = Object.keys(dayMap);
      for (let j = 0; j < codes.length; j += 1) {
        const code = codes[j];
        const pair = dayMap[code];
        if (!Array.isArray(pair)) continue;
        const caja = Number(pair[0]) || 0;
        const nota = Number(pair[1]) || 0;
        let acc = byCode.get(code);
        if (!acc) {
          acc = { caja: 0, nota: 0 };
          byCode.set(code, acc);
        }
        acc.caja += caja;
        acc.nota += nota;
      }
    }

    const rows = [];
    let totalCaja = 0;
    let totalNota = 0;
    let totalQtySum = 0;
    let totalEstUsd = 0;

    for (const [code, acc] of byCode.entries()) {
      const effCaja = channel === 'nota' ? 0 : Math.round(acc.caja * 1000) / 1000;
      const effNota = channel === 'caja' ? 0 : Math.round(acc.nota * 1000) / 1000;
      const effTotal = Math.round((effCaja + effNota) * 1000) / 1000;
      if (effTotal <= 0) continue;

      const prod = a2ByCode.get(code);
      const name = prod?.name || `Producto ${code}`;
      const catCode = prod?.categoryCode || 'SIN_CAT';
      const catName = prod?.categoryName || 'SIN CATEGORIA';
      const salePrice = Number.isFinite(prod?.salePrice) ? prod.salePrice : 0;

      if (filterCat && catCode !== category) continue;

      if (tokens.length > 0) {
        const hay = normalizeText(`${name} ${code} ${prod?.reference || ''} ${catName}`);
        let matched = true;
        for (let t = 0; t < tokens.length; t += 1) {
          if (!hay.includes(tokens[t])) {
            matched = false;
            break;
          }
        }
        if (!matched) continue;
      }

      const estimatedUsd = Math.round(effTotal * salePrice * 100) / 100;
      totalCaja += effCaja;
      totalNota += effNota;
      totalQtySum += effTotal;
      totalEstUsd += estimatedUsd;

      rows.push({
        code,
        name,
        categoryCode: catCode,
        categoryName: catName,
        isVerdura: Boolean(prod?.isVerdura),
        salePrice,
        cajaQty: effCaja,
        notaQty: effNota,
        totalQty: effTotal,
        estimatedUsd,
      });
    }

    rows.sort((a, b) => b.totalQty - a.totalQty);

    return {
      rows,
      totals: {
        productsCount: rows.length,
        cajaQty: Math.round(totalCaja * 1000) / 1000,
        notaQty: Math.round(totalNota * 1000) / 1000,
        totalQty: Math.round(totalQtySum * 1000) / 1000,
        estimatedUsd: Math.round(totalEstUsd * 100) / 100,
      },
    };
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

  function applyA2CatalogData({ items, meta, sales }) {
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

    const salesMeta = sales ? mergeSalesByDay(sales) : salesData.meta;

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
      salesMeta,
      verdurasItems: getA2VerdurasItems(),
      comparisonsUpdated: compsChanged,
    };
  }

  const app = express();
  app.use(cors());

  // Ruta de importacion masiva solo permitida desde la PC Principal (Servidor)
  app.post('/api/a2-catalog/import', express.json({ limit: '25mb' }), (req, res) => {
    if (!isLocalHostRequest(req)) {
      return res.status(403).json({
        error: 'Solo la PC Principal (Servidor) puede actualizar la data.',
      });
    }
    const { items, meta, sales } = req.body || {};
    if (!Array.isArray(items)) {
      return res.status(400).json({ error: 'Catálogo inválido' });
    }
    try {
      const result = applyA2CatalogData({ items, meta, sales });
      return res.json(result);
    } catch (err) {
      console.error('Error importing catalog:', err);
      return res.status(500).json({ error: 'No se pudo guardar el catálogo.' });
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
    broadcast({ type: 'state', payload: sanitizeStateForClient() });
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

    ws.send(JSON.stringify({ type: 'state', payload: sanitizeStateForClient() }));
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
    res.json(sanitizeStateForClient());
  });

  app.post('/api/seed', (req, res) => {
    const { products } = req.body || {};
    if (state.products.length === 0 && Array.isArray(products) && products.length > 0) {
      state.products = products;
      saveState();
      broadcastState();
    }
    res.json(sanitizeStateForClient());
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
    return res.json(sanitizeStateForClient());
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
    return res.json(sanitizeStateForClient());
  });

  app.delete('/api/movements/:id', (req, res) => {
    const { id } = req.params;
    state.movements = state.movements.filter((m) => m.id !== id);
    saveState();
    broadcastState();
    return res.json(sanitizeStateForClient());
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
    return res.json(sanitizeStateForClient());
  });

  app.delete('/api/costs/:id', (req, res) => {
    const { id } = req.params;
    state.costHistory = state.costHistory.filter((c) => c.id !== id);
    saveState();
    broadcastState();
    return res.json(sanitizeStateForClient());
  });

  app.post('/api/products', (req, res) => {
    const product = req.body;
    if (!product || !product.id || !product.name) {
      return res.status(400).json({ error: 'Producto inválido' });
    }
    if (state.products.some((p) => p.id === product.id)) {
      return res.json(sanitizeStateForClient());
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
    return res.json(sanitizeStateForClient());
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
    return res.json(sanitizeStateForClient());
  });

  app.delete('/api/products/:id', (req, res) => {
    const { id } = req.params;
    state.products = state.products.filter((p) => p.id !== id);
    saveState();
    broadcastState();
    return res.json(sanitizeStateForClient());
  });

  app.post('/api/products/reset', (req, res) => {
    const { products } = req.body || {};
    if (!Array.isArray(products)) {
      return res.status(400).json({ error: 'Lista de productos inválida' });
    }
    state.products = products;
    saveState();
    broadcastState();
    return res.json(sanitizeStateForClient());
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
    if (!isLocalHostRequest(req)) {
      return res.status(403).json({
        error: 'Solo la PC Principal (Servidor) puede actualizar la data.',
      });
    }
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
          id: `sync-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          productId: upd.productId,
          cost: Number(costNum.toFixed(2)),
          date: typeof upd.date === 'string' && upd.date.trim() ? upd.date.trim() : todayFallback,
          createdBy:
            typeof upd.createdBy === 'string' && upd.createdBy.trim()
              ? upd.createdBy.trim()
              : 'Sync data',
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

    return res.json({ state: sanitizeStateForClient(), updatedCount });
  });

  // Endpoints de Registro de Ventas diario sin duplicados (paginado estricto max 50)
  app.get('/api/sales/meta', (_req, res) => {
    res.json(salesData.meta || null);
  });

  app.get('/api/sales/summary', (req, res) => {
    const startDate = String(req.query.startDate || '').trim();
    const endDate = String(req.query.endDate || '').trim();
    const channel = ['caja', 'nota', 'all'].includes(String(req.query.channel || 'all'))
      ? String(req.query.channel || 'all')
      : 'all';
    const category = String(req.query.category || 'all').trim();
    const q = String(req.query.q || '').trim();
    const rawLimit = Number.parseInt(String(req.query.limit || '50'), 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(50, Math.max(1, rawLimit)) : 50;
    const rawPage = Number.parseInt(String(req.query.page || '1'), 10);

    const { rows, totals } = aggregateSalesRange({ startDate, endDate, channel, category, q });
    const total = rows.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const page = Number.isFinite(rawPage) && rawPage > 0 ? Math.min(rawPage, totalPages) : 1;
    const start = (page - 1) * limit;

    return res.json({
      items: rows.slice(start, start + limit),
      total,
      page,
      totalPages,
      limit,
      totals,
    });
  });

  app.get('/api/sales/export', (req, res) => {
    const startDate = String(req.query.startDate || '').trim();
    const endDate = String(req.query.endDate || '').trim();
    const channel = ['caja', 'nota', 'all'].includes(String(req.query.channel || 'all'))
      ? String(req.query.channel || 'all')
      : 'all';
    const category = String(req.query.category || 'all').trim();
    const q = String(req.query.q || '').trim();

    const { rows, totals } = aggregateSalesRange({ startDate, endDate, channel, category, q });
    return res.json({
      items: rows.slice(0, 5000),
      totals,
    });
  });

  app.get('/api/sales/by-codes', (req, res) => {
    const startDate = String(req.query.startDate || '').trim();
    const endDate = String(req.query.endDate || '').trim();
    const includeNotas = String(req.query.includeNotas ?? 'true') !== 'false';
    const rawCodes = String(req.query.codes || '');
    const codeList = rawCodes
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const codeSet = new Set(codeList);

    const result = {};
    for (const code of codeSet) {
      const prod = a2ByCode.get(code);
      result[code] = {
        code,
        name: prod?.name || '',
        salePrice: Number.isFinite(prod?.salePrice) ? prod.salePrice : 0,
        caja: 0,
        nota: 0,
        total: 0,
      };
    }

    const dayKeys = Object.keys(salesData.byDay);
    for (let i = 0; i < dayKeys.length; i += 1) {
      const day = dayKeys[i];
      if (startDate && day < startDate) continue;
      if (endDate && day > endDate) continue;
      const dayMap = salesData.byDay[day];
      if (!dayMap) continue;
      for (const code of codeSet) {
        const pair = dayMap[code];
        if (!Array.isArray(pair)) continue;
        result[code].caja += Number(pair[0]) || 0;
        result[code].nota += Number(pair[1]) || 0;
      }
    }

    for (const code of codeSet) {
      const entry = result[code];
      entry.caja = Math.round(entry.caja * 1000) / 1000;
      entry.nota = Math.round(entry.nota * 1000) / 1000;
      entry.total = Math.round((entry.caja + (includeNotas ? entry.nota : 0)) * 1000) / 1000;
    }

    return res.json(result);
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
    return res.json(sanitizeStateForClient());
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
    return res.json(sanitizeStateForClient());
  });

  app.delete('/api/comparisons/:id', (req, res) => {
    const { id } = req.params;
    state.priceComparisons = state.priceComparisons.filter((c) => c.id !== id);
    saveState();
    broadcastState();
    return res.json(sanitizeStateForClient());
  });

  // Endpoints de Cuadre de Carne
  app.post('/api/meat-reconciliations', (req, res) => {
    const rec = req.body;
    if (!rec || !rec.id) {
      return res.status(400).json({ error: 'Cuadre de carne inválido' });
    }
    const idx = state.meatReconciliations.findIndex((x) => x.id === rec.id);
    if (idx >= 0) {
      state.meatReconciliations[idx] = rec;
    } else {
      state.meatReconciliations = [rec, ...state.meatReconciliations];
    }
    saveState();
    broadcastState();
    return res.json(sanitizeStateForClient());
  });

  app.put('/api/meat-reconciliations/:id', (req, res) => {
    const { id } = req.params;
    const patch = req.body || {};
    const idx = state.meatReconciliations.findIndex((x) => x.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: 'Cuadre de carne no encontrado' });
    }
    state.meatReconciliations[idx] = {
      ...state.meatReconciliations[idx],
      ...patch,
      id,
      updatedAt: patch.updatedAt || new Date().toISOString(),
    };
    saveState();
    broadcastState();
    return res.json(sanitizeStateForClient());
  });

  app.delete('/api/meat-reconciliations/:id', (req, res) => {
    const { id } = req.params;
    state.meatReconciliations = state.meatReconciliations.filter((x) => x.id !== id);
    saveState();
    broadcastState();
    return res.json(sanitizeStateForClient());
  });

  app.put('/api/meat-cuts', (req, res) => {
    const { cuts } = req.body || {};
    if (!Array.isArray(cuts)) {
      return res.status(400).json({ error: 'Catálogo de cortes inválido' });
    }
    state.meatCutsCatalog = cuts;
    saveState();
    broadcastState();
    return res.json(sanitizeStateForClient());
  });

  // Endpoints de Usuarios, Contraseñas y Permisos (DESACTIVADO por defecto)
  app.get('/api/security', (_req, res) => {
    res.json(sanitizeSecurity(state.security));
  });

  app.put('/api/security/toggle', (req, res) => {
    if (!isLocalHostRequest(req)) {
      return res.status(403).json({
        error: 'Solo la PC Principal (Servidor) puede cambiar el control de acceso.',
      });
    }
    state.security = {
      ...state.security,
      enabled: Boolean(req.body?.enabled),
      updatedAt: new Date().toISOString(),
    };
    saveState();
    broadcastState();
    return res.json(sanitizeStateForClient());
  });

  app.post('/api/security/users', (req, res) => {
    if (!isLocalHostRequest(req)) {
      return res.status(403).json({
        error: 'Solo la PC Principal (Servidor) puede crear usuarios.',
      });
    }
    const { username, displayName, password, role, permissions, active } = req.body || {};
    const cleanUser = String(username || '').trim().toLowerCase();
    const cleanName = String(displayName || '').trim();
    const cleanPass = String(password || '');

    if (!cleanUser || cleanUser.length < 2) {
      return res.status(400).json({ error: 'El usuario debe tener al menos 2 caracteres.' });
    }
    if (!cleanPass || cleanPass.length < 4) {
      return res.status(400).json({ error: 'La contraseña debe tener al menos 4 caracteres.' });
    }
    if (state.security.users.some((u) => String(u.username).toLowerCase() === cleanUser)) {
      return res.status(409).json({ error: `El usuario "${cleanUser}" ya existe.` });
    }

    const userRole = role === 'admin' ? 'admin' : 'operator';
    const { salt, hash } = hashPassword(cleanPass);
    const newUser = {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      username: cleanUser,
      displayName: cleanName || cleanUser,
      role: userRole,
      active: active !== undefined ? Boolean(active) : true,
      permissions: normalizePermissions(
        permissions,
        userRole === 'admin' ? DEFAULT_ADMIN_PERMISSIONS : DEFAULT_OPERATOR_PERMISSIONS
      ),
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: new Date().toISOString(),
    };

    state.security = {
      ...state.security,
      users: [...state.security.users, newUser],
      updatedAt: new Date().toISOString(),
    };
    saveState();
    broadcastState();
    return res.json(sanitizeStateForClient());
  });

  app.put('/api/security/users/:id', (req, res) => {
    if (!isLocalHostRequest(req)) {
      return res.status(403).json({
        error: 'Solo la PC Principal (Servidor) puede editar usuarios.',
      });
    }
    const { id } = req.params;
    const idx = state.security.users.findIndex((u) => u.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }

    const current = state.security.users[idx];
    const { displayName, role, active, permissions, password } = req.body || {};
    const nextRole = role === 'admin' ? 'admin' : role === 'operator' ? 'operator' : current.role;
    const nextActive = active !== undefined ? Boolean(active) : current.active;

    // Proteger al menos 1 administrador activo
    const activeAdminsAfter = state.security.users.filter((u, i) => {
      const r = i === idx ? nextRole : u.role;
      const a = i === idx ? nextActive : u.active;
      return r === 'admin' && a;
    }).length;
    if (activeAdminsAfter === 0) {
      return res.status(400).json({ error: 'Debe quedar al menos un administrador activo.' });
    }

    const updated = {
      ...current,
      displayName: typeof displayName === 'string' && displayName.trim() ? displayName.trim() : current.displayName,
      role: nextRole,
      active: nextActive,
      permissions: permissions
        ? normalizePermissions(permissions, current.permissions || DEFAULT_OPERATOR_PERMISSIONS)
        : current.permissions,
    };

    if (typeof password === 'string' && password.length > 0) {
      if (password.length < 4) {
        return res.status(400).json({ error: 'La contraseña debe tener al menos 4 caracteres.' });
      }
      const { salt, hash } = hashPassword(password);
      updated.passwordSalt = salt;
      updated.passwordHash = hash;
    }

    const nextUsers = [...state.security.users];
    nextUsers[idx] = updated;
    state.security = {
      ...state.security,
      users: nextUsers,
      updatedAt: new Date().toISOString(),
    };
    saveState();
    broadcastState();
    return res.json(sanitizeStateForClient());
  });

  app.delete('/api/security/users/:id', (req, res) => {
    if (!isLocalHostRequest(req)) {
      return res.status(403).json({
        error: 'Solo la PC Principal (Servidor) puede eliminar usuarios.',
      });
    }
    const { id } = req.params;
    const target = state.security.users.find((u) => u.id === id);
    if (!target) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }
    const remaining = state.security.users.filter((u) => u.id !== id);
    if (remaining.filter((u) => u.role === 'admin' && u.active).length === 0) {
      return res.status(400).json({ error: 'No puedes eliminar al último administrador activo.' });
    }
    state.security = {
      ...state.security,
      users: remaining,
      updatedAt: new Date().toISOString(),
    };
    saveState();
    broadcastState();
    return res.json(sanitizeStateForClient());
  });

  app.post('/api/security/verify', (req, res) => {
    const cleanUser = String(req.body?.username || '').trim().toLowerCase();
    const cleanPass = String(req.body?.password || '');
    const found = state.security.users.find(
      (u) => String(u.username).toLowerCase() === cleanUser
    );
    if (!found || !found.active) {
      return res.status(401).json({ ok: false, error: 'Usuario o contraseña incorrectos.' });
    }
    if (!verifyPasswordHash(cleanPass, found.passwordSalt, found.passwordHash)) {
      return res.status(401).json({ ok: false, error: 'Usuario o contraseña incorrectos.' });
    }
    return res.json({ ok: true, user: sanitizeUser(found) });
  });

  app.post('/api/backup/restore', (req, res) => {
    const {
      products,
      movements,
      costHistory,
      priceComparisons,
      meatReconciliations,
      meatCutsCatalog,
    } = req.body || {};
    if (!Array.isArray(products) || !Array.isArray(movements)) {
      return res.status(400).json({ error: 'Respaldo inválido' });
    }
    state.products = products;
    state.movements = movements;
    state.costHistory = Array.isArray(costHistory) ? costHistory : [];
    if (Array.isArray(priceComparisons)) {
      state.priceComparisons = priceComparisons;
    }
    if (Array.isArray(meatReconciliations)) {
      state.meatReconciliations = meatReconciliations;
    }
    if (Array.isArray(meatCutsCatalog)) {
      state.meatCutsCatalog = meatCutsCatalog;
    }
    saveState();
    broadcastState();
    return res.json(sanitizeStateForClient());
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
        getSalesMeta: () => salesData.meta,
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
