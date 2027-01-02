const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const { WebSocketServer } = require('ws');

const DEFAULT_ADMIN_PERMISSIONS = {
  inicio: true,
  verdurasResumen: true,
  merma: true,
  recepcion: true,
  excel: true,
  historial: true,
  catalogo: true,
  comparacion: true,
  carne: true,
  ventas: true,
  auditoriaVentas: true,
  cuadreCaja: true,
  compras: true,
  productos: true,
  efectivo: true,
  usuarios: true,
  red: true,
  actualizarData: true,
};

const DEFAULT_OPERATOR_PERMISSIONS = {
  inicio: true,
  verdurasResumen: true,
  merma: true,
  recepcion: true,
  excel: true,
  historial: true,
  catalogo: true,
  comparacion: true,
  carne: false,
  ventas: false,
  auditoriaVentas: false,
  cuadreCaja: false,
  compras: false,
  productos: false,
  efectivo: false,
  usuarios: false,
  red: true,
  actualizarData: false,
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
    inicio: src.inicio !== undefined ? Boolean(src.inicio) : Boolean(fallback.inicio),
    verdurasResumen: src.verdurasResumen !== undefined ? Boolean(src.verdurasResumen) : Boolean(fallback.verdurasResumen),
    merma: src.merma !== undefined ? Boolean(src.merma) : Boolean(fallback.merma),
    recepcion: src.recepcion !== undefined ? Boolean(src.recepcion) : Boolean(fallback.recepcion),
    excel: src.excel !== undefined ? Boolean(src.excel) : Boolean(fallback.excel),
    historial: src.historial !== undefined ? Boolean(src.historial) : Boolean(fallback.historial),
    catalogo: src.catalogo !== undefined ? Boolean(src.catalogo) : Boolean(fallback.catalogo),
    comparacion: src.comparacion !== undefined ? Boolean(src.comparacion) : Boolean(fallback.comparacion),
    carne: src.carne !== undefined ? Boolean(src.carne) : Boolean(fallback.carne),
    ventas: src.ventas !== undefined ? Boolean(src.ventas) : Boolean(fallback.ventas),
    auditoriaVentas:
      src.auditoriaVentas !== undefined
        ? Boolean(src.auditoriaVentas)
        : Boolean(fallback.auditoriaVentas),
    cuadreCaja:
      src.cuadreCaja !== undefined ? Boolean(src.cuadreCaja) : Boolean(fallback.cuadreCaja),
    compras: src.compras !== undefined ? Boolean(src.compras) : Boolean(fallback.compras),
    productos: src.productos !== undefined ? Boolean(src.productos) : Boolean(fallback.productos),
    efectivo: src.efectivo !== undefined ? Boolean(src.efectivo) : Boolean(fallback.efectivo),
    usuarios: src.usuarios !== undefined ? Boolean(src.usuarios) : Boolean(fallback.usuarios),
    red: src.red !== undefined ? Boolean(src.red) : Boolean(fallback.red),
    actualizarData: src.actualizarData !== undefined ? Boolean(src.actualizarData) : Boolean(fallback.actualizarData),
  };
}

function createDefaultAdminUser() {
  const { salt, hash } = hashPassword('27425168');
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
  return {
    ...safe,
    allowedStoreIds: Array.isArray(safe.allowedStoreIds)
      ? safe.allowedStoreIds.filter((x) => typeof x === 'string' && x.trim())
      : [],
  };
}

const DEFAULT_STORES = [
  {
    id: 'europa',
    name: 'AUTOMERCADOS EUROPA C.A',
    shortName: 'Europa',
    color: 'emerald',
    isDefault: true,
    lastA2Folder: '',
  },
  {
    id: 'los-llanos',
    name: 'SUPERMERCADOS LOS LLANOS C.A',
    shortName: 'Los Llanos',
    color: 'sky',
    isDefault: false,
    lastA2Folder: '',
  },
];

const VALID_STORE_COLORS = ['emerald', 'sky', 'indigo', 'amber', 'rose', 'violet'];

function slugifyStoreId(name) {
  const base = normalizeText(name)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return base || `tienda-${Date.now()}`;
}

function readJsonMetaSafe(filePath, picker) {
  if (!fs.existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return picker(parsed);
  } catch {
    return null;
  }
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

const EMPRESA_KEYWORDS_RE =
  /\b(c\.?\s*a\.?|s\.?\s*a\.?|s\.?\s*r\.?\s*l\.?|f\.?\s*p\.?|inversiones|distribuidora|comercial|comercializadora|supermercado|automercado|mercado|abasto|bodegon|frigorifico|carniceria|charcuteria|corporacion|grupo|empresa|industrias|alimentos|importadora|exportadora|mayorista|restaurante|restaurant|hotel|panaderia|farmacia|clinica|ferreteria|agropecuaria|cooperativa|fundacion|alcaldia|instituto|sucursal|tienda|deposito)\b/i;

function classifyClientEntity(name, rif, notasCount = 0) {
  const cleanRif = String(rif || '').trim().toUpperCase();
  if (/^[JGC]/.test(cleanRif)) return 'empresa';
  if (notasCount > 0) return 'empresa';
  const normName = normalizeText(name || '');
  if (normName && EMPRESA_KEYWORDS_RE.test(normName)) return 'empresa';
  return 'cliente';
}

function round2(n) {
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function round3(n) {
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 1000) / 1000;
}

function round4(n) {
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}

function createStoreRuntime({
  storeId,
  storeDir,
  getGlobalState,
  saveGlobalState,
  getEnrichedStores,
  broadcastToStore,
  broadcastAllStores,
  broadcastStoresUpdated,
}) {
  fs.mkdirSync(storeDir, { recursive: true });
  const dataFile = path.join(storeDir, 'mercado-data.json');
  const tempFile = path.join(storeDir, 'mercado-data.tmp.json');
  const a2File = path.join(storeDir, 'a2-catalog.json');
  const a2TempFile = path.join(storeDir, 'a2-catalog.tmp.json');
  const salesFile = path.join(storeDir, 'sales-history.json');
  const salesTempFile = path.join(storeDir, 'sales-history.tmp.json');
  const salesDocsFile = path.join(storeDir, 'sales-docs.json');
  const salesDocsTempFile = path.join(storeDir, 'sales-docs.tmp.json');
  const productHistFile = path.join(storeDir, 'product-history.json');
  const productHistTempFile = path.join(storeDir, 'product-history.tmp.json');
  const registerClosuresFile = path.join(storeDir, 'register-closures.json');
  const registerClosuresTempFile = path.join(storeDir, 'register-closures.tmp.json');
  const purchasesDocsFile = path.join(storeDir, 'purchases-docs.json');
  const purchasesDocsTempFile = path.join(storeDir, 'purchases-docs.tmp.json');
  const productCostHistFile = path.join(storeDir, 'product-cost-history.json');
  const productCostHistTempFile = path.join(storeDir, 'product-cost-history.tmp.json');

  let state = {
    products: [],
    movements: [],
    costHistory: [],
    priceComparisons: [],
    meatReconciliations: [],
    meatCutsCatalog: [],
    exchangeRates: {},
    excludedSalesDocs: {},
    registerReconciliations: {},
    paymentMethodLabels: {},
    updatedAt: new Date().toISOString(),
  };

  let shouldSaveAfterBoot = false;
  if (fs.existsSync(dataFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
      state = {
        products: Array.isArray(parsed.products) ? parsed.products : [],
        movements: Array.isArray(parsed.movements) ? parsed.movements : [],
        costHistory: Array.isArray(parsed.costHistory) ? parsed.costHistory : [],
        priceComparisons: Array.isArray(parsed.priceComparisons) ? parsed.priceComparisons : [],
        meatReconciliations: Array.isArray(parsed.meatReconciliations) ? parsed.meatReconciliations : [],
        meatCutsCatalog: Array.isArray(parsed.meatCutsCatalog) ? parsed.meatCutsCatalog : [],
        exchangeRates:
          parsed.exchangeRates && typeof parsed.exchangeRates === 'object' && !Array.isArray(parsed.exchangeRates)
            ? parsed.exchangeRates
            : {},
        excludedSalesDocs:
          parsed.excludedSalesDocs &&
          typeof parsed.excludedSalesDocs === 'object' &&
          !Array.isArray(parsed.excludedSalesDocs)
            ? parsed.excludedSalesDocs
            : {},
        registerReconciliations:
          parsed.registerReconciliations &&
          typeof parsed.registerReconciliations === 'object' &&
          !Array.isArray(parsed.registerReconciliations)
            ? parsed.registerReconciliations
            : {},
        paymentMethodLabels:
          parsed.paymentMethodLabels &&
          typeof parsed.paymentMethodLabels === 'object' &&
          !Array.isArray(parsed.paymentMethodLabels)
            ? parsed.paymentMethodLabels
            : {},
        updatedAt: parsed.updatedAt || new Date().toISOString(),
      };
    } catch (err) {
      console.error(`Error reading mercado-data.json for store ${storeId}, starting fresh:`, err);
    }
  }

  function sanitizeStateForClient() {
    const g = getGlobalState();
    return {
      ...state,
      cashMarkets: g.cashMarkets,
      cashMovements: g.cashMovements,
      security: sanitizeSecurity(g.security),
      stores: getEnrichedStores(),
      activeStoreId: storeId,
    };
  }

  function broadcast(messageObj) {
    broadcastToStore(storeId, { ...messageObj, storeId });
  }

  function broadcastState() {
    broadcast({ type: 'state', payload: sanitizeStateForClient() });
  }

  // Diccionario historico de nombres de productos (nunca borra codigos viejos)
  let historicalProducts = Object.create(null);
  if (fs.existsSync(productHistFile)) {
    try {
      const parsedHist = JSON.parse(fs.readFileSync(productHistFile, 'utf8'));
      if (parsedHist && typeof parsedHist === 'object') {
        historicalProducts = Object.assign(Object.create(null), parsedHist);
      }
    } catch (err) {
      console.error('Error reading product-history.json:', err);
    }
  }

  function saveProductHistoryToDisk() {
    fs.writeFileSync(productHistTempFile, JSON.stringify(historicalProducts), 'utf8');
    fs.renameSync(productHistTempFile, productHistFile);
  }

  function mergeHistoricalProducts(items) {
    if (!Array.isArray(items) || items.length === 0) return;
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (!item || !item.code || !item.name) continue;
      historicalProducts[item.code] = {
        name: item.name,
        categoryCode: item.categoryCode || 'SIN_CAT',
        categoryName: item.categoryName || 'SIN CATEGORIA',
        isVerdura: Boolean(item.isVerdura),
        isExempt: item.isExempt !== false,
        taxRate: Number.isFinite(item.taxRate) ? item.taxRate : 0,
        salePriceBase: Number.isFinite(item.salePriceBase)
          ? item.salePriceBase
          : Number.isFinite(item.salePrice)
            ? item.salePrice
            : 0,
        salePrice: Number.isFinite(item.salePrice) ? item.salePrice : 0,
        cost: Number.isFinite(item.cost) ? item.cost : 0,
      };
    }
    saveProductHistoryToDisk();
  }

  function shiftIsoDate(isoDate, deltaDays) {
    if (typeof isoDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
    const ms = Date.parse(`${isoDate}T00:00:00.000Z`);
    if (!Number.isFinite(ms)) return isoDate;
    return new Date(ms + deltaDays * 86_400_000).toISOString().slice(0, 10);
  }

  // Historial de documentos (Facturas + Notas de Entrega con cliente destino)
  const salesDocsMap = new Map();
  let migratedSalesDocsFromV1 = false;
  if (fs.existsSync(salesDocsFile)) {
    try {
      const parsedDocs = JSON.parse(fs.readFileSync(salesDocsFile, 'utf8'));
      if (Array.isArray(parsedDocs)) {
        // Migracion unica desde v1.0.9 (array plano): corrige el desfase de +1 dia de SOperacionInv
        for (let i = 0; i < parsedDocs.length; i += 1) {
          const d = parsedDocs[i];
          if (d && d.key) {
            salesDocsMap.set(d.key, {
              ...d,
              date: shiftIsoDate(d.date, -1),
            });
          }
        }
        migratedSalesDocsFromV1 = true;
      } else if (parsedDocs && parsedDocs.version === 2 && Array.isArray(parsedDocs.docs)) {
        for (let i = 0; i < parsedDocs.docs.length; i += 1) {
          const d = parsedDocs.docs[i];
          if (d && d.key) salesDocsMap.set(d.key, d);
        }
      }
    } catch (err) {
      console.error('Error reading sales-docs.json:', err);
    }
  }

  function saveSalesDocsToDisk() {
    const payload = {
      version: 2,
      docs: Array.from(salesDocsMap.values()),
    };
    fs.writeFileSync(salesDocsTempFile, JSON.stringify(payload), 'utf8');
    fs.renameSync(salesDocsTempFile, salesDocsFile);
  }

  if (migratedSalesDocsFromV1) {
    try {
      saveSalesDocsToDisk();
    } catch (err) {
      console.error('Error migrating sales-docs.json to v2:', err);
    }
  }

  function mergeSalesDocs(incomingDocs, coveredCajaDates, coveredNotaDates) {
    if (!Array.isArray(incomingDocs)) return;
    const cajaDatesToReplace = new Set();
    const notaDatesToReplace = new Set();

    if (coveredCajaDates && typeof coveredCajaDates[Symbol.iterator] === 'function') {
      for (const dt of coveredCajaDates) {
        if (typeof dt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dt)) {
          cajaDatesToReplace.add(dt);
        }
      }
    }
    if (coveredNotaDates && typeof coveredNotaDates[Symbol.iterator] === 'function') {
      for (const dt of coveredNotaDates) {
        if (typeof dt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dt)) {
          notaDatesToReplace.add(dt);
        }
      }
    }
    for (let i = 0; i < incomingDocs.length; i += 1) {
      const d = incomingDocs[i];
      if (!d || typeof d.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d.date)) continue;
      if (d.channel === 'caja') cajaDatesToReplace.add(d.date);
      else if (d.channel === 'nota') notaDatesToReplace.add(d.date);
    }

    // Guardar exclusiones manuales por firma (canal|fecha|docNumber) antes de reemplazar,
    // para migrarlas automaticamente si un documento cambia de llave legacy a llave con fecha.
    const removedExclusionsBySig = new Map();
    for (const [key, existing] of salesDocsMap.entries()) {
      if (!existing) continue;
      const shouldDelete =
        existing.channel === 'caja'
          ? cajaDatesToReplace.has(existing.date)
          : existing.channel === 'nota'
            ? notaDatesToReplace.has(existing.date)
            : cajaDatesToReplace.has(existing.date) || notaDatesToReplace.has(existing.date);
      if (!shouldDelete) continue;

      if (state.excludedSalesDocs && state.excludedSalesDocs[key]) {
        const sig = `${existing.channel}|${existing.date}|${String(existing.docNumber || '').trim()}`;
        removedExclusionsBySig.set(sig, {
          oldKey: key,
          record: state.excludedSalesDocs[key],
        });
      }
      salesDocsMap.delete(key);
    }

    let exclusionsMigrated = false;
    for (let i = 0; i < incomingDocs.length; i += 1) {
      const d = incomingDocs[i];
      if (d && d.key && Array.isArray(d.lines) && d.date) {
        salesDocsMap.set(d.key, d);
        const sig = `${d.channel}|${d.date}|${String(d.docNumber || '').trim()}`;
        const prevEx = removedExclusionsBySig.get(sig);
        if (prevEx && prevEx.oldKey !== d.key) {
          if (!state.excludedSalesDocs) state.excludedSalesDocs = {};
          state.excludedSalesDocs[d.key] = { ...prevEx.record, key: d.key };
          delete state.excludedSalesDocs[prevEx.oldKey];
          exclusionsMigrated = true;
        }
      }
    }
    if (exclusionsMigrated) {
      saveState();
    }
    saveSalesDocsToDisk();
  }

  // Historial diario de ventas (Caja + Notas de entrega) separado y sin duplicados
  let salesData = {
    byDay: {},
    ratesByDay: {},
    meta: null,
  };

  if (fs.existsSync(salesFile)) {
    try {
      const parsedSales = JSON.parse(fs.readFileSync(salesFile, 'utf8'));
      if (parsedSales && parsedSales.byDay && typeof parsedSales.byDay === 'object') {
        salesData = {
          byDay: parsedSales.byDay,
          ratesByDay:
            parsedSales.ratesByDay && typeof parsedSales.ratesByDay === 'object' && !Array.isArray(parsedSales.ratesByDay)
              ? parsedSales.ratesByDay
              : {},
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

  // Cierres de caja (SCierresCaja) y catalogos de formas de pago / bancos / usuarios a2
  let registerClosuresData = {
    version: 1,
    closures: [],
    paymentCatalog: [],
    banks: {},
    a2Users: {},
    hasPaymentBlobs: false,
  };

  if (fs.existsSync(registerClosuresFile)) {
    try {
      const parsedRc = JSON.parse(fs.readFileSync(registerClosuresFile, 'utf8'));
      if (parsedRc && typeof parsedRc === 'object') {
        registerClosuresData = {
          version: 1,
          closures: Array.isArray(parsedRc.closures) ? parsedRc.closures : [],
          paymentCatalog: Array.isArray(parsedRc.paymentCatalog) ? parsedRc.paymentCatalog : [],
          banks: parsedRc.banks && typeof parsedRc.banks === 'object' ? parsedRc.banks : {},
          a2Users: parsedRc.a2Users && typeof parsedRc.a2Users === 'object' ? parsedRc.a2Users : {},
          hasPaymentBlobs: Boolean(parsedRc.hasPaymentBlobs),
        };
      }
    } catch (err) {
      console.error('Error reading register-closures.json:', err);
    }
  }

  function saveRegisterClosuresToDisk() {
    fs.writeFileSync(registerClosuresTempFile, JSON.stringify(registerClosuresData), 'utf8');
    fs.renameSync(registerClosuresTempFile, registerClosuresFile);
  }

  function mergeRegisterClosures(incomingSales) {
    if (!incomingSales || typeof incomingSales !== 'object') return;
    let changed = false;

    if (Array.isArray(incomingSales.closures) && incomingSales.closures.length > 0) {
      const incomingDates = new Set(
        incomingSales.closures
          .map((c) => c && c.date)
          .filter((d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d))
      );
      const preserved = registerClosuresData.closures.filter(
        (c) => c && !incomingDates.has(c.date)
      );
      const nextMap = new Map();
      for (let i = 0; i < preserved.length; i += 1) {
        if (preserved[i].key) nextMap.set(preserved[i].key, preserved[i]);
      }
      for (let i = 0; i < incomingSales.closures.length; i += 1) {
        const c = incomingSales.closures[i];
        if (c && c.key) nextMap.set(c.key, c);
      }
      registerClosuresData.closures = Array.from(nextMap.values());
      changed = true;
    }

    if (Array.isArray(incomingSales.paymentCatalog) && incomingSales.paymentCatalog.length > 0) {
      const catMap = new Map();
      for (let i = 0; i < registerClosuresData.paymentCatalog.length; i += 1) {
        const m = registerClosuresData.paymentCatalog[i];
        if (m && m.key) catMap.set(m.key, m);
      }
      for (let i = 0; i < incomingSales.paymentCatalog.length; i += 1) {
        const m = incomingSales.paymentCatalog[i];
        if (m && m.key) catMap.set(m.key, m);
      }
      registerClosuresData.paymentCatalog = Array.from(catMap.values());
      changed = true;
    }

    if (incomingSales.banks && typeof incomingSales.banks === 'object' && Object.keys(incomingSales.banks).length > 0) {
      registerClosuresData.banks = { ...registerClosuresData.banks, ...incomingSales.banks };
      changed = true;
    }

    if (incomingSales.a2Users && typeof incomingSales.a2Users === 'object' && Object.keys(incomingSales.a2Users).length > 0) {
      registerClosuresData.a2Users = { ...registerClosuresData.a2Users, ...incomingSales.a2Users };
      changed = true;
    }

    if (incomingSales.hasPaymentBlobs && !registerClosuresData.hasPaymentBlobs) {
      registerClosuresData.hasPaymentBlobs = true;
      changed = true;
    }

    if (changed) {
      saveRegisterClosuresToDisk();
    }
  }

  function getMergedRatesMap() {
    const merged = Object.create(null);
    const autoKeys = Object.keys(salesData.ratesByDay || {});
    for (let i = 0; i < autoKeys.length; i += 1) {
      const k = autoKeys[i];
      const v = Number(salesData.ratesByDay[k]);
      if (/^\d{4}-\d{2}-\d{2}$/.test(k) && Number.isFinite(v) && v > 0) {
        merged[k] = round2(v);
      }
    }
    const manualKeys = Object.keys(state.exchangeRates || {});
    for (let i = 0; i < manualKeys.length; i += 1) {
      const k = manualKeys[i];
      const v = Number(state.exchangeRates[k]);
      if (/^\d{4}-\d{2}-\d{2}$/.test(k) && Number.isFinite(v) && v > 0) {
        merged[k] = round2(v);
      }
    }
    return merged;
  }

  function resolveRateForDate(dateStr, docRate = 0) {
    const manual = state.exchangeRates && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
      ? Number(state.exchangeRates[dateStr])
      : 0;
    if (Number.isFinite(manual) && manual > 0) return round2(manual);

    const dRate = Number(docRate);
    if (Number.isFinite(dRate) && dRate > 1) return round2(dRate);

    const auto = salesData.ratesByDay && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
      ? Number(salesData.ratesByDay[dateStr])
      : 0;
    if (Number.isFinite(auto) && auto > 1) return round2(auto);

    const merged = getMergedRatesMap();
    const keys = Object.keys(merged).sort();
    if (keys.length === 0) return 0;

    let bestPrior = '';
    for (let i = 0; i < keys.length; i += 1) {
      if (keys[i] <= dateStr) bestPrior = keys[i];
      else break;
    }
    if (bestPrior) return merged[bestPrior];
    return merged[keys[0]] || 0;
  }

  function mergeSalesByDay(incomingSales) {
    if (!incomingSales || !incomingSales.byDay || typeof incomingSales.byDay !== 'object') {
      return salesData.meta;
    }

    // Blindaje de cierre de periodo: detectar que fechas realmente traen Caja vs Notas.
    // Si a2Softway arrastra Notas de Entrega viejas de un periodo cerrado (con Caja en 0),
    // preservamos intactas las ventas y facturas de Caja ya guardadas de esos dias.
    const cajaDatesSet = new Set();
    const notaDatesSet = new Set();
    const incomingDates = Object.keys(incomingSales.byDay);

    for (let i = 0; i < incomingDates.length; i += 1) {
      const dateKey = incomingDates[i];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
      const bucket = incomingSales.byDay[dateKey];
      if (!bucket || typeof bucket !== 'object') continue;
      const codes = Object.keys(bucket);
      for (let j = 0; j < codes.length; j += 1) {
        const row = bucket[codes[j]];
        if (!Array.isArray(row)) continue;
        if ((Number(row[0]) || 0) > 0 || (Number(row[2]) || 0) > 0 || (Number(row[4]) || 0) > 0) {
          cajaDatesSet.add(dateKey);
        }
        if ((Number(row[1]) || 0) > 0 || (Number(row[3]) || 0) > 0 || (Number(row[7]) || 0) > 0) {
          notaDatesSet.add(dateKey);
        }
      }
    }
    if (Array.isArray(incomingSales.docs)) {
      for (let i = 0; i < incomingSales.docs.length; i += 1) {
        const d = incomingSales.docs[i];
        if (!d || typeof d.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d.date)) continue;
        if (d.channel === 'caja') cajaDatesSet.add(d.date);
        else if (d.channel === 'nota') notaDatesSet.add(d.date);
      }
    }

    for (let i = 0; i < incomingDates.length; i += 1) {
      const dateKey = incomingDates[i];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
      const incomingBucket = incomingSales.byDay[dateKey];
      if (!incomingBucket || typeof incomingBucket !== 'object') continue;

      if (cajaDatesSet.has(dateKey)) {
        // Dia con actividad de Caja en el archivo nuevo: reemplazo normal del dia
        salesData.byDay[dateKey] = incomingBucket;
      } else if (salesData.byDay[dateKey] && typeof salesData.byDay[dateKey] === 'object') {
        // Dia de periodo cerrado que solo trae Notas arrastradas: conservar Caja intacta
        const existingBucket = salesData.byDay[dateKey];
        const mergedBucket = {};
        const allCodes = new Set([
          ...Object.keys(existingBucket),
          ...Object.keys(incomingBucket),
        ]);
        for (const code of allCodes) {
          const exRow = Array.isArray(existingBucket[code]) ? existingBucket[code] : null;
          const inRow = Array.isArray(incomingBucket[code]) ? incomingBucket[code] : null;
          const caja0 = exRow ? Number(exRow[0]) || 0 : 0;
          const caja2 = exRow ? Number(exRow[2]) || 0 : 0;
          const caja4 = exRow ? Number(exRow[4]) || 0 : 0;
          const caja5 = exRow ? Number(exRow[5]) || 0 : 0;
          const caja6 = exRow ? Number(exRow[6]) || 0 : 0;
          const caja10 = exRow ? Number(exRow[10]) || 0 : 0;

          const nota1 = inRow ? Number(inRow[1]) || 0 : 0;
          const nota3 = inRow ? Number(inRow[3]) || 0 : 0;
          const nota7 = inRow ? Number(inRow[7]) || 0 : 0;
          const nota8 = inRow ? Number(inRow[8]) || 0 : 0;
          const nota9 = inRow ? Number(inRow[9]) || 0 : 0;

          if (
            caja0 !== 0 || caja2 !== 0 || caja4 !== 0 ||
            nota1 !== 0 || nota3 !== 0 || nota7 !== 0
          ) {
            mergedBucket[code] = [
              caja0, nota1, caja2, nota3, caja4,
              caja5, caja6, nota7, nota8, nota9, caja10,
            ];
          }
        }
        salesData.byDay[dateKey] = mergedBucket;
      } else {
        salesData.byDay[dateKey] = incomingBucket;
      }
    }

    if (incomingSales.ratesByDay && typeof incomingSales.ratesByDay === 'object') {
      if (!salesData.ratesByDay) salesData.ratesByDay = {};
      const rDates = Object.keys(incomingSales.ratesByDay);
      for (let i = 0; i < rDates.length; i += 1) {
        const dt = rDates[i];
        const val = Number(incomingSales.ratesByDay[dt]);
        if (/^\d{4}-\d{2}-\d{2}$/.test(dt) && Number.isFinite(val) && val > 1) {
          salesData.ratesByDay[dt] = round2(val);
        }
      }
    }

    if (Array.isArray(incomingSales.docs)) {
      mergeSalesDocs(incomingSales.docs, cajaDatesSet, notaDatesSet);
    }

    mergeRegisterClosures(incomingSales);

    const allDates = Object.keys(salesData.byDay).sort();
    const nowIso = new Date().toISOString();
    salesData.meta = {
      totalDays: allDates.length,
      totalDocs: salesDocsMap.size,
      totalClosures: registerClosuresData.closures.length,
      hasPaymentBlobs: Boolean(registerClosuresData.hasPaymentBlobs),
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

  function resolveProductInfo(code) {
    return a2ByCode.get(code) || historicalProducts[code] || null;
  }

  function resolveDocCurrency(doc) {
    if (doc && (doc.currency === 'USD' || doc.currency === 'BS')) return doc.currency;
    return doc && doc.channel === 'nota' && Number(doc.exchangeRate) > 1 ? 'USD' : 'BS';
  }

  function hasManualRateForDate(dateStr) {
    if (!dateStr || !state.exchangeRates || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
    const v = Number(state.exchangeRates[dateStr]);
    return Number.isFinite(v) && v > 0;
  }

  function getDocExclusion(key) {
    if (!key || !state.excludedSalesDocs) return null;
    const rec = state.excludedSalesDocs[key];
    return rec && typeof rec === 'object' ? rec : null;
  }

  function computeDocDetailData(doc) {
    const isNota = doc.channel === 'nota';
    const isV3 = Number(doc.v) >= 3;
    const currency = resolveDocCurrency(doc);
    const rate = resolveRateForDate(doc.date, doc.exchangeRate);

    let totalQty = 0;
    let linesBaseBsSum = 0;
    let linesIvaBsSum = 0;
    let linesFinalBsSum = 0;
    let linesTaxableBaseBsSum = 0;
    let linesBaseUsdSum = 0;
    let linesIvaUsdSum = 0;
    let linesFinalUsdSum = 0;
    let linesTaxableBaseUsdSum = 0;

    const rawLines = Array.isArray(doc.lines) ? doc.lines : [];
    const lines = rawLines.map((line) => {
      const code = line[0];
      const qty = line[1];
      const unitBaseRawInput = Number(line[2]) > 0 ? Number(line[2]) : 0;
      const prod = resolveProductInfo(code);
      const qNum = Number(qty) || 0;
      const fallbackUsd = isNota ? Number(prod?.cost) || 0 : Number(prod?.salePriceBase ?? prod?.salePrice) || 0;

      const hasTupleTax = line.length >= 5;
      const taxRate = hasTupleTax
        ? Number(line[4]) > 0
          ? round2(Number(line[4]))
          : 0
        : isV3
          ? 0
          : prod && prod.isExempt === false && Number(prod.taxRate) > 0
            ? round2(Number(prod.taxRate))
            : 0;
      const isExempt = taxRate <= 0;
      const unitIvaRawInput = hasTupleTax && Number(line[3]) > 0 ? Number(line[3]) : 0;

      let unitBaseUsd = 0;
      let unitBaseBs = 0;
      let unitIvaUsd = 0;
      let unitIvaBs = 0;
      let subtotalBaseUsd = 0;
      let subtotalBaseBs = 0;
      let subtotalIvaUsd = 0;
      let subtotalIvaBs = 0;
      let subtotalTotalUsd = 0;
      let subtotalTotalBs = 0;

      if (currency === 'USD') {
        const effUnitBaseUsd = unitBaseRawInput > 0 ? unitBaseRawInput : fallbackUsd;
        const effUnitIvaUsd = unitIvaRawInput;
        unitBaseUsd = round2(effUnitBaseUsd);
        unitIvaUsd = round2(effUnitIvaUsd);
        subtotalBaseUsd = round2(qNum * effUnitBaseUsd);
        subtotalIvaUsd = round2(qNum * effUnitIvaUsd);
        subtotalTotalUsd = isNota ? subtotalBaseUsd : round2(subtotalBaseUsd + subtotalIvaUsd);

        unitBaseBs = rate > 0 ? round2(effUnitBaseUsd * rate) : 0;
        unitIvaBs = rate > 0 ? round2(effUnitIvaUsd * rate) : 0;
        subtotalBaseBs = rate > 0 ? round2(subtotalBaseUsd * rate) : 0;
        subtotalIvaBs = rate > 0 ? round2(subtotalIvaUsd * rate) : 0;
        subtotalTotalBs = isNota ? subtotalBaseBs : round2(subtotalBaseBs + subtotalIvaBs);
      } else {
        const effUnitBaseBs =
          unitBaseRawInput > 0
            ? unitBaseRawInput
            : rate > 0 && fallbackUsd > 0
              ? fallbackUsd * rate
              : 0;
        const effUnitIvaBs = unitIvaRawInput;
        unitBaseBs = round2(effUnitBaseBs);
        unitIvaBs = round2(effUnitIvaBs);
        subtotalBaseBs = round2(qNum * effUnitBaseBs);
        subtotalIvaBs = round2(qNum * effUnitIvaBs);
        subtotalTotalBs = isNota ? subtotalBaseBs : round2(subtotalBaseBs + subtotalIvaBs);

        unitBaseUsd = rate > 0 && effUnitBaseBs > 0 ? round2(effUnitBaseBs / rate) : round2(fallbackUsd);
        unitIvaUsd = rate > 0 && effUnitIvaBs > 0 ? round2(effUnitIvaBs / rate) : 0;
        subtotalBaseUsd = rate > 0 && subtotalBaseBs > 0 ? round2(subtotalBaseBs / rate) : round2(qNum * unitBaseUsd);
        subtotalIvaUsd = rate > 0 && subtotalIvaBs > 0 ? round2(subtotalIvaBs / rate) : 0;
        subtotalTotalUsd = isNota ? subtotalBaseUsd : round2(subtotalBaseUsd + subtotalIvaUsd);
      }

      totalQty += qNum;
      linesBaseBsSum += subtotalBaseBs;
      linesIvaBsSum += subtotalIvaBs;
      linesFinalBsSum += subtotalBaseBs + subtotalIvaBs;
      linesBaseUsdSum += subtotalBaseUsd;
      linesIvaUsdSum += subtotalIvaUsd;
      linesFinalUsdSum += subtotalBaseUsd + subtotalIvaUsd;
      if (!isExempt) {
        linesTaxableBaseBsSum += subtotalBaseBs;
        linesTaxableBaseUsdSum += subtotalBaseUsd;
      }

      return {
        code,
        name: prod?.name || `Producto ${code}`,
        categoryName: prod?.categoryName || 'SIN CATEGORIA',
        qty: qNum,
        isExempt,
        taxRate,
        unitBaseUsd,
        unitBaseBs,
        unitIvaUsd,
        unitIvaBs,
        subtotalBaseUsd,
        subtotalBaseBs,
        subtotalIvaUsd,
        subtotalIvaBs,
        subtotalTotalUsd,
        subtotalTotalBs,
        // Campos retrocompatibles (Notas = costo base SIN IVA; Caja = precio base + IVA aparte)
        unitPrice: unitBaseUsd,
        subtotal: subtotalTotalUsd,
        unitPriceUsd: unitBaseUsd,
        unitPriceBs: unitBaseBs,
        subtotalUsd: subtotalTotalUsd,
        subtotalBs: subtotalTotalBs,
      };
    });

    const hdrBruto = Number(doc.totalBruto) || 0;
    const hdrBaseImp = Number(doc.baseImponible) || 0;
    const hdrIva = Number(doc.ivaAmount) || 0;
    const hdrNeto = Number(doc.totalNeto) || 0;
    const hdrIgtf = Number(doc.igtfAmount) || 0;

    let baseBs = 0;
    let taxableBaseBs = 0;
    let exemptBs = 0;
    let ivaBs = 0;
    let igtfBs = 0;
    let totalBs = 0;

    let baseUsd = 0;
    let taxableBaseUsd = 0;
    let exemptUsd = 0;
    let ivaUsd = 0;
    let igtfUsd = 0;
    let totalUsd = 0;

    if (isNota) {
      // Notas de Entrega: el TOTAL se valora a COSTO BASE SIN IVA; el IVA se desglosa aparte
      if (currency === 'USD') {
        baseUsd = round2(hdrBruto > 0 ? hdrBruto : linesBaseUsdSum > 0 ? linesBaseUsdSum : hdrNeto);
        ivaUsd = round2(hdrIva > 0 ? hdrIva : linesIvaUsdSum);
        taxableBaseUsd = round2(hdrBaseImp > 0 ? hdrBaseImp : linesTaxableBaseUsdSum);
        exemptUsd = round2(Math.max(0, baseUsd - taxableBaseUsd));
        totalUsd = baseUsd;
        igtfUsd = 0;

        baseBs = rate > 0 ? round2(baseUsd * rate) : 0;
        taxableBaseBs = rate > 0 ? round2(taxableBaseUsd * rate) : 0;
        exemptBs = rate > 0 ? round2(Math.max(0, baseBs - taxableBaseBs)) : 0;
        ivaBs = rate > 0 ? round2(ivaUsd * rate) : 0;
        igtfBs = 0;
        totalBs = baseBs;
      } else {
        baseBs = round2(hdrBruto > 0 ? hdrBruto : linesBaseBsSum > 0 ? linesBaseBsSum : hdrNeto);
        ivaBs = round2(hdrIva > 0 ? hdrIva : linesIvaBsSum);
        taxableBaseBs = round2(hdrBaseImp > 0 ? hdrBaseImp : linesTaxableBaseBsSum);
        exemptBs = round2(Math.max(0, baseBs - taxableBaseBs));
        totalBs = baseBs;
        igtfBs = 0;

        baseUsd = rate > 0 ? round2(baseBs / rate) : round2(linesBaseUsdSum);
        taxableBaseUsd = rate > 0 ? round2(taxableBaseBs / rate) : round2(linesTaxableBaseUsdSum);
        exemptUsd = round2(Math.max(0, baseUsd - taxableBaseUsd));
        ivaUsd = rate > 0 ? round2(ivaBs / rate) : round2(linesIvaUsdSum);
        igtfUsd = 0;
        totalUsd = baseUsd;
      }
    } else if (currency === 'USD') {
      const netoUsd = round2(hdrNeto > 0 ? hdrNeto : linesFinalUsdSum);
      baseUsd = round2(hdrBruto > 0 ? hdrBruto : hdrIva > 0 ? Math.max(0, netoUsd - hdrIva) : linesBaseUsdSum);
      ivaUsd = round2(hdrIva > 0 ? hdrIva : Math.max(0, netoUsd - baseUsd));
      taxableBaseUsd = round2(hdrBaseImp > 0 ? hdrBaseImp : linesTaxableBaseUsdSum);
      exemptUsd = round2(Math.max(0, baseUsd - taxableBaseUsd));
      igtfUsd = round2(hdrIgtf);
      totalUsd = round2(netoUsd + igtfUsd);

      baseBs = rate > 0 ? round2(baseUsd * rate) : 0;
      taxableBaseBs = rate > 0 ? round2(taxableBaseUsd * rate) : 0;
      exemptBs = rate > 0 ? round2(Math.max(0, baseBs - taxableBaseBs)) : 0;
      ivaBs = rate > 0 ? round2(ivaUsd * rate) : 0;
      igtfBs = rate > 0 ? round2(igtfUsd * rate) : 0;
      totalBs = rate > 0 ? round2(totalUsd * rate) : 0;
    } else {
      // Facturas de Caja (BS): Base + IVA + IGTF 3% = Total exacto de A2
      const netoBs = round2(hdrNeto > 0 ? hdrNeto : linesFinalBsSum);
      baseBs = round2(hdrBruto > 0 ? hdrBruto : hdrIva > 0 ? Math.max(0, netoBs - hdrIva) : linesBaseBsSum);
      ivaBs = round2(hdrIva > 0 ? hdrIva : Math.max(0, netoBs - baseBs));
      taxableBaseBs = round2(hdrBaseImp > 0 ? hdrBaseImp : linesTaxableBaseBsSum);
      exemptBs = round2(Math.max(0, baseBs - taxableBaseBs));
      igtfBs = round2(hdrIgtf);
      totalBs = round2(netoBs + igtfBs);

      baseUsd = rate > 0 ? round2(baseBs / rate) : round2(linesBaseUsdSum);
      taxableBaseUsd = rate > 0 ? round2(taxableBaseBs / rate) : round2(linesTaxableBaseUsdSum);
      exemptUsd = round2(Math.max(0, baseUsd - taxableBaseUsd));
      ivaUsd = rate > 0 ? round2(ivaBs / rate) : round2(linesIvaUsdSum);
      igtfUsd = rate > 0 ? round2(igtfBs / rate) : 0;
      totalUsd = rate > 0 ? round2(totalBs / rate) : round2(linesFinalUsdSum);
    }

    const expectedItems = Number(doc.expectedItems) || 0;
    const savedLinesCount = rawLines.length;
    const expectedLineTotalBs = isNota ? baseBs : round2(totalBs - igtfBs);
    const actualLineTotalBs = isNota ? linesBaseBsSum : linesFinalBsSum;

    let detailStatus = 'complete';
    let missingDetailBs = 0;
    if (savedLinesCount === 0 && expectedLineTotalBs > 0) {
      detailStatus = 'empty';
      missingDetailBs = round2(expectedLineTotalBs);
    } else if (
      (expectedItems > 0 && savedLinesCount < expectedItems) ||
      Math.abs(expectedLineTotalBs - actualLineTotalBs) > 1.0
    ) {
      detailStatus = 'partial';
      missingDetailBs = round2(Math.max(0, expectedLineTotalBs - actualLineTotalBs));
    }

    const exclusion = getDocExclusion(doc.key);

    return {
      currency,
      pricingBasis: isNota ? 'cost' : 'sale',
      rate,
      totalQty: Math.round(totalQty * 1000) / 1000,
      baseBs,
      taxableBaseBs,
      exemptBs,
      ivaBs,
      igtfBs,
      totalBs,
      baseUsd,
      taxableBaseUsd,
      exemptUsd,
      ivaUsd,
      igtfUsd,
      totalUsd,
      expectedItems,
      detailStatus,
      missingDetailBs,
      isExcluded: Boolean(exclusion),
      exclusion,
      lines,
    };
  }

  function computeLinesOverlap(linesA, linesB) {
    if (!Array.isArray(linesA) || !Array.isArray(linesB) || linesA.length === 0 || linesB.length === 0) {
      return 0;
    }
    const setA = new Set(linesA.map((l) => `${l[0]}:${Number(l[1]) || 0}`));
    let common = 0;
    for (let i = 0; i < linesB.length; i += 1) {
      if (setA.has(`${linesB[i][0]}:${Number(linesB[i][1]) || 0}`)) common += 1;
    }
    const denom = Math.min(linesA.length, linesB.length);
    return denom > 0 ? common / denom : 0;
  }

  function isGenericClientName(name) {
    const n = normalizeText(name || '');
    return !n || n.includes('consumidor final');
  }

  function analyzeSalesAudit({ startDate = '', endDate = '', channel = 'all' } = {}) {
    const minD = typeof startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(startDate) ? startDate : '';
    const maxD = typeof endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(endDate) ? endDate : '';

    const entries = [];
    let a2FacturasCount = 0;
    let a2NotasCount = 0;
    let a2BaseBs = 0;
    let a2IvaBs = 0;
    let a2IgtfBs = 0;
    let a2TotalBs = 0;
    let a2TotalUsd = 0;
    let a2NotasBaseUsd = 0;
    let a2NotasIvaUsd = 0;

    let excludedCount = 0;
    let excludedBs = 0;
    let excludedUsd = 0;

    let emptyDetailCount = 0;
    let emptyDetailBs = 0;
    let partialDetailCount = 0;
    let partialDetailMissingBs = 0;

    const incompleteDocs = [];
    const excludedDocs = [];

    for (const doc of salesDocsMap.values()) {
      if (minD && doc.date < minD) continue;
      if (maxD && doc.date > maxD) continue;
      if (channel === 'caja' && doc.channel !== 'caja') continue;
      if (channel === 'nota' && doc.channel !== 'nota') continue;

      const c = computeDocDetailData(doc);
      const item = {
        key: doc.key,
        auto: doc.auto || 0,
        channel: doc.channel,
        currency: c.currency,
        docNumber: doc.docNumber,
        serie: doc.serie || '',
        date: doc.date,
        horaMs: Number(doc.horaMs) || 0,
        timeStr: doc.timeStr || '',
        machineName: doc.machineName || '',
        clientName: doc.clientName || 'CONSUMIDOR FINAL',
        clientRif: doc.clientRif || '',
        expectedItems: c.expectedItems,
        itemsCount: Array.isArray(doc.lines) ? doc.lines.length : 0,
        totalQty: c.totalQty,
        baseBs: c.baseBs,
        ivaBs: c.ivaBs,
        igtfBs: c.igtfBs,
        totalBs: c.totalBs,
        baseUsd: c.baseUsd,
        ivaUsd: c.ivaUsd,
        igtfUsd: c.igtfUsd,
        totalUsd: c.totalUsd,
        exchangeRate: c.rate,
        detailStatus: c.detailStatus,
        missingDetailBs: c.missingDetailBs,
        isExcluded: c.isExcluded,
        exclusion: c.exclusion || null,
        rawLines: Array.isArray(doc.lines) ? doc.lines : [],
      };
      entries.push(item);

      if (doc.channel === 'caja') a2FacturasCount += 1;
      else {
        a2NotasCount += 1;
        a2NotasBaseUsd += c.baseUsd;
        a2NotasIvaUsd += c.ivaUsd;
      }
      a2BaseBs += c.baseBs;
      a2IvaBs += c.ivaBs;
      a2IgtfBs += c.igtfBs;
      a2TotalBs += c.totalBs;
      a2TotalUsd += c.totalUsd;

      if (c.isExcluded) {
        excludedCount += 1;
        excludedBs += c.totalBs;
        excludedUsd += c.totalUsd;
        excludedDocs.push(item);
      }

      if (c.detailStatus === 'empty') {
        emptyDetailCount += 1;
        emptyDetailBs += c.missingDetailBs;
        incompleteDocs.push(item);
      } else if (c.detailStatus === 'partial') {
        partialDetailCount += 1;
        partialDetailMissingBs += c.missingDetailBs;
        incompleteDocs.push(item);
      }
    }

    const detailRank = { complete: 2, partial: 1, empty: 0 };
    const duplicateGroups = [];
    const suspectedMap = new Map();
    const groupedByRule1 = new Set();

    const registerGroup = (cluster, confidence, reason, groupId) => {
      const sorted = [...cluster].sort((a, b) => {
        if (a.horaMs !== b.horaMs) return a.horaMs - b.horaMs;
        return a.auto - b.auto;
      });
      // Conservar el de mejor integridad de detalle; empate -> primero cronologicamente
      let keeper = sorted[0];
      for (let i = 1; i < sorted.length; i += 1) {
        const cand = sorted[i];
        if (detailRank[cand.detailStatus] > detailRank[keeper.detailStatus]) {
          keeper = cand;
        }
      }

      let extraBs = 0;
      let extraUsd = 0;
      let extraDocsCount = 0;

      const groupDocs = sorted.map((d) => {
        const isKeeper = d.key === keeper.key;
        if (!isKeeper) {
          extraDocsCount += 1;
          extraBs += d.totalBs;
          extraUsd += d.totalUsd;
        }
        suspectedMap.set(d.key, {
          groupId,
          confidence,
          isSuggestedDuplicate: !isKeeper,
          keeperDocNumber: keeper.docNumber,
          reason,
        });
        return {
          key: d.key,
          auto: d.auto,
          channel: d.channel,
          currency: d.currency,
          docNumber: d.docNumber,
          serie: d.serie,
          date: d.date,
          timeStr: d.timeStr,
          machineName: d.machineName,
          clientName: d.clientName,
          clientRif: d.clientRif,
          expectedItems: d.expectedItems,
          itemsCount: d.itemsCount,
          totalQty: d.totalQty,
          baseBs: d.baseBs,
          ivaBs: d.ivaBs,
          igtfBs: d.igtfBs,
          totalBs: d.totalBs,
          baseUsd: d.baseUsd,
          ivaUsd: d.ivaUsd,
          igtfUsd: d.igtfUsd,
          totalUsd: d.totalUsd,
          exchangeRate: d.exchangeRate,
          detailStatus: d.detailStatus,
          missingDetailBs: d.missingDetailBs,
          isExcluded: d.isExcluded,
          exclusion: d.exclusion,
          isKeeper,
          suggestedAction: isKeeper ? 'keep' : 'exclude',
        };
      });

      duplicateGroups.push({
        id: groupId,
        date: keeper.date,
        channel: keeper.channel,
        machineName: keeper.machineName || keeper.serie || 'SIN CAJA',
        serie: keeper.serie,
        expectedItems: keeper.expectedItems || keeper.itemsCount,
        amountBs: keeper.totalBs,
        amountUsd: keeper.totalUsd,
        confidence,
        reason,
        keeperDocNumber: keeper.docNumber,
        extraDocsCount,
        extraBs: round2(extraBs),
        extraUsd: round2(extraUsd),
        docs: groupDocs,
      });
    };

    // Regla 1: Mismo numero de documento y serie el mismo dia
    const byDocNum = new Map();
    for (let i = 0; i < entries.length; i += 1) {
      const e = entries[i];
      const k = `${e.date}|${e.channel}|${e.serie}|${e.docNumber}`;
      if (!byDocNum.has(k)) byDocNum.set(k, []);
      byDocNum.get(k).push(e);
    }
    let groupSeq = 0;
    for (const list of byDocNum.values()) {
      if (list.length < 2) continue;
      groupSeq += 1;
      registerGroup(
        list,
        'alta',
        'Mismo número de documento y serie repetido el mismo día',
        `dup-num-${groupSeq}`
      );
      for (let i = 0; i < list.length; i += 1) groupedByRule1.add(list[i].key);
    }

    // Regla 2: Misma caja/equipo + misma cant. de items + mismo monto exacto en <= 30 min
    const bySig = new Map();
    for (let i = 0; i < entries.length; i += 1) {
      const e = entries[i];
      if (groupedByRule1.has(e.key)) continue;
      const itemsKey = e.expectedItems || e.itemsCount;
      const amountKey = e.channel === 'nota' ? e.baseUsd.toFixed(2) : round2(e.totalBs - e.igtfBs).toFixed(2);
      const boxKey = normalizeText(e.machineName || e.serie || 'sin_caja');
      const sig = `${e.date}|${e.channel}|${boxKey}|${itemsKey}|${amountKey}`;
      if (!bySig.has(sig)) bySig.set(sig, []);
      bySig.get(sig).push(e);
    }

    for (const list of bySig.values()) {
      if (list.length < 2) continue;
      list.sort((a, b) => {
        if (a.horaMs !== b.horaMs) return a.horaMs - b.horaMs;
        return a.auto - b.auto;
      });

      const clusters = [];
      let current = [list[0]];
      for (let i = 1; i < list.length; i += 1) {
        const prev = current[current.length - 1];
        const curr = list[i];
        const diffMs = prev.horaMs > 0 && curr.horaMs > 0 ? Math.abs(curr.horaMs - prev.horaMs) : 0;
        if (diffMs <= 1_800_000) {
          current.push(curr);
        } else {
          if (current.length >= 2) clusters.push(current);
          current = [curr];
        }
      }
      if (current.length >= 2) clusters.push(current);

      for (const cluster of clusters) {
        const hasIncomplete = cluster.some((x) => x.detailStatus !== 'complete');
        const itemsCnt = cluster[0].expectedItems || cluster[0].itemsCount;
        const maxBs = Math.max(...cluster.map((x) => x.totalBs));
        if (itemsCnt <= 1 && maxBs < 2000 && !hasIncomplete) continue;

        let maxOverlap = 0;
        let sameNonGenericClient = false;
        let minDiffMs = Infinity;
        for (let i = 0; i < cluster.length; i += 1) {
          for (let j = i + 1; j < cluster.length; j += 1) {
            const a = cluster[i];
            const b = cluster[j];
            if (a.horaMs > 0 && b.horaMs > 0) {
              minDiffMs = Math.min(minDiffMs, Math.abs(b.horaMs - a.horaMs));
            }
            const ov = computeLinesOverlap(a.rawLines, b.rawLines);
            if (ov > maxOverlap) maxOverlap = ov;
            if (
              !isGenericClientName(a.clientName) &&
              normalizeText(a.clientName) === normalizeText(b.clientName)
            ) {
              sameNonGenericClient = true;
            }
          }
        }

        let confidence = null;
        let reason = '';
        if (hasIncomplete) {
          confidence = 'alta';
          reason = 'Misma caja, monto e ítems; intento anterior quedó vacío o incompleto en A2';
        } else if (itemsCnt >= 2 && maxOverlap >= 0.8) {
          confidence = 'alta';
          reason = `Misma caja, monto e ítems con ${Math.round(maxOverlap * 100)}% de productos idénticos`;
        } else if (itemsCnt >= 2 && sameNonGenericClient && minDiffMs <= 900_000) {
          confidence = 'alta';
          reason = 'Mismo cliente, caja, monto e ítems en menos de 15 minutos';
        } else if (itemsCnt >= 2) {
          confidence = 'media';
          reason = 'Misma caja, monto exacto y cantidad de ítems en menos de 30 minutos';
        } else if (maxOverlap >= 0.8 && sameNonGenericClient && minDiffMs <= 900_000) {
          confidence = 'alta';
          reason = 'Mismo cliente, producto y monto en menos de 15 minutos';
        }

        if (!confidence) continue;
        groupSeq += 1;
        registerGroup(cluster, confidence, reason, `dup-sig-${groupSeq}`);
      }
    }

    duplicateGroups.sort((a, b) => {
      if (a.confidence !== b.confidence) return a.confidence === 'alta' ? -1 : 1;
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return b.extraBs - a.extraBs;
    });

    incompleteDocs.sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      if (a.detailStatus !== b.detailStatus) return a.detailStatus === 'empty' ? -1 : 1;
      return b.horaMs - a.horaMs;
    });

    excludedDocs.sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return b.horaMs - a.horaMs;
    });

    const stripRaw = (d) => {
      const { rawLines: _rl, horaMs: _hm, ...rest } = d;
      const susp = suspectedMap.get(d.key);
      return {
        ...rest,
        isSuspectedDuplicate: Boolean(susp),
        duplicateConfidence: susp?.confidence || undefined,
        duplicateGroupId: susp?.groupId || undefined,
      };
    };

    const duplicateHighCount = duplicateGroups.filter((g) => g.confidence === 'alta').length;
    const duplicateExtraDocsCount = duplicateGroups.reduce((s, g) => s + g.extraDocsCount, 0);
    const duplicateExtraBs = round2(duplicateGroups.reduce((s, g) => s + g.extraBs, 0));

    return {
      summary: {
        a2DocsCount: entries.length,
        a2FacturasCount,
        a2NotasCount,
        a2BaseBs: round2(a2BaseBs),
        a2IvaBs: round2(a2IvaBs),
        a2IgtfBs: round2(a2IgtfBs),
        a2TotalBs: round2(a2TotalBs),
        a2TotalUsd: round2(a2TotalUsd),
        a2NotasBaseUsd: round2(a2NotasBaseUsd),
        a2NotasIvaUsd: round2(a2NotasIvaUsd),
        excludedCount,
        excludedBs: round2(excludedBs),
        excludedUsd: round2(excludedUsd),
        realDocsCount: Math.max(0, entries.length - excludedCount),
        realTotalBs: round2(a2TotalBs - excludedBs),
        realTotalUsd: round2(a2TotalUsd - excludedUsd),
        duplicateGroupsCount: duplicateGroups.length,
        duplicateHighCount,
        duplicateExtraDocsCount,
        duplicateExtraBs,
        emptyDetailCount,
        emptyDetailBs: round2(emptyDetailBs),
        partialDetailCount,
        partialDetailMissingBs: round2(partialDetailMissingBs),
        missingDetailTotalBs: round2(emptyDetailBs + partialDetailMissingBs),
      },
      duplicateGroups,
      incompleteDocs: incompleteDocs.map(stripRaw),
      excludedDocs: excludedDocs.map(stripRaw),
      suspectedMap,
    };
  }

  function getEntityTypesMap() {
    const notasCountByClient = new Map();
    const rifByClient = new Map();
    const nameByClient = new Map();
    for (const doc of salesDocsMap.values()) {
      const name = String(doc.clientName || 'CONSUMIDOR FINAL').trim();
      const key = normalizeText(name);
      if (!nameByClient.has(key)) nameByClient.set(key, name);
      if (!rifByClient.get(key) && doc.clientRif) rifByClient.set(key, doc.clientRif);
      if (doc.channel === 'nota') {
        notasCountByClient.set(key, (notasCountByClient.get(key) || 0) + 1);
      }
    }
    const entityMap = new Map();
    for (const [key, name] of nameByClient.entries()) {
      entityMap.set(
        key,
        classifyClientEntity(name, rifByClient.get(key) || '', notasCountByClient.get(key) || 0)
      );
    }
    return entityMap;
  }

  function aggregateSalesRange({
    startDate,
    endDate,
    channel = 'all',
    category = 'all',
    client = 'all',
    entityType = 'all',
    q = '',
  }) {
    const minD = typeof startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(startDate) ? startDate : '';
    const maxD = typeof endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(endDate) ? endDate : '';
    const filterCat = category && category !== 'all';
    const filterClient = client && client !== 'all' ? normalizeText(client) : '';
    const filterEntity = entityType === 'empresa' || entityType === 'cliente' ? entityType : '';
    const normQ = normalizeText(q || '');
    const tokens = normQ ? normQ.split(/\s+/).filter(Boolean) : [];

    const byCode = new Map();
    const useDocsSource = (filterClient || filterEntity) && salesDocsMap.size > 0;
    const ensureAcc = (code) => {
      let acc = byCode.get(code);
      if (!acc) {
        acc = {
          caja: 0,
          nota: 0,
          cajaBaseBs: 0,
          cajaIvaBs: 0,
          cajaBs: 0,
          cajaUsd: 0,
          cajaIvaUsd: 0,
          notaBaseUsd: 0,
          notaIvaUsd: 0,
          notaBaseBs: 0,
          notaIvaBs: 0,
          hasDayRate: false,
        };
        byCode.set(code, acc);
      }
      return acc;
    };

    const addLineToAcc = (doc, line, sign = 1) => {
      const code = line[0];
      const qty = Number(line[1]) || 0;
      if (!code || qty <= 0) return;

      const isNota = doc.channel === 'nota';
      const isV3 = Number(doc.v) >= 3;
      const currency = resolveDocCurrency(doc);
      const docRate = resolveRateForDate(doc.date, doc.exchangeRate);
      const prod = resolveProductInfo(code);
      const fallbackUsd = isNota ? Number(prod?.cost) || 0 : Number(prod?.salePriceBase ?? prod?.salePrice) || 0;
      const unitBaseRaw = Number(line[2]) > 0 ? Number(line[2]) : 0;
      const hasTupleTax = line.length >= 5;
      const unitIvaRaw = hasTupleTax && Number(line[3]) > 0 ? Number(line[3]) : 0;
      const taxPct = hasTupleTax
        ? Number(line[4]) || 0
        : isV3
          ? 0
          : prod && prod.isExempt === false
            ? Number(prod.taxRate) || 0
            : 0;
      const acc = ensureAcc(code);

      if (currency === 'USD') {
        const uBaseUsd = unitBaseRaw > 0 ? unitBaseRaw : fallbackUsd;
        const uIvaUsd =
          unitIvaRaw > 0 ? unitIvaRaw : !hasTupleTax && !isV3 && taxPct > 0 ? uBaseUsd * (taxPct / 100) : 0;
        const baseUsd = qty * uBaseUsd;
        const ivaUsd = qty * uIvaUsd;
        const baseBs = docRate > 0 ? baseUsd * docRate : 0;
        const ivaBs = docRate > 0 ? ivaUsd * docRate : 0;

        if (isNota) {
          acc.nota += sign * qty;
          acc.notaBaseUsd += sign * baseUsd;
          acc.notaIvaUsd += sign * ivaUsd;
          acc.notaBaseBs += sign * baseBs;
          acc.notaIvaBs += sign * ivaBs;
        } else {
          acc.caja += sign * qty;
          acc.cajaUsd += sign * (baseUsd + ivaUsd);
          acc.cajaIvaUsd += sign * ivaUsd;
          acc.cajaBaseBs += sign * baseBs;
          acc.cajaIvaBs += sign * ivaBs;
          acc.cajaBs += sign * (baseBs + ivaBs);
        }
        if (docRate > 0) acc.hasDayRate = true;
      } else {
        const uBaseBs = unitBaseRaw > 0 ? unitBaseRaw : docRate > 0 ? fallbackUsd * docRate : 0;
        const uIvaBs =
          unitIvaRaw > 0 ? unitIvaRaw : !hasTupleTax && !isV3 && taxPct > 0 ? uBaseBs * (taxPct / 100) : 0;
        const baseBs = qty * uBaseBs;
        const ivaBs = qty * uIvaBs;
        const baseUsd = docRate > 0 ? baseBs / docRate : qty * fallbackUsd;
        const ivaUsd = docRate > 0 ? ivaBs / docRate : 0;

        if (isNota) {
          acc.nota += sign * qty;
          acc.notaBaseBs += sign * baseBs;
          acc.notaIvaBs += sign * ivaBs;
          acc.notaBaseUsd += sign * baseUsd;
          acc.notaIvaUsd += sign * ivaUsd;
        } else {
          acc.caja += sign * qty;
          acc.cajaBaseBs += sign * baseBs;
          acc.cajaIvaBs += sign * ivaBs;
          acc.cajaBs += sign * (baseBs + ivaBs);
          acc.cajaUsd += sign * (baseUsd + ivaUsd);
          acc.cajaIvaUsd += sign * ivaUsd;
        }
        if (baseBs > 0 || docRate > 0) acc.hasDayRate = true;
      }
    };

    if (useDocsSource) {
      const entityMap = filterEntity ? getEntityTypesMap() : null;
      for (const doc of salesDocsMap.values()) {
        if (minD && doc.date < minD) continue;
        if (maxD && doc.date > maxD) continue;
        if (channel === 'caja' && doc.channel !== 'caja') continue;
        if (channel === 'nota' && doc.channel !== 'nota') continue;
        if (getDocExclusion(doc.key)) continue;
        const normClient = normalizeText(doc.clientName);
        if (filterClient && normClient !== filterClient) continue;
        if (entityMap && entityMap.get(normClient) !== filterEntity) continue;

        const lines = Array.isArray(doc.lines) ? doc.lines : [];
        for (let i = 0; i < lines.length; i += 1) {
          addLineToAcc(doc, lines[i], 1);
        }
      }
    } else {
      const dayKeys = Object.keys(salesData.byDay);
      for (let i = 0; i < dayKeys.length; i += 1) {
        const day = dayKeys[i];
        if (minD && day < minD) continue;
        if (maxD && day > maxD) continue;

        const dayRate = resolveRateForDate(day, 0);
        const manualRate = hasManualRateForDate(day) ? Number(state.exchangeRates[day]) : 0;
        const dayMap = salesData.byDay[day];
        if (!dayMap) continue;
        const codes = Object.keys(dayMap);
        for (let j = 0; j < codes.length; j += 1) {
          const code = codes[j];
          const arr = dayMap[code];
          if (!Array.isArray(arr)) continue;
          const caja = channel === 'nota' ? 0 : Number(arr[0]) || 0;
          const nota = channel === 'caja' ? 0 : Number(arr[1]) || 0;
          if (caja + nota <= 0) continue;

          const acc = ensureAcc(code);
          const prod = resolveProductInfo(code);
          const isV3 = arr.length >= 11;

          if (caja > 0) {
            acc.caja += caja;
            if (isV3) {
              // Bs reales nativos de Caja NUNCA cambian aunque se edite la tasa manual
              const cTotalBs = Number(arr[4]) || 0;
              const cBaseBs = Number(arr[5]) || 0;
              const cIvaBs = Number(arr[6]) || 0;
              const cTotalUsd =
                manualRate > 0 && cTotalBs > 0
                  ? cTotalBs / manualRate
                  : Number(arr[2]) > 0
                    ? Number(arr[2])
                    : dayRate > 0 && cTotalBs > 0
                      ? cTotalBs / dayRate
                      : 0;
              const cIvaUsd =
                manualRate > 0 && cIvaBs > 0
                  ? cIvaBs / manualRate
                  : Number(arr[10]) > 0
                    ? Number(arr[10])
                    : dayRate > 0 && cIvaBs > 0
                      ? cIvaBs / dayRate
                      : 0;
              acc.cajaBs += cTotalBs;
              acc.cajaBaseBs += cBaseBs;
              acc.cajaIvaBs += cIvaBs;
              acc.cajaUsd += cTotalUsd;
              acc.cajaIvaUsd += cIvaUsd;
              if (cTotalBs > 0 || dayRate > 0) acc.hasDayRate = true;
            } else {
              const rawCajaUsd = arr.length >= 4 && Number(arr[2]) > 0 ? Number(arr[2]) : 0;
              const dayCajaUsd = rawCajaUsd > 0 ? rawCajaUsd : caja * (Number(prod?.salePrice) || 0);
              acc.cajaUsd += dayCajaUsd;
              if (dayRate > 0) {
                acc.cajaBs += dayCajaUsd * dayRate;
                acc.cajaBaseBs += dayCajaUsd * dayRate;
                acc.hasDayRate = true;
              }
            }
          }

          if (nota > 0) {
            acc.nota += nota;
            if (isV3) {
              // USD base SIN IVA de Notas NUNCA cambia al editar la tasa; IVA queda desglosado aparte
              const nBaseUsd = Number(arr[3]) || 0;
              const nIvaUsd = Number(arr[8]) || 0;
              const nBaseBs =
                manualRate > 0 && nBaseUsd > 0
                  ? nBaseUsd * manualRate
                  : Number(arr[7]) > 0
                    ? Number(arr[7])
                    : dayRate > 0
                      ? nBaseUsd * dayRate
                      : 0;
              const nIvaBs =
                manualRate > 0 && nIvaUsd > 0
                  ? nIvaUsd * manualRate
                  : Number(arr[9]) > 0
                    ? Number(arr[9])
                    : dayRate > 0
                      ? nIvaUsd * dayRate
                      : 0;
              acc.notaBaseUsd += nBaseUsd;
              acc.notaIvaUsd += nIvaUsd;
              acc.notaBaseBs += nBaseBs;
              acc.notaIvaBs += nIvaBs;
              if (nBaseBs > 0 || dayRate > 0) acc.hasDayRate = true;
            } else {
              const rawNotaUsd = arr.length >= 4 && Number(arr[3]) > 0 ? Number(arr[3]) : 0;
              const dayNotaUsd = rawNotaUsd > 0 ? rawNotaUsd : nota * (Number(prod?.cost) || 0);
              acc.notaBaseUsd += dayNotaUsd;
              if (dayRate > 0) {
                acc.notaBaseBs += dayNotaUsd * dayRate;
                acc.hasDayRate = true;
              }
            }
          }
        }
      }

      // Restar lineas de documentos excluidos del cierre en este rango
      const exclKeys = state.excludedSalesDocs ? Object.keys(state.excludedSalesDocs) : [];
      for (let i = 0; i < exclKeys.length; i += 1) {
        const doc = salesDocsMap.get(exclKeys[i]);
        if (!doc) continue;
        if (minD && doc.date < minD) continue;
        if (maxD && doc.date > maxD) continue;
        if (channel === 'caja' && doc.channel !== 'caja') continue;
        if (channel === 'nota' && doc.channel !== 'nota') continue;
        const lines = Array.isArray(doc.lines) ? doc.lines : [];
        for (let j = 0; j < lines.length; j += 1) {
          addLineToAcc(doc, lines[j], -1);
        }
      }
    }

    const rows = [];
    let totalCaja = 0;
    let totalNota = 0;
    let totalQtySum = 0;
    let totalCajaBaseBs = 0;
    let totalCajaIvaBs = 0;
    let totalCajaBs = 0;
    let totalCajaUsd = 0;
    let totalCajaIvaUsd = 0;
    let totalNotaBaseUsd = 0;
    let totalNotaIvaUsd = 0;
    let totalNotaBaseBs = 0;
    let totalNotaIvaBs = 0;
    let totalEstUsd = 0;
    let totalEstBs = 0;

    for (const [code, acc] of byCode.entries()) {
      const effCaja = channel === 'nota' ? 0 : Math.max(0, Math.round(acc.caja * 1000) / 1000);
      const effNota = channel === 'caja' ? 0 : Math.max(0, Math.round(acc.nota * 1000) / 1000);
      const effTotal = Math.round((effCaja + effNota) * 1000) / 1000;
      if (effTotal <= 0) continue;

      const prod = resolveProductInfo(code);
      const name = prod?.name || `Producto ${code}`;
      const catCode = prod?.categoryCode || 'SIN_CAT';
      const catName = prod?.categoryName || 'SIN CATEGORIA';
      const isExempt = prod ? prod.isExempt !== false : acc.cajaIvaBs <= 0 && acc.notaIvaUsd <= 0;
      const taxRate = Number.isFinite(prod?.taxRate) ? Number(prod.taxRate) : isExempt ? 0 : 16;
      const salePrice = Number.isFinite(prod?.salePrice) ? round2(prod.salePrice) : 0;
      let cost = Number.isFinite(prod?.cost) ? round2(prod.cost) : 0;
      const notaBaseUsd = Math.max(0, round2(acc.notaBaseUsd));
      const notaIvaUsd = Math.max(0, round2(acc.notaIvaUsd));
      const notaBaseBs = Math.max(0, round2(acc.notaBaseBs));
      const notaIvaBs = Math.max(0, round2(acc.notaIvaBs));
      if (cost <= 0 && effNota > 0 && notaBaseUsd > 0) {
        cost = round2(notaBaseUsd / effNota);
      }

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

      const cajaBaseBs = Math.max(0, round2(acc.cajaBaseBs));
      const cajaIvaBs = Math.max(0, round2(acc.cajaIvaBs));
      const cajaBs = Math.max(0, round2(acc.cajaBs));
      const cajaUsd = Math.max(0, round2(acc.cajaUsd));
      const cajaIvaUsd = Math.max(0, round2(acc.cajaIvaUsd));
      const estimatedUsd = round2(cajaUsd + notaBaseUsd);
      const estimatedBs = acc.hasDayRate ? round2(cajaBs + notaBaseBs) : 0;
      const ivaBs = round2(cajaIvaBs + notaIvaBs);
      const ivaUsd = round2(cajaIvaUsd + notaIvaUsd);

      totalCaja += effCaja;
      totalNota += effNota;
      totalQtySum += effTotal;
      totalCajaBaseBs += cajaBaseBs;
      totalCajaIvaBs += cajaIvaBs;
      totalCajaBs += cajaBs;
      totalCajaUsd += cajaUsd;
      totalCajaIvaUsd += cajaIvaUsd;
      totalNotaBaseUsd += notaBaseUsd;
      totalNotaIvaUsd += notaIvaUsd;
      totalNotaBaseBs += notaBaseBs;
      totalNotaIvaBs += notaIvaBs;
      totalEstUsd += estimatedUsd;
      totalEstBs += estimatedBs;

      rows.push({
        code,
        name,
        categoryCode: catCode,
        categoryName: catName,
        isVerdura: Boolean(prod?.isVerdura),
        isExempt,
        taxRate,
        salePrice,
        cost,
        cajaQty: effCaja,
        notaQty: effNota,
        totalQty: effTotal,
        cajaBaseBs,
        cajaIvaBs,
        cajaBs,
        cajaUsd,
        notaUsd: notaBaseUsd,
        notaBaseUsd,
        notaIvaUsd,
        notaBaseBs,
        notaIvaBs,
        ivaBs,
        ivaUsd,
        estimatedUsd,
        estimatedBs,
      });
    }

    rows.sort((a, b) => b.totalQty - a.totalQty);

    const auditSnap = !useDocsSource && !filterCat && tokens.length === 0
      ? analyzeSalesAudit({ startDate: minD, endDate: maxD, channel }).summary
      : analyzeSalesAudit({ startDate: minD, endDate: maxD, channel }).summary;

    return {
      rows,
      totals: {
        productsCount: rows.length,
        cajaQty: Math.round(totalCaja * 1000) / 1000,
        notaQty: Math.round(totalNota * 1000) / 1000,
        totalQty: Math.round(totalQtySum * 1000) / 1000,
        cajaBaseBs: round2(totalCajaBaseBs),
        cajaIvaBs: round2(totalCajaIvaBs),
        cajaBs: round2(totalCajaBs),
        cajaUsd: round2(totalCajaUsd),
        notaUsd: round2(totalNotaBaseUsd),
        notaBaseUsd: round2(totalNotaBaseUsd),
        notaIvaUsd: round2(totalNotaIvaUsd),
        notaBaseBs: round2(totalNotaBaseBs),
        notaIvaBs: round2(totalNotaIvaBs),
        ivaBs: round2(totalCajaIvaBs + totalNotaIvaBs),
        ivaUsd: round2(totalCajaIvaUsd + totalNotaIvaUsd),
        estimatedUsd: round2(totalEstUsd),
        estimatedBs: round2(totalEstBs),
        reconciliation: {
          a2DocsCount: auditSnap.a2DocsCount,
          a2TotalBs: auditSnap.a2TotalBs,
          a2IgtfBs: auditSnap.a2IgtfBs,
          excludedCount: auditSnap.excludedCount,
          excludedBs: auditSnap.excludedBs,
          realDocsTotalBs: auditSnap.realTotalBs,
          emptyDetailCount: auditSnap.emptyDetailCount,
          emptyDetailBs: auditSnap.emptyDetailBs,
          partialDetailCount: auditSnap.partialDetailCount,
          partialDetailMissingBs: auditSnap.partialDetailMissingBs,
          missingDetailTotalBs: auditSnap.missingDetailTotalBs,
          duplicateGroupsCount: auditSnap.duplicateGroupsCount,
          duplicateHighCount: auditSnap.duplicateHighCount,
        },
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

  if (shouldSaveAfterBoot) {
    saveState();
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

  function applyA2CatalogData({ items, meta, sales, purchases, folderPath }) {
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
    mergeHistoricalProducts(safeItems);
    rebuildA2Index(safeItems, safeMeta);

    const salesMeta = sales ? mergeSalesByDay(sales) : salesData.meta;
    const purchasesMeta = purchases ? mergePurchasesData(purchases) : purchasesData.meta;
    recordCatalogCostChanges(safeItems);

    if (typeof folderPath === 'string' && folderPath.trim()) {
      const g = getGlobalState();
      const sIdx = g.stores.findIndex((s) => s.id === storeId);
      if (sIdx >= 0) {
        g.stores[sIdx] = { ...g.stores[sIdx], lastA2Folder: folderPath.trim() };
        saveGlobalState();
      }
    }

    const nowIso = new Date().toISOString();
    const compsChanged = refreshComparisonsFromA2(nowIso);
    if (compsChanged) {
      saveState();
      broadcastState();
    }
    broadcast({ type: 'a2-catalog-updated', meta: a2Meta });
    if (purchases) {
      broadcast({ type: 'purchases-updated', meta: purchasesMeta });
    }
    broadcastStoresUpdated();

    return {
      ok: true,
      storeId,
      meta: a2Meta,
      salesMeta,
      purchasesMeta,
      verdurasItems: getA2VerdurasItems(),
      comparisonsUpdated: compsChanged,
      stores: getEnrichedStores(),
    };
  }

  const app = express.Router();

  // Ruta de importacion masiva solo permitida desde la PC Principal (Servidor)
  app.post('/api/a2-catalog/import', express.json({ limit: '25mb' }), (req, res) => {
    if (!isLocalHostRequest(req)) {
      return res.status(403).json({
        error: 'Solo la PC Principal (Servidor) puede actualizar la data.',
      });
    }
    const { items, meta, sales, purchases, folderPath } = req.body || {};
    if (!Array.isArray(items)) {
      return res.status(400).json({ error: 'Catálogo inválido' });
    }
    try {
      const result = applyA2CatalogData({ items, meta, sales, purchases, folderPath });
      return res.json(result);
    } catch (err) {
      console.error('Error importing catalog:', err);
      return res.status(500).json({ error: 'No se pudo guardar el catálogo.' });
    }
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

  // ==================== COMPRAS E HISTORIAL DE COSTOS POR PROVEEDOR ====================
  let purchasesData = {
    meta: null,
    invoices: Object.create(null),
    pendingOrders: [],
    suppliers: Object.create(null),
  };

  if (fs.existsSync(purchasesDocsFile)) {
    try {
      const parsedPur = JSON.parse(fs.readFileSync(purchasesDocsFile, 'utf8'));
      if (parsedPur && typeof parsedPur === 'object') {
        purchasesData = {
          meta: parsedPur.meta || null,
          invoices:
            parsedPur.invoices && typeof parsedPur.invoices === 'object'
              ? Object.assign(Object.create(null), parsedPur.invoices)
              : Object.create(null),
          pendingOrders: Array.isArray(parsedPur.pendingOrders) ? parsedPur.pendingOrders : [],
          suppliers:
            parsedPur.suppliers && typeof parsedPur.suppliers === 'object'
              ? Object.assign(Object.create(null), parsedPur.suppliers)
              : Object.create(null),
        };
      }
    } catch (err) {
      console.error('Error reading purchases-docs.json:', err);
    }
  }

  let productCostHistory = Object.create(null);
  if (fs.existsSync(productCostHistFile)) {
    try {
      const parsedPch = JSON.parse(fs.readFileSync(productCostHistFile, 'utf8'));
      if (parsedPch && typeof parsedPch === 'object') {
        productCostHistory = Object.assign(Object.create(null), parsedPch);
      }
    } catch (err) {
      console.error('Error reading product-cost-history.json:', err);
    }
  }

  function savePurchasesDataToDisk() {
    fs.writeFileSync(purchasesDocsTempFile, JSON.stringify(purchasesData), 'utf8');
    fs.renameSync(purchasesDocsTempFile, purchasesDocsFile);
  }

  function saveProductCostHistoryToDisk() {
    fs.writeFileSync(productCostHistTempFile, JSON.stringify(productCostHistory), 'utf8');
    fs.renameSync(productCostHistTempFile, productCostHistFile);
  }

  function getCatalogInfoForCode(code) {
    const cur = a2ByCode.get(code);
    if (cur) return cur;
    const hist = historicalProducts[code];
    if (hist) {
      return {
        code,
        reference: '',
        name: hist.name || code,
        brand: '',
        categoryCode: hist.categoryCode || 'SIN_CAT',
        categoryName: hist.categoryName || 'SIN CATEGORIA',
        isVerdura: Boolean(hist.isVerdura),
        isExempt: hist.isExempt !== false,
        taxRate: Number.isFinite(hist.taxRate) ? hist.taxRate : 0,
        cost: Number.isFinite(hist.cost) ? hist.cost : 0,
        utilityPercent: 0,
        salePriceBase: Number.isFinite(hist.salePriceBase)
          ? hist.salePriceBase
          : Number.isFinite(hist.salePrice)
            ? hist.salePrice
            : 0,
        salePrice: Number.isFinite(hist.salePrice) ? hist.salePrice : 0,
      };
    }
    return null;
  }

  function computePurchaseMetrics(line, catItem, thresholdPct = 10) {
    const thr = Number.isFinite(thresholdPct) && thresholdPct >= 0 ? thresholdPct : 10;
    const unitCostUsd = round4(Number(line.unitCostUsd) || 0);
    const prevCostUsd = round4(Number(line.prevCostUsd) || 0);
    const qty = round3(Number(line.qty) || 0);
    const lineBaseUsd = round2(Number(line.lineBaseUsd) || qty * unitCostUsd);
    const ivaPct = round2(Number(line.ivaPct) || 0);
    const unitIvaUsd = round4(
      Number(line.unitIvaUsd) > 0
        ? Number(line.unitIvaUsd)
        : ivaPct > 0
          ? unitCostUsd * (ivaPct / 100)
          : 0
    );
    const lineIvaUsd = round2(Number(line.lineIvaUsd) || qty * unitIvaUsd);
    const lineTotalUsd = round2(lineBaseUsd + lineIvaUsd);

    const costChangePct =
      prevCostUsd > 0 ? round2(((unitCostUsd - prevCostUsd) / prevCostUsd) * 100) : 0;

    const isExempt = catItem ? catItem.isExempt !== false : ivaPct <= 0;
    const taxRate =
      catItem && Number.isFinite(catItem.taxRate) && catItem.taxRate > 0
        ? catItem.taxRate
        : isExempt
          ? 0
          : ivaPct;
    const mult = isExempt ? 1 : 1 + taxRate / 100;

    const salePriceBase =
      catItem && Number.isFinite(catItem.salePriceBase) && catItem.salePriceBase > 0
        ? round2(catItem.salePriceBase)
        : catItem && Number.isFinite(catItem.salePrice) && catItem.salePrice > 0
          ? round2(catItem.salePrice / mult)
          : 0;
    const salePrice =
      catItem && Number.isFinite(catItem.salePrice) && catItem.salePrice > 0
        ? round2(catItem.salePrice)
        : round2(salePriceBase * mult);
    const catalogUtilityPct =
      catItem && Number.isFinite(catItem.utilityPercent) ? round2(catItem.utilityPercent) : 0;

    const realMarginPct =
      unitCostUsd > 0 && salePriceBase > 0
        ? round2(((salePriceBase - unitCostUsd) / unitCostUsd) * 100)
        : salePriceBase <= 0
          ? -100
          : 0;
    const unitProfitUsd = salePriceBase > 0 ? round4(salePriceBase - unitCostUsd) : 0;
    const projectedSaleBaseUsd = round2(qty * salePriceBase);
    const projectedSaleTotalUsd = round2(qty * salePrice);
    const projectedProfitUsd = round2(projectedSaleBaseUsd - lineBaseUsd);

    let alertLevel = 'ok';
    if (salePriceBase <= 0 || realMarginPct <= 0) {
      alertLevel = 'critical';
    } else if (realMarginPct < thr) {
      alertLevel = 'low_margin';
    } else if (costChangePct > 0.5) {
      alertLevel = 'cost_up';
    } else if (costChangePct < -0.5) {
      alertLevel = 'cost_down';
    }

    const targetMargin = Math.max(catalogUtilityPct > 0 ? catalogUtilityPct : 0, thr);
    const suggestedSaleBaseUsd = round2(unitCostUsd * (1 + targetMargin / 100));
    const suggestedPvpUsd = round2(suggestedSaleBaseUsd * mult);

    return {
      isExempt,
      taxRate,
      qty,
      prevCostUsd,
      unitCostUsd,
      costChangePct,
      ivaPct,
      unitIvaUsd,
      lineBaseUsd,
      lineIvaUsd,
      lineTotalUsd,
      salePriceBase,
      salePrice,
      catalogUtilityPct,
      realMarginPct,
      unitProfitUsd,
      projectedSaleBaseUsd,
      projectedSaleTotalUsd,
      projectedProfitUsd,
      alertLevel,
      targetMargin,
      suggestedSaleBaseUsd,
      suggestedPvpUsd,
    };
  }

  function sortCostHistoryArray(arr) {
    arr.sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      const ra = a.recordedAt || '';
      const rb = b.recordedAt || '';
      if (ra !== rb) return rb.localeCompare(ra);
      return String(b.id || '').localeCompare(String(a.id || ''));
    });
  }

  function mergePurchasesData(incoming) {
    if (!incoming || typeof incoming !== 'object') return purchasesData.meta;
    const nowIso = new Date().toISOString();

    // 1. Merge proveedores conocidos
    if (incoming.suppliers && typeof incoming.suppliers === 'object') {
      const supKeys = Object.keys(incoming.suppliers);
      for (let i = 0; i < supKeys.length; i += 1) {
        const k = supKeys[i];
        const s = incoming.suppliers[k];
        if (!s || !k) continue;
        purchasesData.suppliers[k] = {
          code: s.code || k,
          name: s.name || k,
          rif: s.rif || '',
        };
      }
    }

    // 2. Merge acumulativo de FACTURAS (nunca borra facturas historicas)
    const incomingInvoices = Array.isArray(incoming.invoices) ? incoming.invoices : [];
    let historyChanged = false;

    for (let i = 0; i < incomingInvoices.length; i += 1) {
      const doc = incomingInvoices[i];
      if (!doc || !doc.key || doc.docType !== 'factura') continue;

      // Migracion retrocompatible: si existe llave legacy compra:<auto> con MISMA fecha y docNumber,
      // reemplazarla para no duplicar. Si tiene OTRA fecha (reinicio tras cierre de periodo), conservar AMBAS.
      if (doc.auto !== undefined && doc.auto !== null) {
        const legacyKey = `compra:${doc.auto}`;
        const existingLegacy = purchasesData.invoices[legacyKey];
        if (
          legacyKey !== doc.key &&
          existingLegacy &&
          existingLegacy.date === doc.date &&
          String(existingLegacy.docNumber || '').trim() === String(doc.docNumber || '').trim()
        ) {
          delete purchasesData.invoices[legacyKey];
        }
      }

      purchasesData.invoices[doc.key] = doc;

      const rate = resolveRateForDate(doc.date, doc.exchangeRate);
      const lines = Array.isArray(doc.lines) ? doc.lines : [];
      for (let j = 0; j < lines.length; j += 1) {
        const line = lines[j];
        if (!line || !line.code || !(line.unitCostUsd > 0)) continue;
        const entryId = `compra:${doc.key}:${line.code}:${j}`;
        if (!productCostHistory[line.code]) productCostHistory[line.code] = [];
        const arr = productCostHistory[line.code];

        const catItem = getCatalogInfoForCode(line.code);
        const m = computePurchaseMetrics(line, catItem, 10);
        const existsIdx = arr.findIndex(
          (e) =>
            e.id === entryId ||
            (e.source === 'compra' &&
              e.date === doc.date &&
              String(e.docNumber || '').trim() === String(doc.docNumber || '').trim() &&
              (e.supplierCode || '') === (doc.supplierCode || '') &&
              Math.abs((e.costUsd || 0) - m.unitCostUsd) <= 0.0005 &&
              Math.abs((e.qty || 0) - m.qty) <= 0.001)
        );
        const record = {
          id: entryId,
          date: doc.date,
          source: 'compra',
          supplierCode: doc.supplierCode || '',
          supplierName: doc.supplierName || 'SIN PROVEEDOR',
          supplierRif: doc.supplierRif || '',
          docKey: doc.key,
          docNumber: doc.docNumber || '',
          controlNumber: doc.controlNumber || '',
          qty: m.qty,
          prevCostUsd: m.prevCostUsd,
          costUsd: m.unitCostUsd,
          costChangePct: m.costChangePct,
          ivaPct: m.ivaPct,
          ivaUsd: m.unitIvaUsd,
          exchangeRate: rate,
          costBs: rate > 1 ? round2(m.unitCostUsd * rate) : 0,
          salePriceBase: m.salePriceBase,
          salePrice: m.salePrice,
          catalogUtilityPct: m.catalogUtilityPct,
          realMarginPct: m.realMarginPct,
          recordedAt: nowIso,
        };

        if (existsIdx >= 0) {
          // Mantener recordedAt original si costo/proveedor no cambio
          const prev = arr[existsIdx];
          if (
            Math.abs((prev.costUsd || 0) - record.costUsd) > 0.0005 ||
            prev.supplierName !== record.supplierName ||
            Math.abs((prev.qty || 0) - record.qty) > 0.001
          ) {
            arr[existsIdx] = record;
            historyChanged = true;
          }
        } else {
          arr.push(record);
          historyChanged = true;
        }
      }
    }

    if (historyChanged) {
      const codes = Object.keys(productCostHistory);
      for (let i = 0; i < codes.length; i += 1) {
        sortCostHistoryArray(productCostHistory[codes[i]]);
      }
      saveProductCostHistoryToDisk();
    }

    // 3. Reemplazar snapshot de OC pendientes
    purchasesData.pendingOrders = Array.isArray(incoming.pendingOrders)
      ? incoming.pendingOrders
      : [];

    // 4. Recalcular metadata
    const invKeys = Object.keys(purchasesData.invoices);
    let minDate = '';
    let maxDate = '';
    let totalLines = 0;
    const usedSuppliers = new Set();

    for (let i = 0; i < invKeys.length; i += 1) {
      const d = purchasesData.invoices[invKeys[i]];
      if (!d) continue;
      if (d.date) {
        if (!minDate || d.date < minDate) minDate = d.date;
        if (!maxDate || d.date > maxDate) maxDate = d.date;
      }
      if (d.supplierCode) usedSuppliers.add(d.supplierCode);
      else if (d.supplierName) usedSuppliers.add(d.supplierName);
      totalLines += Array.isArray(d.lines) ? d.lines.length : 0;
    }

    purchasesData.meta = {
      totalInvoices: invKeys.length,
      pendingOrdersCount: purchasesData.pendingOrders.length,
      suppliersCount: Object.keys(purchasesData.suppliers).length,
      activeSuppliersCount: usedSuppliers.size,
      totalLines,
      minDate,
      maxDate,
      importedAt: nowIso,
    };

    savePurchasesDataToDisk();
    return purchasesData.meta;
  }

  function recordCatalogCostChanges(items) {
    if (!Array.isArray(items) || items.length === 0) return;
    const nowIso = new Date().toISOString();
    const mergedRates = getMergedRatesMap();
    const rateDates = Object.keys(mergedRates).sort();
    const latestDate =
      (purchasesData.meta && purchasesData.meta.maxDate) ||
      (salesData.meta && salesData.meta.maxDate) ||
      nowIso.slice(0, 10);
    const latestRate =
      rateDates.length > 0 ? mergedRates[rateDates[rateDates.length - 1]] || 0 : 0;

    let changed = false;
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (!item || !item.code) continue;
      const costUsd = round4(Number(item.cost) || 0);
      if (costUsd <= 0) continue;

      const salePriceBase = round2(
        Number(item.salePriceBase) > 0 ? Number(item.salePriceBase) : Number(item.salePrice) || 0
      );
      const salePrice = round2(Number(item.salePrice) || 0);
      const catalogUtilityPct = round2(Number(item.utilityPercent) || 0);
      const realMarginPct =
        salePriceBase > 0 ? round2(((salePriceBase - costUsd) / costUsd) * 100) : 0;

      if (!productCostHistory[item.code]) {
        productCostHistory[item.code] = [];
      }
      const arr = productCostHistory[item.code];
      const latest = arr[0] || null;

      if (latest) {
        const sameCost = Math.abs((Number(latest.costUsd) || 0) - costUsd) <= 0.005;
        const samePrice = Math.abs((Number(latest.salePriceBase) || 0) - salePriceBase) <= 0.005;
        // Evitar duplicar si el costo y precio ya coinciden con el ultimo registro
        if (sameCost && samePrice) continue;
        // Si ya hay una compra del mismo dia con el mismo costo, no agregar entrada redundante
        const hasSameDayPurchase = arr.some(
          (e) =>
            e.source === 'compra' &&
            e.date === latestDate &&
            Math.abs((Number(e.costUsd) || 0) - costUsd) <= 0.005
        );
        if (hasSameDayPurchase) continue;
      }

      const prevCostUsd = latest ? round4(Number(latest.costUsd) || 0) : 0;
      const costChangePct =
        prevCostUsd > 0 ? round2(((costUsd - prevCostUsd) / prevCostUsd) * 100) : 0;

      const entryId = `cat:${item.code}:${latestDate}:${round2(costUsd)}:${round2(salePriceBase)}`;
      if (arr.some((e) => e.id === entryId)) continue;

      arr.unshift({
        id: entryId,
        date: latestDate,
        source: 'a2_catalog',
        supplierCode: '',
        supplierName: 'Actualización ficha A2',
        supplierRif: '',
        docKey: '',
        docNumber: 'CAT-A2',
        controlNumber: '',
        qty: 0,
        prevCostUsd,
        costUsd,
        costChangePct,
        ivaPct: item.isExempt ? 0 : round2(Number(item.taxRate) || 0),
        ivaUsd: item.isExempt ? 0 : round4(costUsd * ((Number(item.taxRate) || 0) / 100)),
        exchangeRate: latestRate,
        costBs: latestRate > 1 ? round2(costUsd * latestRate) : 0,
        salePriceBase,
        salePrice,
        catalogUtilityPct,
        realMarginPct,
        recordedAt: nowIso,
      });
      sortCostHistoryArray(arr);
      changed = true;
    }

    if (changed) {
      saveProductCostHistoryToDisk();
    }
  }

  function getFilteredPurchaseInvoices({ startDate, endDate, supplier, condition }) {
    const keys = Object.keys(purchasesData.invoices);
    const out = [];
    const supFilter = supplier && supplier !== 'all' ? String(supplier).trim() : '';
    const condNorm = condition && condition !== 'all' ? normalizeText(condition) : '';

    for (let i = 0; i < keys.length; i += 1) {
      const doc = purchasesData.invoices[keys[i]];
      if (!doc || !doc.date) continue;
      if (startDate && doc.date < startDate) continue;
      if (endDate && doc.date > endDate) continue;
      if (supFilter && doc.supplierCode !== supFilter && doc.supplierName !== supFilter) continue;
      if (condNorm) {
        const docCond = normalizeText(doc.condition || '');
        if (condNorm === 'credito' && !docCond.includes('credit')) continue;
        if (condNorm === 'contado' && !docCond.includes('contad')) continue;
      }
      out.push(doc);
    }

    out.sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return String(b.timeStr || '').localeCompare(String(a.timeStr || ''));
    });
    return out;
  }

  function matchesPurchaseAlert(alertLevel, filter) {
    if (!filter || filter === 'all') return true;
    if (filter === 'any_alert') {
      return alertLevel === 'critical' || alertLevel === 'low_margin' || alertLevel === 'cost_up';
    }
    if (filter === 'margin_issue') {
      return alertLevel === 'critical' || alertLevel === 'low_margin';
    }
    return alertLevel === filter;
  }

  function computeAlertPriority(level) {
    if (level === 'critical') return 0;
    if (level === 'low_margin') return 1;
    if (level === 'cost_up') return 2;
    if (level === 'cost_down') return 3;
    return 4;
  }

  function collectPurchaseLineRows({
    startDate,
    endDate,
    supplier,
    category,
    deposit,
    condition,
    alert,
    q,
    threshold,
  }) {
    const docs = getFilteredPurchaseInvoices({ startDate, endDate, supplier, condition });
    const catFilter = category && category !== 'all' ? String(category).trim() : '';
    const depFilter = deposit && deposit !== 'all' ? String(deposit).trim() : '';
    const tokens = normalizeText(q || '').split(/\s+/).filter(Boolean);

    const rows = [];
    for (let i = 0; i < docs.length; i += 1) {
      const doc = docs[i];
      const rate = resolveRateForDate(doc.date, doc.exchangeRate);
      const lines = Array.isArray(doc.lines) ? doc.lines : [];
      for (let j = 0; j < lines.length; j += 1) {
        const line = lines[j];
        if (!line || !line.code) continue;
        const catItem = getCatalogInfoForCode(line.code);
        const categoryCode = (catItem && catItem.categoryCode) || 'SIN_CAT';
        const categoryName = (catItem && catItem.categoryName) || 'SIN CATEGORIA';
        if (catFilter && categoryCode !== catFilter) continue;
        if (depFilter && String(line.depositCode || '') !== depFilter && (line.depositName || '') !== depFilter) {
          continue;
        }

        const name = (catItem && catItem.name) || line.code;
        if (tokens.length > 0) {
          const hay = normalizeText(
            `${name} ${line.code} ${catItem?.reference || ''} ${categoryName} ${doc.docNumber} ${doc.supplierName} ${doc.supplierRif}`
          );
          let ok = true;
          for (let t = 0; t < tokens.length; t += 1) {
            if (!hay.includes(tokens[t])) {
              ok = false;
              break;
            }
          }
          if (!ok) continue;
        }

        const m = computePurchaseMetrics(line, catItem, threshold);
        if (!matchesPurchaseAlert(m.alertLevel, alert)) continue;

        rows.push({
          rowId: `${doc.key}:${line.code}:${j}`,
          docKey: doc.key,
          docNumber: doc.docNumber,
          controlNumber: doc.controlNumber || '',
          date: doc.date,
          supplierCode: doc.supplierCode || '',
          supplierName: doc.supplierName || 'SIN PROVEEDOR',
          supplierRif: doc.supplierRif || '',
          condition: doc.condition || '',
          depositCode: line.depositCode || 0,
          depositName: line.depositName || '',
          exchangeRate: rate,
          code: line.code,
          name,
          categoryCode,
          categoryName,
          ...m,
          lineBaseBs: rate > 1 ? round2(m.lineBaseUsd * rate) : 0,
          lineIvaBs: rate > 1 ? round2(m.lineIvaUsd * rate) : 0,
          lineTotalBs: rate > 1 ? round2(m.lineTotalUsd * rate) : 0,
          projectedSaleBaseBs: rate > 1 ? round2(m.projectedSaleBaseUsd * rate) : 0,
          projectedSaleTotalBs: rate > 1 ? round2(m.projectedSaleTotalUsd * rate) : 0,
          projectedProfitBs: rate > 1 ? round2(m.projectedProfitUsd * rate) : 0,
          unitCostBs: rate > 1 ? round2(m.unitCostUsd * rate) : 0,
          salePriceBs: rate > 1 ? round2(m.salePrice * rate) : 0,
        });
      }
    }
    return { rows, docs };
  }

  function groupPurchaseRowsByProduct(rows, threshold) {
    const map = new Map();
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      let g = map.get(r.code);
      if (!g) {
        g = {
          code: r.code,
          name: r.name,
          categoryCode: r.categoryCode,
          categoryName: r.categoryName,
          isExempt: r.isExempt,
          taxRate: r.taxRate,
          qty: 0,
          lineBaseUsd: 0,
          lineIvaUsd: 0,
          lineTotalUsd: 0,
          lineBaseBs: 0,
          lineIvaBs: 0,
          lineTotalBs: 0,
          projectedSaleBaseUsd: 0,
          projectedSaleTotalUsd: 0,
          projectedProfitUsd: 0,
          projectedSaleBaseBs: 0,
          projectedSaleTotalBs: 0,
          projectedProfitBs: 0,
          salePriceBase: r.salePriceBase,
          salePrice: r.salePrice,
          catalogUtilityPct: r.catalogUtilityPct,
          prevCostUsd: r.prevCostUsd,
          lastDate: r.date,
          lastUnitCostUsd: r.unitCostUsd,
          lastIvaPct: r.ivaPct,
          lastRate: r.exchangeRate,
          supplierSet: new Set(),
          invoiceSet: new Set(),
          entriesCount: 0,
        };
        map.set(r.code, g);
      }

      g.qty = round3(g.qty + r.qty);
      g.lineBaseUsd = round2(g.lineBaseUsd + r.lineBaseUsd);
      g.lineIvaUsd = round2(g.lineIvaUsd + r.lineIvaUsd);
      g.lineTotalUsd = round2(g.lineTotalUsd + r.lineTotalUsd);
      g.lineBaseBs = round2(g.lineBaseBs + r.lineBaseBs);
      g.lineIvaBs = round2(g.lineIvaBs + r.lineIvaBs);
      g.lineTotalBs = round2(g.lineTotalBs + r.lineTotalBs);
      g.projectedSaleBaseUsd = round2(g.projectedSaleBaseUsd + r.projectedSaleBaseUsd);
      g.projectedSaleTotalUsd = round2(g.projectedSaleTotalUsd + r.projectedSaleTotalUsd);
      g.projectedProfitUsd = round2(g.projectedProfitUsd + r.projectedProfitUsd);
      g.projectedSaleBaseBs = round2(g.projectedSaleBaseBs + r.projectedSaleBaseBs);
      g.projectedSaleTotalBs = round2(g.projectedSaleTotalBs + r.projectedSaleTotalBs);
      g.projectedProfitBs = round2(g.projectedProfitBs + r.projectedProfitBs);
      if (r.supplierName) g.supplierSet.add(r.supplierName);
      if (r.docKey) g.invoiceSet.add(r.docKey);
      g.entriesCount += 1;

      if (r.date >= g.lastDate) {
        g.lastDate = r.date;
        g.prevCostUsd = r.prevCostUsd;
        g.lastUnitCostUsd = r.unitCostUsd;
        g.lastIvaPct = r.ivaPct;
        g.lastRate = r.exchangeRate;
      }
    }

    const out = [];
    for (const g of map.values()) {
      const avgUnitCostUsd = g.qty > 0 ? round4(g.lineBaseUsd / g.qty) : g.lastUnitCostUsd;
      const avgUnitIvaUsd = g.qty > 0 ? round4(g.lineIvaUsd / g.qty) : 0;
      const costChangePct =
        g.prevCostUsd > 0 ? round2(((g.lastUnitCostUsd - g.prevCostUsd) / g.prevCostUsd) * 100) : 0;
      const realMarginPct =
        avgUnitCostUsd > 0 && g.salePriceBase > 0
          ? round2(((g.salePriceBase - avgUnitCostUsd) / avgUnitCostUsd) * 100)
          : g.salePriceBase <= 0
            ? -100
            : 0;
      const unitProfitUsd = g.salePriceBase > 0 ? round4(g.salePriceBase - avgUnitCostUsd) : 0;

      let alertLevel = 'ok';
      if (g.salePriceBase <= 0 || realMarginPct <= 0) alertLevel = 'critical';
      else if (realMarginPct < threshold) alertLevel = 'low_margin';
      else if (costChangePct > 0.5) alertLevel = 'cost_up';
      else if (costChangePct < -0.5) alertLevel = 'cost_down';

      const targetMargin = Math.max(g.catalogUtilityPct > 0 ? g.catalogUtilityPct : 0, threshold);
      const mult = g.isExempt ? 1 : 1 + (g.taxRate || 0) / 100;
      const suggestedSaleBaseUsd = round2(g.lastUnitCostUsd * (1 + targetMargin / 100));
      const suggestedPvpUsd = round2(suggestedSaleBaseUsd * mult);

      out.push({
        code: g.code,
        name: g.name,
        categoryCode: g.categoryCode,
        categoryName: g.categoryName,
        isExempt: g.isExempt,
        taxRate: g.taxRate,
        qty: g.qty,
        prevCostUsd: g.prevCostUsd,
        unitCostUsd: avgUnitCostUsd,
        lastUnitCostUsd: g.lastUnitCostUsd,
        costChangePct,
        ivaPct: g.lastIvaPct,
        unitIvaUsd: avgUnitIvaUsd,
        lineBaseUsd: g.lineBaseUsd,
        lineIvaUsd: g.lineIvaUsd,
        lineTotalUsd: g.lineTotalUsd,
        lineBaseBs: g.lineBaseBs,
        lineIvaBs: g.lineIvaBs,
        lineTotalBs: g.lineTotalBs,
        salePriceBase: g.salePriceBase,
        salePrice: g.salePrice,
        salePriceBs: g.lastRate > 1 ? round2(g.salePrice * g.lastRate) : 0,
        unitCostBs: g.lastRate > 1 ? round2(avgUnitCostUsd * g.lastRate) : 0,
        catalogUtilityPct: g.catalogUtilityPct,
        realMarginPct,
        unitProfitUsd,
        projectedSaleBaseUsd: g.projectedSaleBaseUsd,
        projectedSaleTotalUsd: g.projectedSaleTotalUsd,
        projectedProfitUsd: g.projectedProfitUsd,
        projectedSaleBaseBs: g.projectedSaleBaseBs,
        projectedSaleTotalBs: g.projectedSaleTotalBs,
        projectedProfitBs: g.projectedProfitBs,
        alertLevel,
        targetMargin,
        suggestedSaleBaseUsd,
        suggestedPvpUsd,
        suppliers: Array.from(g.supplierSet),
        invoicesCount: g.invoiceSet.size,
        entriesCount: g.entriesCount,
        lastDate: g.lastDate,
        exchangeRate: g.lastRate,
      });
    }

    out.sort((a, b) => b.lineBaseUsd - a.lineBaseUsd);
    return out;
  }

  function computePurchaseTotals(rows, groupedItems) {
    const invSet = new Set();
    const supSet = new Set();
    let totalQty = 0;
    let totalBaseUsd = 0;
    let totalIvaUsd = 0;
    let totalWithIvaUsd = 0;
    let totalBaseBs = 0;
    let totalIvaBs = 0;
    let totalWithIvaBs = 0;
    let projectedSaleBaseUsd = 0;
    let projectedSaleTotalUsd = 0;
    let projectedProfitUsd = 0;
    let projectedSaleBaseBs = 0;
    let projectedProfitBs = 0;

    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      if (r.docKey) invSet.add(r.docKey);
      if (r.supplierName) supSet.add(r.supplierName);
      totalQty += r.qty;
      totalBaseUsd += r.lineBaseUsd;
      totalIvaUsd += r.lineIvaUsd;
      totalWithIvaUsd += r.lineTotalUsd;
      totalBaseBs += r.lineBaseBs;
      totalIvaBs += r.lineIvaBs;
      totalWithIvaBs += r.lineTotalBs;
      projectedSaleBaseUsd += r.projectedSaleBaseUsd;
      projectedSaleTotalUsd += r.projectedSaleTotalUsd;
      projectedProfitUsd += r.projectedProfitUsd;
      projectedSaleBaseBs += r.projectedSaleBaseBs;
      projectedProfitBs += r.projectedProfitBs;
    }

    let criticalCount = 0;
    let lowMarginCount = 0;
    let costUpCount = 0;
    let costDownCount = 0;
    for (let i = 0; i < groupedItems.length; i += 1) {
      const lv = groupedItems[i].alertLevel;
      if (lv === 'critical') criticalCount += 1;
      else if (lv === 'low_margin') lowMarginCount += 1;
      else if (lv === 'cost_up') costUpCount += 1;
      else if (lv === 'cost_down') costDownCount += 1;
    }

    const avgRealMarginPct =
      totalBaseUsd > 0 ? round2((projectedProfitUsd / totalBaseUsd) * 100) : 0;

    return {
      productsCount: groupedItems.length,
      linesCount: rows.length,
      invoicesCount: invSet.size,
      suppliersCount: supSet.size,
      totalQty: round3(totalQty),
      totalBaseUsd: round2(totalBaseUsd),
      totalIvaUsd: round2(totalIvaUsd),
      totalWithIvaUsd: round2(totalWithIvaUsd),
      totalBaseBs: round2(totalBaseBs),
      totalIvaBs: round2(totalIvaBs),
      totalWithIvaBs: round2(totalWithIvaBs),
      projectedSaleBaseUsd: round2(projectedSaleBaseUsd),
      projectedSaleTotalUsd: round2(projectedSaleTotalUsd),
      projectedProfitUsd: round2(projectedProfitUsd),
      projectedSaleBaseBs: round2(projectedSaleBaseBs),
      projectedProfitBs: round2(projectedProfitBs),
      avgRealMarginPct,
      criticalCount,
      lowMarginCount,
      costUpCount,
      costDownCount,
    };
  }

  function buildPurchaseDocSummary(doc, threshold) {
    const rate = resolveRateForDate(doc.date, doc.exchangeRate);
    const lines = Array.isArray(doc.lines) ? doc.lines : [];
    let totalQty = 0;
    let linesBaseUsd = 0;
    let linesIvaUsd = 0;
    let projectedSaleBaseUsd = 0;
    let alertsCount = 0;

    for (let i = 0; i < lines.length; i += 1) {
      const l = lines[i];
      totalQty += Number(l.qty) || 0;
      linesBaseUsd += Number(l.lineBaseUsd) || 0;
      linesIvaUsd += Number(l.lineIvaUsd) || 0;
      const catItem = getCatalogInfoForCode(l.code);
      const m = computePurchaseMetrics(l, catItem, threshold);
      projectedSaleBaseUsd += m.projectedSaleBaseUsd;
      if (m.alertLevel === 'critical' || m.alertLevel === 'low_margin') alertsCount += 1;
    }

    const baseUsd = doc.brutoUsd > 0 ? round2(doc.brutoUsd) : round2(linesBaseUsd);
    const ivaUsd = doc.ivaUsd > 0 ? round2(doc.ivaUsd) : round2(linesIvaUsd);
    const totalUsd = doc.netoUsd > 0 ? round2(doc.netoUsd) : round2(baseUsd + ivaUsd);
    const baseImpUsd = round2(doc.baseImpUsd || 0);
    const exemptUsd = round2(Math.max(0, baseUsd - baseImpUsd));
    const baseBs = rate > 1 ? round2(baseUsd * rate) : round2(doc.brutoBs || 0);
    const ivaBs = rate > 1 ? round2(ivaUsd * rate) : round2(doc.ivaBs || 0);
    const totalBs = rate > 1 ? round2(totalUsd * rate) : round2(doc.netoBs || 0);
    const projectedProfitUsd = round2(projectedSaleBaseUsd - linesBaseUsd);
    const avgMarginPct =
      linesBaseUsd > 0 ? round2((projectedProfitUsd / linesBaseUsd) * 100) : 0;

    return {
      key: doc.key,
      auto: doc.auto,
      docType: doc.docType,
      status: doc.status,
      docNumber: doc.docNumber,
      controlNumber: doc.controlNumber || '',
      originDoc: doc.originDoc || '',
      date: doc.date,
      timeStr: doc.timeStr || '',
      supplierCode: doc.supplierCode || '',
      supplierName: doc.supplierName || 'SIN PROVEEDOR',
      supplierRif: doc.supplierRif || '',
      condition: doc.condition || '',
      userName: doc.userName || '',
      machineName: doc.machineName || '',
      currency: doc.currency || 'USD',
      exchangeRate: rate,
      itemsCount: lines.length,
      expectedItems: doc.expectedItems || lines.length,
      totalQty: round3(totalQty),
      baseUsd,
      baseImpUsd,
      exemptUsd,
      ivaUsd,
      discountUsd: round2(doc.discountUsd || 0),
      freightUsd: round2(doc.freightUsd || 0),
      totalUsd,
      baseBs,
      ivaBs,
      totalBs,
      projectedSaleBaseUsd: round2(projectedSaleBaseUsd),
      projectedProfitUsd,
      avgMarginPct,
      alertsCount,
    };
  }

  function buildPurchaseBreakdowns(rows, totalBaseUsd) {
    const supMap = new Map();
    const catMap = new Map();

    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      const supKey = r.supplierCode || r.supplierName || 'SIN_PROV';
      let s = supMap.get(supKey);
      if (!s) {
        s = {
          key: supKey,
          code: r.supplierCode || '',
          name: r.supplierName || 'SIN PROVEEDOR',
          rif: r.supplierRif || '',
          invoiceSet: new Set(),
          productSet: new Set(),
          totalQty: 0,
          baseUsd: 0,
          ivaUsd: 0,
          totalUsd: 0,
          baseBs: 0,
          ivaBs: 0,
          totalBs: 0,
          projectedSaleBaseUsd: 0,
          projectedProfitUsd: 0,
          alertsCount: 0,
        };
        supMap.set(supKey, s);
      }
      s.invoiceSet.add(r.docKey);
      s.productSet.add(r.code);
      s.totalQty += r.qty;
      s.baseUsd += r.lineBaseUsd;
      s.ivaUsd += r.lineIvaUsd;
      s.totalUsd += r.lineTotalUsd;
      s.baseBs += r.lineBaseBs;
      s.ivaBs += r.lineIvaBs;
      s.totalBs += r.lineTotalBs;
      s.projectedSaleBaseUsd += r.projectedSaleBaseUsd;
      s.projectedProfitUsd += r.projectedProfitUsd;
      if (r.alertLevel === 'critical' || r.alertLevel === 'low_margin') s.alertsCount += 1;

      const cKey = r.categoryCode || 'SIN_CAT';
      let c = catMap.get(cKey);
      if (!c) {
        c = {
          key: cKey,
          code: cKey,
          name: r.categoryName || 'SIN CATEGORIA',
          invoiceSet: new Set(),
          productSet: new Set(),
          totalQty: 0,
          baseUsd: 0,
          ivaUsd: 0,
          totalUsd: 0,
          baseBs: 0,
          ivaBs: 0,
          totalBs: 0,
          projectedSaleBaseUsd: 0,
          projectedProfitUsd: 0,
          alertsCount: 0,
        };
        catMap.set(cKey, c);
      }
      c.invoiceSet.add(r.docKey);
      c.productSet.add(r.code);
      c.totalQty += r.qty;
      c.baseUsd += r.lineBaseUsd;
      c.ivaUsd += r.lineIvaUsd;
      c.totalUsd += r.lineTotalUsd;
      c.baseBs += r.lineBaseBs;
      c.ivaBs += r.lineIvaBs;
      c.totalBs += r.lineTotalBs;
      c.projectedSaleBaseUsd += r.projectedSaleBaseUsd;
      c.projectedProfitUsd += r.projectedProfitUsd;
      if (r.alertLevel === 'critical' || r.alertLevel === 'low_margin') c.alertsCount += 1;
    }

    const finalize = (map) =>
      Array.from(map.values())
        .map((x) => ({
          key: x.key,
          code: x.code,
          name: x.name,
          rif: x.rif || '',
          invoicesCount: x.invoiceSet.size,
          productsCount: x.productSet.size,
          totalQty: round3(x.totalQty),
          baseUsd: round2(x.baseUsd),
          ivaUsd: round2(x.ivaUsd),
          totalUsd: round2(x.totalUsd),
          baseBs: round2(x.baseBs),
          ivaBs: round2(x.ivaBs),
          totalBs: round2(x.totalBs),
          projectedSaleBaseUsd: round2(x.projectedSaleBaseUsd),
          projectedProfitUsd: round2(x.projectedProfitUsd),
          avgMarginPct: x.baseUsd > 0 ? round2((x.projectedProfitUsd / x.baseUsd) * 100) : 0,
          sharePct: totalBaseUsd > 0 ? round2((x.baseUsd / totalBaseUsd) * 100) : 0,
          alertsCount: x.alertsCount,
        }))
        .sort((a, b) => b.baseUsd - a.baseUsd);

    return {
      bySupplier: finalize(supMap),
      byCategory: finalize(catMap),
    };
  }

  function getLatestEffectiveRate() {
    const merged = getMergedRatesMap();
    const keys = Object.keys(merged).sort();
    if (keys.length === 0) return 0;
    return merged[keys[keys.length - 1]] || 0;
  }

  function aggregatePurchasesByCode(startDate, endDate) {
    const map = new Map();
    const docs = getFilteredPurchaseInvoices({ startDate, endDate });
    for (let i = 0; i < docs.length; i += 1) {
      const doc = docs[i];
      const lines = Array.isArray(doc.lines) ? doc.lines : [];
      for (let j = 0; j < lines.length; j += 1) {
        const l = lines[j];
        if (!l || !l.code) continue;
        let agg = map.get(l.code);
        if (!agg) {
          agg = { qty: 0, baseUsd: 0, invoices: new Set(), suppliers: new Set() };
          map.set(l.code, agg);
        }
        agg.qty += Number(l.qty) || 0;
        agg.baseUsd += Number(l.lineBaseUsd) || 0;
        agg.invoices.add(doc.key);
        if (doc.supplierName) agg.suppliers.add(doc.supplierName);
      }
    }
    return map;
  }

  function aggregateSalesByCode(startDate, endDate) {
    const map = new Map();
    const days = Object.keys(salesData.byDay || {});
    for (let i = 0; i < days.length; i += 1) {
      const d = days[i];
      if (startDate && d < startDate) continue;
      if (endDate && d > endDate) continue;
      const dayBucket = salesData.byDay[d];
      if (!dayBucket || typeof dayBucket !== 'object') continue;
      const codes = Object.keys(dayBucket);
      for (let j = 0; j < codes.length; j += 1) {
        const code = codes[j];
        const row = dayBucket[code];
        if (!Array.isArray(row)) continue;
        let agg = map.get(code);
        if (!agg) {
          agg = { cajaQty: 0, notaQty: 0, usd: 0, bs: 0, lastDate: '' };
          map.set(code, agg);
        }
        const cQty = Number(row[0]) || 0;
        const nQty = Number(row[1]) || 0;
        const cUsd = Number(row[2]) || 0;
        const nUsd = Number(row[3]) || 0;
        const cBs = Number(row[4]) || 0;
        const nBs = Number(row[7]) || 0;
        agg.cajaQty += cQty;
        agg.notaQty += nQty;
        agg.usd += cUsd + nUsd;
        agg.bs += cBs + nBs;
        if (d > agg.lastDate) agg.lastDate = d;
      }
    }
    return map;
  }

  function buildProductMasterList({
    startDate,
    endDate,
    category,
    supplier,
    activity,
    q,
    threshold,
    sortBy,
  }) {
    const thr = Number.isFinite(threshold) && threshold >= 0 ? threshold : 10;
    const catFilter = category && category !== 'all' ? String(category).trim() : '';
    const supFilter = supplier && supplier !== 'all' ? String(supplier).trim() : '';
    const actFilter = activity || 'all';
    const tokens = normalizeText(q || '').split(/\s+/).filter(Boolean);
    const latestRate = getLatestEffectiveRate();

    const purchasesAgg = aggregatePurchasesByCode(startDate, endDate);
    const salesAgg = aggregateSalesByCode(startDate, endDate);

    // Unir catalogo actual + codigos historicos con actividad o historial
    const allCodes = new Set();
    for (let i = 0; i < a2Index.length; i += 1) allCodes.add(a2Index[i].item.code);
    for (const code of purchasesAgg.keys()) allCodes.add(code);
    for (const code of salesAgg.keys()) allCodes.add(code);
    const histKeys = Object.keys(productCostHistory);
    for (let i = 0; i < histKeys.length; i += 1) allCodes.add(histKeys[i]);

    const categoryMap = new Map();
    const supplierMap = new Map();
    const items = [];

    let withPurchasesCount = 0;
    let withSalesCount = 0;
    let withHistoryCount = 0;
    let alertsCount = 0;

    for (const code of allCodes) {
      const catItem = getCatalogInfoForCode(code);
      if (!catItem) continue;

      const histArr = Array.isArray(productCostHistory[code]) ? productCostHistory[code] : [];
      const purchaseEntries = histArr.filter((e) => e.source === 'compra');
      const latestHist = histArr[0] || null;
      const latestPurchaseHist = purchaseEntries[0] || null;
      const prevHist = histArr[1] || null;

      const supNamesSet = new Set();
      const supCodesSet = new Set();
      for (let i = 0; i < purchaseEntries.length; i += 1) {
        if (purchaseEntries[i].supplierName) supNamesSet.add(purchaseEntries[i].supplierName);
        if (purchaseEntries[i].supplierCode) supCodesSet.add(purchaseEntries[i].supplierCode);
        if (purchaseEntries[i].supplierCode || purchaseEntries[i].supplierName) {
          const sk = purchaseEntries[i].supplierCode || purchaseEntries[i].supplierName;
          if (!supplierMap.has(sk)) {
            supplierMap.set(sk, {
              code: purchaseEntries[i].supplierCode || '',
              name: purchaseEntries[i].supplierName,
            });
          }
        }
      }

      if (catItem.categoryCode) {
        const cm = categoryMap.get(catItem.categoryCode);
        if (cm) cm.count += 1;
        else categoryMap.set(catItem.categoryCode, { code: catItem.categoryCode, name: catItem.categoryName, count: 1 });
      }

      if (catFilter && catItem.categoryCode !== catFilter) continue;
      if (supFilter && !supCodesSet.has(supFilter) && !supNamesSet.has(supFilter)) continue;

      const pAgg = purchasesAgg.get(code);
      const sAgg = salesAgg.get(code);

      const costUsd = round4(
        (latestPurchaseHist && latestPurchaseHist.costUsd > 0
          ? latestPurchaseHist.costUsd
          : catItem.cost) || 0
      );
      const prevCostUsd = round4(
        (latestPurchaseHist && latestPurchaseHist.prevCostUsd > 0
          ? latestPurchaseHist.prevCostUsd
          : prevHist && prevHist.costUsd > 0
            ? prevHist.costUsd
            : 0) || 0
      );
      const costChangePct =
        prevCostUsd > 0 && costUsd > 0
          ? round2(((costUsd - prevCostUsd) / prevCostUsd) * 100)
          : 0;
      const mult = catItem.isExempt ? 1 : 1 + (catItem.taxRate || 0) / 100;
      const salePriceBase = round2(
        catItem.salePriceBase > 0
          ? catItem.salePriceBase
          : catItem.salePrice > 0
            ? catItem.salePrice / mult
            : 0
      );
      const salePrice = round2(catItem.salePrice > 0 ? catItem.salePrice : salePriceBase * mult);
      const catalogUtilityPct = round2(Number(catItem.utilityPercent) || 0);
      const realMarginPct =
        costUsd > 0 && salePriceBase > 0
          ? round2(((salePriceBase - costUsd) / costUsd) * 100)
          : costUsd > 0 && salePriceBase <= 0
            ? -100
            : 0;

      let alertLevel = 'ok';
      if (costUsd > 0) {
        if (salePriceBase <= 0 || realMarginPct <= 0) alertLevel = 'critical';
        else if (realMarginPct < thr) alertLevel = 'low_margin';
        else if (costChangePct > 0.5) alertLevel = 'cost_up';
        else if (costChangePct < -0.5) alertLevel = 'cost_down';
      }

      const purchasedQty = round3(pAgg ? pAgg.qty : 0);
      const purchasedBaseUsd = round2(pAgg ? pAgg.baseUsd : 0);
      const soldCajaQty = round3(sAgg ? sAgg.cajaQty : 0);
      const soldNotaQty = round3(sAgg ? sAgg.notaQty : 0);
      const soldTotalQty = round3(soldCajaQty + soldNotaQty);
      const soldUsd = round2(sAgg ? sAgg.usd : 0);
      const soldBs = round2(sAgg ? sAgg.bs : 0);

      if (purchasedQty > 0) withPurchasesCount += 1;
      if (soldTotalQty > 0) withSalesCount += 1;
      if (histArr.length > 0) withHistoryCount += 1;
      if (alertLevel === 'critical' || alertLevel === 'low_margin') alertsCount += 1;

      if (actFilter === 'purchased' && purchasedQty <= 0) continue;
      if (actFilter === 'sold' && soldTotalQty <= 0) continue;
      if (actFilter === 'with_history' && histArr.length === 0) continue;
      if (actFilter === 'alerts' && alertLevel !== 'critical' && alertLevel !== 'low_margin' && alertLevel !== 'cost_up') {
        continue;
      }

      if (tokens.length > 0) {
        const hay = normalizeText(
          `${catItem.name} ${code} ${catItem.reference || ''} ${catItem.brand || ''} ${catItem.categoryName} ${Array.from(supNamesSet).join(' ')}`
        );
        let ok = true;
        for (let t = 0; t < tokens.length; t += 1) {
          if (!hay.includes(tokens[t])) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
      }

      items.push({
        code,
        reference: catItem.reference || '',
        name: catItem.name || code,
        brand: catItem.brand || '',
        categoryCode: catItem.categoryCode || 'SIN_CAT',
        categoryName: catItem.categoryName || 'SIN CATEGORIA',
        isVerdura: Boolean(catItem.isVerdura),
        isExempt: catItem.isExempt !== false,
        taxRate: round2(Number(catItem.taxRate) || 0),
        costUsd,
        costBs: latestRate > 1 ? round2(costUsd * latestRate) : 0,
        prevCostUsd,
        costChangePct,
        lastSupplierCode: latestPurchaseHist ? latestPurchaseHist.supplierCode : '',
        lastSupplierName: latestPurchaseHist
          ? latestPurchaseHist.supplierName
          : latestHist
            ? latestHist.supplierName
            : '',
        lastCostDate: latestPurchaseHist
          ? latestPurchaseHist.date
          : latestHist
            ? latestHist.date
            : '',
        suppliersCount: supNamesSet.size,
        costHistoryCount: histArr.length,
        catalogUtilityPct,
        realMarginPct,
        salePriceBase,
        salePrice,
        salePriceBs: latestRate > 1 ? round2(salePrice * latestRate) : 0,
        alertLevel,
        purchasedQty,
        purchasedBaseUsd,
        soldCajaQty,
        soldNotaQty,
        soldTotalQty,
        soldUsd,
        soldBs,
        lastSaleDate: sAgg ? sAgg.lastDate : '',
      });
    }

    const mode = sortBy || 'name';
    items.sort((a, b) => {
      if (mode === 'cost_desc') return b.costUsd - a.costUsd;
      if (mode === 'margin_asc') return a.realMarginPct - b.realMarginPct;
      if (mode === 'purchased_desc') return b.purchasedBaseUsd - a.purchasedBaseUsd;
      if (mode === 'sold_desc') return b.soldUsd - a.soldUsd;
      if (mode === 'history_desc') return b.costHistoryCount - a.costHistoryCount;
      return a.name.localeCompare(b.name, 'es');
    });

    return {
      items,
      summary: {
        totalCatalog: allCodes.size,
        withPurchasesCount,
        withSalesCount,
        withHistoryCount,
        alertsCount,
      },
      categories: Array.from(categoryMap.values()).sort((a, b) => b.count - a.count),
      suppliers: Array.from(supplierMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'es')),
      latestRate,
    };
  }

  // ---- Endpoints REST de Compras ----
  app.get('/api/purchases/meta', (_req, res) => {
    res.json(purchasesData.meta || null);
  });

  app.get('/api/purchases/filters', (_req, res) => {
    const keys = Object.keys(purchasesData.invoices);
    const supMap = new Map();
    const catMap = new Map();
    const depMap = new Map();
    const dateSet = new Set();

    for (let i = 0; i < keys.length; i += 1) {
      const doc = purchasesData.invoices[keys[i]];
      if (!doc) continue;
      if (doc.date) dateSet.add(doc.date);
      const sk = doc.supplierCode || doc.supplierName;
      if (sk && !supMap.has(sk)) {
        supMap.set(sk, { code: doc.supplierCode || sk, name: doc.supplierName || sk, rif: doc.supplierRif || '' });
      }
      const lines = Array.isArray(doc.lines) ? doc.lines : [];
      for (let j = 0; j < lines.length; j += 1) {
        const l = lines[j];
        if (!l) continue;
        const cat = getCatalogInfoForCode(l.code);
        const ck = (cat && cat.categoryCode) || 'SIN_CAT';
        const cn = (cat && cat.categoryName) || 'SIN CATEGORIA';
        if (!catMap.has(ck)) catMap.set(ck, { code: ck, name: cn });
        if (l.depositCode > 0 && !depMap.has(String(l.depositCode))) {
          depMap.set(String(l.depositCode), {
            code: String(l.depositCode),
            name: l.depositName || `Depósito #${l.depositCode}`,
          });
        }
      }
    }

    const availableDates = Array.from(dateSet).sort();
    res.json({
      suppliers: Array.from(supMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'es')),
      categories: Array.from(catMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'es')),
      deposits: Array.from(depMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'es')),
      availableDates,
      minDate: availableDates[0] || '',
      maxDate: availableDates[availableDates.length - 1] || '',
    });
  });

  app.get('/api/purchases/summary', (req, res) => {
    const startDate = String(req.query.startDate || '').trim();
    const endDate = String(req.query.endDate || '').trim();
    const supplier = String(req.query.supplier || 'all').trim();
    const category = String(req.query.category || 'all').trim();
    const deposit = String(req.query.deposit || 'all').trim();
    const condition = String(req.query.condition || 'all').trim();
    const alert = String(req.query.alert || 'all').trim();
    const q = String(req.query.q || '').trim();
    const groupBy = String(req.query.groupBy || 'product').trim() === 'line' ? 'line' : 'product';
    const thresholdRaw = Number(req.query.threshold);
    const threshold = Number.isFinite(thresholdRaw) && thresholdRaw >= 0 ? thresholdRaw : 10;
    const rawLimit = Number.parseInt(String(req.query.limit || '50'), 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, rawLimit)) : 50;
    const rawPage = Number.parseInt(String(req.query.page || '1'), 10);
    const reqPage = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;

    const { rows } = collectPurchaseLineRows({
      startDate,
      endDate,
      supplier,
      category,
      deposit,
      condition,
      alert,
      q,
      threshold,
    });
    const grouped = groupPurchaseRowsByProduct(rows, threshold);
    const totals = computePurchaseTotals(rows, grouped);
    const dataset = groupBy === 'line' ? rows : grouped;
    const total = dataset.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(reqPage, totalPages);
    const start = (page - 1) * limit;

    res.json({
      items: dataset.slice(start, start + limit),
      total,
      page,
      totalPages,
      limit,
      groupBy,
      totals,
    });
  });

  app.get('/api/purchases/docs', (req, res) => {
    const startDate = String(req.query.startDate || '').trim();
    const endDate = String(req.query.endDate || '').trim();
    const supplier = String(req.query.supplier || 'all').trim();
    const condition = String(req.query.condition || 'all').trim();
    const docType = String(req.query.docType || 'factura').trim();
    const q = String(req.query.q || '').trim();
    const tokens = normalizeText(q).split(/\s+/).filter(Boolean);
    const thresholdRaw = Number(req.query.threshold);
    const threshold = Number.isFinite(thresholdRaw) && thresholdRaw >= 0 ? thresholdRaw : 10;
    const rawLimit = Number.parseInt(String(req.query.limit || '50'), 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, rawLimit)) : 50;
    const rawPage = Number.parseInt(String(req.query.page || '1'), 10);
    const reqPage = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;

    const sourceDocs =
      docType === 'orden_pendiente'
        ? purchasesData.pendingOrders.slice().sort((a, b) => b.date.localeCompare(a.date))
        : getFilteredPurchaseInvoices({ startDate, endDate, supplier, condition });

    const summaries = [];
    for (let i = 0; i < sourceDocs.length; i += 1) {
      const doc = sourceDocs[i];
      if (docType === 'orden_pendiente') {
        if (supplier && supplier !== 'all' && doc.supplierCode !== supplier && doc.supplierName !== supplier) continue;
      }
      if (tokens.length > 0) {
        const hay = normalizeText(
          `${doc.docNumber} ${doc.controlNumber || ''} ${doc.originDoc || ''} ${doc.supplierName} ${doc.supplierRif || ''}`
        );
        let ok = true;
        for (let t = 0; t < tokens.length; t += 1) {
          if (!hay.includes(tokens[t])) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
      }
      summaries.push(buildPurchaseDocSummary(doc, threshold));
    }

    let totalBaseUsd = 0;
    let totalIvaUsd = 0;
    let totalUsd = 0;
    let totalBaseBs = 0;
    let totalIvaBs = 0;
    let totalBs = 0;
    let totalQty = 0;
    for (let i = 0; i < summaries.length; i += 1) {
      totalBaseUsd += summaries[i].baseUsd;
      totalIvaUsd += summaries[i].ivaUsd;
      totalUsd += summaries[i].totalUsd;
      totalBaseBs += summaries[i].baseBs;
      totalIvaBs += summaries[i].ivaBs;
      totalBs += summaries[i].totalBs;
      totalQty += summaries[i].totalQty;
    }

    const total = summaries.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(reqPage, totalPages);
    const start = (page - 1) * limit;

    res.json({
      items: summaries.slice(start, start + limit),
      total,
      page,
      totalPages,
      limit,
      totals: {
        docsCount: total,
        totalQty: round3(totalQty),
        baseUsd: round2(totalBaseUsd),
        ivaUsd: round2(totalIvaUsd),
        totalUsd: round2(totalUsd),
        baseBs: round2(totalBaseBs),
        ivaBs: round2(totalIvaBs),
        totalBs: round2(totalBs),
      },
    });
  });

  app.get('/api/purchases/docs/:key', (req, res) => {
    const key = String(req.params.key || '').trim();
    const thresholdRaw = Number(req.query.threshold);
    const threshold = Number.isFinite(thresholdRaw) && thresholdRaw >= 0 ? thresholdRaw : 10;

    let doc = purchasesData.invoices[key] || null;
    if (!doc) {
      doc = purchasesData.pendingOrders.find((o) => o.key === key) || null;
    }
    if (!doc) {
      return res.status(404).json({ error: 'Documento de compra no encontrado.' });
    }

    const summary = buildPurchaseDocSummary(doc, threshold);
    const rate = summary.exchangeRate;
    const lines = (Array.isArray(doc.lines) ? doc.lines : []).map((l, idx) => {
      const catItem = getCatalogInfoForCode(l.code);
      const m = computePurchaseMetrics(l, catItem, threshold);
      return {
        rowId: `${doc.key}:${l.code}:${idx}`,
        code: l.code,
        name: (catItem && catItem.name) || l.code,
        categoryCode: (catItem && catItem.categoryCode) || 'SIN_CAT',
        categoryName: (catItem && catItem.categoryName) || 'SIN CATEGORIA',
        depositCode: l.depositCode || 0,
        depositName: l.depositName || '',
        ...m,
        unitCostBs: rate > 1 ? round2(m.unitCostUsd * rate) : 0,
        lineBaseBs: rate > 1 ? round2(m.lineBaseUsd * rate) : 0,
        lineIvaBs: rate > 1 ? round2(m.lineIvaUsd * rate) : 0,
        lineTotalBs: rate > 1 ? round2(m.lineTotalUsd * rate) : 0,
        salePriceBs: rate > 1 ? round2(m.salePrice * rate) : 0,
        projectedSaleBaseBs: rate > 1 ? round2(m.projectedSaleBaseUsd * rate) : 0,
        projectedProfitBs: rate > 1 ? round2(m.projectedProfitUsd * rate) : 0,
      };
    });

    return res.json({
      ...summary,
      lines,
    });
  });

  app.get('/api/purchases/breakdown', (req, res) => {
    const startDate = String(req.query.startDate || '').trim();
    const endDate = String(req.query.endDate || '').trim();
    const supplier = String(req.query.supplier || 'all').trim();
    const category = String(req.query.category || 'all').trim();
    const deposit = String(req.query.deposit || 'all').trim();
    const condition = String(req.query.condition || 'all').trim();
    const thresholdRaw = Number(req.query.threshold);
    const threshold = Number.isFinite(thresholdRaw) && thresholdRaw >= 0 ? thresholdRaw : 10;

    const { rows } = collectPurchaseLineRows({
      startDate,
      endDate,
      supplier,
      category,
      deposit,
      condition,
      alert: 'all',
      q: '',
      threshold,
    });
    const grouped = groupPurchaseRowsByProduct(rows, threshold);
    const totals = computePurchaseTotals(rows, grouped);
    const { bySupplier, byCategory } = buildPurchaseBreakdowns(rows, totals.totalBaseUsd);

    res.json({ bySupplier, byCategory, totals });
  });

  app.get('/api/purchases/alerts', (req, res) => {
    const startDate = String(req.query.startDate || '').trim();
    const endDate = String(req.query.endDate || '').trim();
    const supplier = String(req.query.supplier || 'all').trim();
    const category = String(req.query.category || 'all').trim();
    const q = String(req.query.q || '').trim();
    const thresholdRaw = Number(req.query.threshold);
    const threshold = Number.isFinite(thresholdRaw) && thresholdRaw >= 0 ? thresholdRaw : 10;

    const { rows } = collectPurchaseLineRows({
      startDate,
      endDate,
      supplier,
      category,
      deposit: 'all',
      condition: 'all',
      alert: 'all',
      q,
      threshold,
    });
    const grouped = groupPurchaseRowsByProduct(rows, threshold);
    const alerts = grouped
      .filter((item) => item.alertLevel !== 'ok')
      .sort((a, b) => {
        const pa = computeAlertPriority(a.alertLevel);
        const pb = computeAlertPriority(b.alertLevel);
        if (pa !== pb) return pa - pb;
        return a.realMarginPct - b.realMarginPct;
      });

    const pendingOrders = purchasesData.pendingOrders
      .map((o) => buildPurchaseDocSummary(o, threshold))
      .sort((a, b) => b.date.localeCompare(a.date));

    const stats = {
      criticalCount: alerts.filter((a) => a.alertLevel === 'critical').length,
      lowMarginCount: alerts.filter((a) => a.alertLevel === 'low_margin').length,
      costUpCount: alerts.filter((a) => a.alertLevel === 'cost_up').length,
      costDownCount: alerts.filter((a) => a.alertLevel === 'cost_down').length,
      pendingOrdersCount: pendingOrders.length,
    };

    res.json({ alerts, pendingOrders, stats, threshold });
  });

  app.get('/api/purchases/export', (req, res) => {
    const startDate = String(req.query.startDate || '').trim();
    const endDate = String(req.query.endDate || '').trim();
    const supplier = String(req.query.supplier || 'all').trim();
    const category = String(req.query.category || 'all').trim();
    const deposit = String(req.query.deposit || 'all').trim();
    const condition = String(req.query.condition || 'all').trim();
    const alert = String(req.query.alert || 'all').trim();
    const q = String(req.query.q || '').trim();
    const thresholdRaw = Number(req.query.threshold);
    const threshold = Number.isFinite(thresholdRaw) && thresholdRaw >= 0 ? thresholdRaw : 10;

    const { rows, docs } = collectPurchaseLineRows({
      startDate,
      endDate,
      supplier,
      category,
      deposit,
      condition,
      alert,
      q,
      threshold,
    });
    const products = groupPurchaseRowsByProduct(rows, threshold);
    const totals = computePurchaseTotals(rows, products);
    const { bySupplier, byCategory } = buildPurchaseBreakdowns(rows, totals.totalBaseUsd);
    const docSummaries = docs.map((d) => buildPurchaseDocSummary(d, threshold));
    const alerts = products
      .filter((item) => item.alertLevel !== 'ok')
      .sort((a, b) => {
        const pa = computeAlertPriority(a.alertLevel);
        const pb = computeAlertPriority(b.alertLevel);
        if (pa !== pb) return pa - pb;
        return a.realMarginPct - b.realMarginPct;
      });

    res.json({
      products,
      lines: rows,
      docs: docSummaries,
      bySupplier,
      byCategory,
      alerts,
      totals,
      threshold,
    });
  });

  // ---- Endpoints REST de Maestro de Productos y Ficha 360° ----
  app.get('/api/products/master', (req, res) => {
    const startDate = String(req.query.startDate || '').trim();
    const endDate = String(req.query.endDate || '').trim();
    const category = String(req.query.category || 'all').trim();
    const supplier = String(req.query.supplier || 'all').trim();
    const activity = String(req.query.activity || 'all').trim();
    const q = String(req.query.q || '').trim();
    const sortBy = String(req.query.sortBy || 'name').trim();
    const thresholdRaw = Number(req.query.threshold);
    const threshold = Number.isFinite(thresholdRaw) && thresholdRaw >= 0 ? thresholdRaw : 10;
    const rawLimit = Number.parseInt(String(req.query.limit || '50'), 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, rawLimit)) : 50;
    const rawPage = Number.parseInt(String(req.query.page || '1'), 10);
    const reqPage = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;

    const result = buildProductMasterList({
      startDate,
      endDate,
      category,
      supplier,
      activity,
      q,
      threshold,
      sortBy,
    });

    const total = result.items.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(reqPage, totalPages);
    const start = (page - 1) * limit;

    res.json({
      items: result.items.slice(start, start + limit),
      total,
      page,
      totalPages,
      limit,
      summary: result.summary,
      categories: result.categories,
      suppliers: result.suppliers,
      latestRate: result.latestRate,
      threshold,
    });
  });

  app.get('/api/products/master/export', (req, res) => {
    const startDate = String(req.query.startDate || '').trim();
    const endDate = String(req.query.endDate || '').trim();
    const category = String(req.query.category || 'all').trim();
    const supplier = String(req.query.supplier || 'all').trim();
    const activity = String(req.query.activity || 'all').trim();
    const q = String(req.query.q || '').trim();
    const sortBy = String(req.query.sortBy || 'name').trim();
    const thresholdRaw = Number(req.query.threshold);
    const threshold = Number.isFinite(thresholdRaw) && thresholdRaw >= 0 ? thresholdRaw : 10;

    const result = buildProductMasterList({
      startDate,
      endDate,
      category,
      supplier,
      activity,
      q,
      threshold,
      sortBy,
    });

    res.json({
      items: result.items,
      summary: result.summary,
      latestRate: result.latestRate,
      threshold,
    });
  });

  app.get('/api/products/:code/profile', (req, res) => {
    const code = String(req.params.code || '').trim();
    const startDate = String(req.query.startDate || '').trim();
    const endDate = String(req.query.endDate || '').trim();
    const thresholdRaw = Number(req.query.threshold);
    const threshold = Number.isFinite(thresholdRaw) && thresholdRaw >= 0 ? thresholdRaw : 10;

    const catItem = getCatalogInfoForCode(code);
    if (!catItem) {
      return res.status(404).json({ error: 'Producto no encontrado.' });
    }

    const latestRate = getLatestEffectiveRate();
    const costHistory = Array.isArray(productCostHistory[code]) ? productCostHistory[code] : [];
    const purchaseHistoryEntries = costHistory.filter((e) => e.source === 'compra');

    // Estadisticas de costo
    const costValues = costHistory.map((e) => Number(e.costUsd) || 0).filter((v) => v > 0);
    const minCostUsd = costValues.length > 0 ? round4(Math.min(...costValues)) : 0;
    const maxCostUsd = costValues.length > 0 ? round4(Math.max(...costValues)) : 0;
    const avgCostUsd =
      costValues.length > 0
        ? round4(costValues.reduce((acc, v) => acc + v, 0) / costValues.length)
        : 0;
    const latestCostUsd = round4(
      (purchaseHistoryEntries[0] && purchaseHistoryEntries[0].costUsd) ||
        (costHistory[0] && costHistory[0].costUsd) ||
        catItem.cost ||
        0
    );
    const prevCostUsd = round4(
      (purchaseHistoryEntries[0] && purchaseHistoryEntries[0].prevCostUsd > 0
        ? purchaseHistoryEntries[0].prevCostUsd
        : costHistory[1] && costHistory[1].costUsd) || 0
    );
    const changePct =
      prevCostUsd > 0 && latestCostUsd > 0
        ? round2(((latestCostUsd - prevCostUsd) / prevCostUsd) * 100)
        : 0;

    // Comparativa por proveedor (clave: ver quien vendio mas barato/caro)
    const supCompMap = new Map();
    for (let i = 0; i < purchaseHistoryEntries.length; i += 1) {
      const e = purchaseHistoryEntries[i];
      const sk = e.supplierCode || e.supplierName || 'SIN_PROV';
      let sc = supCompMap.get(sk);
      if (!sc) {
        sc = {
          supplierCode: e.supplierCode || '',
          supplierName: e.supplierName || 'SIN PROVEEDOR',
          supplierRif: e.supplierRif || '',
          purchasesCount: 0,
          totalQty: 0,
          lastDate: e.date,
          lastCostUsd: e.costUsd,
          minCostUsd: e.costUsd,
          maxCostUsd: e.costUsd,
          costSum: 0,
        };
        supCompMap.set(sk, sc);
      }
      sc.purchasesCount += 1;
      sc.totalQty += Number(e.qty) || 0;
      sc.costSum += Number(e.costUsd) || 0;
      if (e.costUsd < sc.minCostUsd) sc.minCostUsd = e.costUsd;
      if (e.costUsd > sc.maxCostUsd) sc.maxCostUsd = e.costUsd;
      if (e.date >= sc.lastDate) {
        sc.lastDate = e.date;
        sc.lastCostUsd = e.costUsd;
      }
    }

    const supplierComparisonRaw = Array.from(supCompMap.values()).map((sc) => ({
      supplierCode: sc.supplierCode,
      supplierName: sc.supplierName,
      supplierRif: sc.supplierRif,
      purchasesCount: sc.purchasesCount,
      totalQty: round3(sc.totalQty),
      lastDate: sc.lastDate,
      lastCostUsd: round4(sc.lastCostUsd),
      minCostUsd: round4(sc.minCostUsd),
      maxCostUsd: round4(sc.maxCostUsd),
      avgCostUsd: sc.purchasesCount > 0 ? round4(sc.costSum / sc.purchasesCount) : 0,
      isCheapest: false,
    }));
    supplierComparisonRaw.sort((a, b) => a.lastCostUsd - b.lastCostUsd);
    if (supplierComparisonRaw.length > 0) {
      supplierComparisonRaw[0].isCheapest = true;
    }

    // Compras detalladas de este producto (facturas reales)
    const purchases = [];
    const invKeys = Object.keys(purchasesData.invoices);
    for (let i = 0; i < invKeys.length; i += 1) {
      const doc = purchasesData.invoices[invKeys[i]];
      if (!doc) continue;
      if (startDate && doc.date < startDate) continue;
      if (endDate && doc.date > endDate) continue;
      const lines = Array.isArray(doc.lines) ? doc.lines : [];
      for (let j = 0; j < lines.length; j += 1) {
        const l = lines[j];
        if (!l || l.code !== code) continue;
        const rate = resolveRateForDate(doc.date, doc.exchangeRate);
        purchases.push({
          rowId: `${doc.key}:${l.code}:${j}`,
          docKey: doc.key,
          docNumber: doc.docNumber,
          controlNumber: doc.controlNumber || '',
          date: doc.date,
          supplierCode: doc.supplierCode || '',
          supplierName: doc.supplierName || 'SIN PROVEEDOR',
          supplierRif: doc.supplierRif || '',
          condition: doc.condition || '',
          qty: round3(l.qty),
          prevCostUsd: round4(l.prevCostUsd),
          unitCostUsd: round4(l.unitCostUsd),
          ivaPct: round2(l.ivaPct),
          unitIvaUsd: round4(l.unitIvaUsd),
          lineBaseUsd: round2(l.lineBaseUsd),
          lineIvaUsd: round2(l.lineIvaUsd),
          lineTotalUsd: round2(l.lineTotalUsd),
          exchangeRate: rate,
          unitCostBs: rate > 1 ? round2(l.unitCostUsd * rate) : 0,
        });
      }
    }
    purchases.sort((a, b) => b.date.localeCompare(a.date));

    // Ventas de este producto
    let totalCajaQty = 0;
    let totalNotaQty = 0;
    let totalCajaUsd = 0;
    let totalCajaBs = 0;
    let totalNotaUsd = 0;
    let totalNotaBs = 0;
    let lastSaleDate = '';
    const salesByDay = [];

    const dayKeys = Object.keys(salesData.byDay || {}).sort().reverse();
    for (let i = 0; i < dayKeys.length; i += 1) {
      const d = dayKeys[i];
      if (startDate && d < startDate) continue;
      if (endDate && d > endDate) continue;
      const bucket = salesData.byDay[d];
      if (!bucket || !Array.isArray(bucket[code])) continue;
      const r = bucket[code];
      const cQty = round3(Number(r[0]) || 0);
      const nQty = round3(Number(r[1]) || 0);
      const cUsd = round2(Number(r[2]) || 0);
      const nUsd = round2(Number(r[3]) || 0);
      const cBs = round2(Number(r[4]) || 0);
      const nBs = round2(Number(r[7]) || 0);
      if (cQty === 0 && nQty === 0 && cUsd === 0 && nUsd === 0) continue;

      totalCajaQty += cQty;
      totalNotaQty += nQty;
      totalCajaUsd += cUsd;
      totalCajaBs += cBs;
      totalNotaUsd += nUsd;
      totalNotaBs += nBs;
      if (!lastSaleDate || d > lastSaleDate) lastSaleDate = d;
      salesByDay.push({
        date: d,
        cajaQty: cQty,
        notaQty: nQty,
        totalQty: round3(cQty + nQty),
        cajaUsd: cUsd,
        cajaBs: cBs,
        notaUsd: nUsd,
        notaBs: nBs,
        totalUsd: round2(cUsd + nUsd),
        totalBs: round2(cBs + nBs),
      });
    }

    const totalQty = round3(totalCajaQty + totalNotaQty);
    const activeDays = salesByDay.length;
    const avgDailyQty = activeDays > 0 ? round3(totalQty / activeDays) : 0;

    // Otros modulos: Verduras + Comparaciones de Precios
    const normName = normalizeText(catItem.name || '');
    const verduraProduct =
      state.products.find((p) => p.a2Code && p.a2Code === code) ||
      state.products.find((p) => normalizeText(p.name) === normName) ||
      null;
    const verduraMovements = verduraProduct
      ? state.movements
          .filter((mv) => mv.productId === verduraProduct.id)
          .slice()
          .sort((a, b) => b.date.localeCompare(a.date))
          .slice(0, 50)
      : [];
    const verduraManualCosts = verduraProduct
      ? state.costHistory
          .filter((c) => c.productId === verduraProduct.id)
          .slice()
          .sort((a, b) => b.date.localeCompare(a.date))
          .slice(0, 30)
      : [];

    const priceComparisons = [];
    for (let i = 0; i < (state.priceComparisons || []).length; i += 1) {
      const list = state.priceComparisons[i];
      if (!list || !Array.isArray(list.items)) continue;
      for (let j = 0; j < list.items.length; j += 1) {
        const it = list.items[j];
        if (it.a2Code === code || (normName && normalizeText(it.name) === normName)) {
          priceComparisons.push({
            listId: list.id,
            listTitle: list.title,
            competitorName: list.competitorName,
            ourPrice: it.ourPrice,
            competitorPrice: it.competitorPrice,
            diff: round2(it.ourPrice - it.competitorPrice),
            updatedAt: it.updatedAt || list.updatedAt,
          });
        }
      }
    }

    const mult = catItem.isExempt ? 1 : 1 + (catItem.taxRate || 0) / 100;
    const salePriceBase = round2(
      catItem.salePriceBase > 0
        ? catItem.salePriceBase
        : catItem.salePrice > 0
          ? catItem.salePrice / mult
          : 0
    );
    const salePrice = round2(catItem.salePrice > 0 ? catItem.salePrice : salePriceBase * mult);
    const catalogUtilityPct = round2(Number(catItem.utilityPercent) || 0);
    const realMarginPct =
      latestCostUsd > 0 && salePriceBase > 0
        ? round2(((salePriceBase - latestCostUsd) / latestCostUsd) * 100)
        : latestCostUsd > 0 && salePriceBase <= 0
          ? -100
          : 0;
    let alertLevel = 'ok';
    if (latestCostUsd > 0) {
      if (salePriceBase <= 0 || realMarginPct <= 0) alertLevel = 'critical';
      else if (realMarginPct < threshold) alertLevel = 'low_margin';
      else if (changePct > 0.5) alertLevel = 'cost_up';
      else if (changePct < -0.5) alertLevel = 'cost_down';
    }

    return res.json({
      product: {
        code,
        reference: catItem.reference || '',
        name: catItem.name || code,
        brand: catItem.brand || '',
        categoryCode: catItem.categoryCode || 'SIN_CAT',
        categoryName: catItem.categoryName || 'SIN CATEGORIA',
        isVerdura: Boolean(catItem.isVerdura),
        isExempt: catItem.isExempt !== false,
        taxRate: round2(Number(catItem.taxRate) || 0),
        costUsd: latestCostUsd,
        costBs: latestRate > 1 ? round2(latestCostUsd * latestRate) : 0,
        salePriceBase,
        salePrice,
        salePriceBs: latestRate > 1 ? round2(salePrice * latestRate) : 0,
        catalogUtilityPct,
        realMarginPct,
        alertLevel,
        latestRate,
      },
      costStats: {
        minCostUsd,
        maxCostUsd,
        avgCostUsd,
        latestCostUsd,
        prevCostUsd,
        changePct,
        entriesCount: costHistory.length,
        suppliersCount: supplierComparisonRaw.length,
      },
      costHistory,
      supplierComparison: supplierComparisonRaw,
      purchases,
      sales: {
        totalCajaQty: round3(totalCajaQty),
        totalNotaQty: round3(totalNotaQty),
        totalQty,
        totalCajaUsd: round2(totalCajaUsd),
        totalCajaBs: round2(totalCajaBs),
        totalNotaUsd: round2(totalNotaUsd),
        totalNotaBs: round2(totalNotaBs),
        totalUsd: round2(totalCajaUsd + totalNotaUsd),
        totalBs: round2(totalCajaBs + totalNotaBs),
        activeDays,
        avgDailyQty,
        lastSaleDate,
        byDay: salesByDay.slice(0, 60),
      },
      otherModules: {
        verduraProduct,
        verduraMovements,
        verduraManualCosts,
        priceComparisons,
      },
    });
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

  // Endpoints de Tasas de Cambio (Bs por 1 $) por fecha
  app.get('/api/exchange-rates', (_req, res) => {
    res.json({
      manual: state.exchangeRates || {},
      auto: salesData.ratesByDay || {},
      effective: getMergedRatesMap(),
    });
  });

  app.put('/api/exchange-rates', (req, res) => {
    const { date, rate } = req.body || {};
    const dt = String(date || '').trim();
    const num = Number(rate);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dt) || !Number.isFinite(num) || num <= 0) {
      return res.status(400).json({ error: 'Fecha o tasa inválida.' });
    }
    if (!state.exchangeRates) state.exchangeRates = {};
    state.exchangeRates[dt] = round2(num);
    saveState();
    broadcastState();
    broadcast({ type: 'sales-updated', meta: salesData.meta });
    return res.json({
      manual: state.exchangeRates,
      auto: salesData.ratesByDay || {},
      effective: getMergedRatesMap(),
    });
  });

  app.delete('/api/exchange-rates/:date', (req, res) => {
    const dt = String(req.params.date || '').trim();
    if (state.exchangeRates && dt in state.exchangeRates) {
      delete state.exchangeRates[dt];
      saveState();
      broadcastState();
      broadcast({ type: 'sales-updated', meta: salesData.meta });
    }
    return res.json({
      manual: state.exchangeRates || {},
      auto: salesData.ratesByDay || {},
      effective: getMergedRatesMap(),
    });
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
    const client = String(req.query.client || 'all').trim();
    const entityType = String(req.query.entityType || 'all').trim();
    const q = String(req.query.q || '').trim();
    const rawLimit = Number.parseInt(String(req.query.limit || '50'), 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(50, Math.max(1, rawLimit)) : 50;
    const rawPage = Number.parseInt(String(req.query.page || '1'), 10);

    const { rows, totals } = aggregateSalesRange({
      startDate,
      endDate,
      channel,
      category,
      client,
      entityType,
      q,
    });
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
    const client = String(req.query.client || 'all').trim();
    const entityType = String(req.query.entityType || 'all').trim();
    const q = String(req.query.q || '').trim();

    const { rows, totals } = aggregateSalesRange({
      startDate,
      endDate,
      channel,
      category,
      client,
      entityType,
      q,
    });
    return res.json({
      items: rows.slice(0, 5000),
      totals,
    });
  });

  app.get('/api/sales/clients', (_req, res) => {
    const map = new Map();
    for (const doc of salesDocsMap.values()) {
      const name = String(doc.clientName || 'CONSUMIDOR FINAL').trim();
      const key = normalizeText(name);
      let entry = map.get(key);
      if (!entry) {
        entry = {
          name,
          rif: doc.clientRif || '',
          entityType: 'cliente',
          count: 0,
          facturasCount: 0,
          notasCount: 0,
        };
        map.set(key, entry);
      }
      entry.count += 1;
      if (doc.channel === 'caja') entry.facturasCount += 1;
      else entry.notasCount += 1;
      if (!entry.rif && doc.clientRif) entry.rif = doc.clientRif;
    }
    const list = Array.from(map.values())
      .map((entry) => ({
        ...entry,
        entityType: classifyClientEntity(entry.name, entry.rif, entry.notasCount),
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 2000);
    return res.json(list);
  });

  app.get('/api/sales/audit', (req, res) => {
    const startDate = String(req.query.startDate || '').trim();
    const endDate = String(req.query.endDate || '').trim();
    const channel = ['caja', 'nota', 'all'].includes(String(req.query.channel || 'all'))
      ? String(req.query.channel || 'all')
      : 'all';
    const audit = analyzeSalesAudit({ startDate, endDate, channel });
    return res.json({
      summary: audit.summary,
      duplicateGroups: audit.duplicateGroups,
      incompleteDocs: audit.incompleteDocs,
      excludedDocs: audit.excludedDocs,
    });
  });

  // =========================================================================
  // CUADRE DE CAJAS, CORTES X / CIERRES Z Y CONCILIADOR DE TICKETS DE PUNTOS
  // =========================================================================
  function getPaymentMethodMeta(key) {
    const defaults = {
      efectivo_bs: { key: 'efectivo_bs', label: 'Efectivo (Bs.)', currency: 'BS', isCustom: false, code: 0 },
      debito: { key: 'debito', label: 'Tarjeta de Débito (Punto)', currency: 'BS', isCustom: false, code: 2 },
      transferencia: { key: 'transferencia', label: 'Transferencia / Pago Móvil', currency: 'BS', isCustom: false, code: 8 },
      credito: { key: 'credito', label: 'Tarjeta de Crédito', currency: 'BS', isCustom: false, code: 3 },
      cheque: { key: 'cheque', label: 'Cheque', currency: 'BS', isCustom: false, code: 1 },
    };
    const found = registerClosuresData.paymentCatalog.find((m) => m && m.key === key) || defaults[key];
    const base = found || {
      key,
      label: key.startsWith('custom_') ? `Forma Pago #${key.slice(7)}` : key,
      currency: 'BS',
      isCustom: key.startsWith('custom_'),
      code: Number(key.replace(/\D+/g, '')) || 0,
    };
    const customLabel = state.paymentMethodLabels && state.paymentMethodLabels[key];
    return {
      ...base,
      label: typeof customLabel === 'string' && customLabel.trim() ? customLabel.trim() : base.label,
    };
  }

  function resolveUserDisplay(userRaw, userCode) {
    const users = registerClosuresData.a2Users || {};
    if (userRaw && users[userRaw]) return users[userRaw];
    if (userCode && users[String(userCode)]) return users[String(userCode)];
    if (userRaw) {
      const m = String(userRaw).match(/^(\d+)/);
      if (m && users[m[1]]) return `${users[m[1]]} (${userRaw})`;
      return userRaw;
    }
    return userCode ? `Cajero #${userCode}` : 'Sin cajero';
  }

  function buildRegisterClosuresForDate(targetDate, mode = 'all') {
    const dateSet = new Set();
    for (let i = 0; i < registerClosuresData.closures.length; i += 1) {
      const c = registerClosuresData.closures[i];
      if (c && c.date) dateSet.add(c.date);
    }
    for (const doc of salesDocsMap.values()) {
      if (doc && doc.channel === 'caja' && doc.date) dateSet.add(doc.date);
    }
    const availableDates = Array.from(dateSet).sort((a, b) => b.localeCompare(a));
    const effectiveDate =
      targetDate && /^\d{4}-\d{2}-\d{2}$/.test(targetDate)
        ? targetDate
        : availableDates[0] || '';
    const exchangeRate = effectiveDate ? resolveRateForDate(effectiveDate, 0) : 0;

    // Recolectar todas las facturas de caja de la fecha
    const cajaDocsDay = [];
    let dayHasAnyPayBlob = false;
    for (const doc of salesDocsMap.values()) {
      if (!doc || doc.channel !== 'caja' || doc.date !== effectiveDate) continue;
      if (Array.isArray(doc.pays) && doc.pays.length > 0) dayHasAnyPayBlob = true;
      cajaDocsDay.push(doc);
    }

    const officialClosuresDay = registerClosuresData.closures.filter(
      (c) => c && c.date === effectiveDate
    );

    const parseDocInt = (docNumber) => {
      const digits = String(docNumber || '').replace(/\D+/g, '');
      const n = Number.parseInt(digits, 10);
      return Number.isFinite(n) ? n : 0;
    };

    const rawClosures = [...officialClosuresDay];
    const coveredByZ = new Set();
    for (let i = 0; i < officialClosuresDay.length; i += 1) {
      const c = officialClosuresDay[i];
      if (c.type === 'Z' || c.type === 'X') {
        coveredByZ.add(normalizeText(c.machineName));
      }
    }

    // Cajas con facturas del dia que NO tienen cierre oficial -> Corte EN VIVO automatico
    const liveByMachine = new Map();
    for (let i = 0; i < cajaDocsDay.length; i += 1) {
      const doc = cajaDocsDay[i];
      if (getDocExclusion(doc.key)) continue;
      const mNorm = normalizeText(doc.machineName || doc.serie || 'SIN CAJA');
      if (coveredByZ.has(mNorm)) continue;
      if (!liveByMachine.has(mNorm)) {
        liveByMachine.set(mNorm, {
          machineName: doc.machineName || doc.serie || 'SIN CAJA',
          docs: [],
        });
      }
      liveByMachine.get(mNorm).docs.push(doc);
    }

    for (const grp of liveByMachine.values()) {
      const sorted = [...grp.docs].sort((a, b) => (Number(a.horaMs) || 0) - (Number(b.horaMs) || 0));
      const nums = sorted.map((d) => parseDocInt(d.docNumber)).filter((n) => n > 0);
      const docStart = nums.length > 0 ? Math.min(...nums) : 0;
      const docEnd = nums.length > 0 ? Math.max(...nums) : 0;
      const firstDoc = sorted[0];
      const lastDoc = sorted[sorted.length - 1];
      let bruto = 0;
      let iva = 0;
      let igtf = 0;
      for (let i = 0; i < sorted.length; i += 1) {
        const d = sorted[i];
        bruto += Number(d.totalBruto) || 0;
        iva += Number(d.ivaAmount) || 0;
        igtf += Number(d.igtfAmount) || 0;
      }
      rawClosures.push({
        key: `${effectiveDate}|${grp.machineName}|LIVE|${docStart}-${docEnd}|0`,
        date: effectiveDate,
        endDate: effectiveDate,
        machineName: grp.machineName,
        userRaw: '',
        userCode: firstDoc?.userCode || 0,
        type: 'LIVE',
        startTime: firstDoc?.timeStr || '',
        endTime: lastDoc?.timeStr || '',
        startMs: Number(firstDoc?.horaMs) || 0,
        endMs: Number(lastDoc?.horaMs) || 0,
        docStart,
        docEnd,
        cierreFiscal: 0,
        numFacturas: sorted.length,
        numDevoluciones: 0,
        bruto: round2(bruto),
        gravable: 0,
        exento: 0,
        iva: round2(iva),
        totalNeto: round2(bruto + iva + igtf),
        efectivo: 0,
        cheque: 0,
        tDebito: 0,
        tCredito: 0,
        otrosCesta: 0,
        hasXCopy: false,
      });
    }

    const closuresBuilt = [];
    const internalTicketsMap = new Map();

    for (let i = 0; i < rawClosures.length; i += 1) {
      const cl = rawClosures[i];
      if (mode !== 'all' && cl.type !== mode) continue;

      const mNorm = normalizeText(cl.machineName);
      let matchedDocs = [];
      let excludedDocsCount = 0;

      for (let j = 0; j < cajaDocsDay.length; j += 1) {
        const doc = cajaDocsDay[j];
        const dmNorm = normalizeText(doc.machineName || doc.serie || 'SIN CAJA');
        const num = parseDocInt(doc.docNumber);
        const inRange = cl.docStart > 0 && cl.docEnd >= cl.docStart
          ? num >= cl.docStart && num <= cl.docEnd
          : true;
        if (dmNorm === mNorm && inRange) {
          if (getDocExclusion(doc.key)) {
            excludedDocsCount += 1;
            continue;
          }
          matchedDocs.push(doc);
        }
      }

      // Fallback si el nombre del equipo cambio pero el rango de correlativo coincide exacto
      if (matchedDocs.length === 0 && cl.docStart > 0 && cl.docEnd >= cl.docStart) {
        for (let j = 0; j < cajaDocsDay.length; j += 1) {
          const doc = cajaDocsDay[j];
          const num = parseDocInt(doc.docNumber);
          if (num >= cl.docStart && num <= cl.docEnd) {
            if (getDocExclusion(doc.key)) {
              excludedDocsCount += 1;
              continue;
            }
            matchedDocs.push(doc);
          }
        }
      }

      let docsBruto = 0;
      let docsIva = 0;
      let docsIgtf = 0;
      let docsNeto = 0;
      let docsVueltoBs = 0;
      let closureHasPays = false;
      const methodMap = new Map();
      const ticketsList = [];

      const ensureMethod = (methodKey) => {
        if (!methodMap.has(methodKey)) {
          const meta = getPaymentMethodMeta(methodKey);
          methodMap.set(methodKey, {
            key: methodKey,
            label: meta.label,
            currency: meta.currency,
            isCustom: meta.isCustom,
            count: 0,
            systemBs: 0,
            systemUsd: 0,
            igtfBs: 0,
            igtfUsd: 0,
            vueltoBs: 0,
            bankCodes: new Set(),
            hasTicketDetail: false,
          });
        }
        return methodMap.get(methodKey);
      };

      for (let j = 0; j < matchedDocs.length; j += 1) {
        const doc = matchedDocs[j];
        docsBruto += Number(doc.totalBruto) || 0;
        docsIva += Number(doc.ivaAmount) || 0;
        docsIgtf += Number(doc.igtfAmount) || 0;
        docsNeto += Number(doc.totalNeto) || 0;
        docsVueltoBs += Number(doc.vuelto) || 0;

        if (Array.isArray(doc.pays) && doc.pays.length > 0) {
          closureHasPays = true;
          for (let pIdx = 0; pIdx < doc.pays.length; pIdx += 1) {
            const p = doc.pays[pIdx];
            const methodKey = p[0];
            const amtBs = Number(p[1]) || 0;
            const amtUsd = Number(p[2]) || 0;
            const igtfBs = Number(p[3]) || 0;
            const igtfUsd = Number(p[4]) || 0;
            const bankCode = String(p[5] || '').trim();
            const m = ensureMethod(methodKey);
            m.count += 1;
            m.systemBs += amtBs;
            m.systemUsd += amtUsd;
            m.igtfBs += igtfBs;
            m.igtfUsd += igtfUsd;
            m.hasTicketDetail = true;
            if (bankCode) m.bankCodes.add(bankCode);

            const physicalAmount = m.currency === 'USD' ? round2(amtUsd + igtfUsd) : round2(amtBs);
            ticketsList.push({
              id: `${doc.key}-${pIdx}`,
              docKey: doc.key,
              docNumber: doc.docNumber,
              timeStr: doc.timeStr || '',
              clientName: doc.clientName || 'CONSUMIDOR FINAL',
              methodKey,
              methodLabel: m.label,
              bankCode,
              bankName: (bankCode && registerClosuresData.banks[bankCode]) || '',
              currency: m.currency,
              amountBs: round2(amtBs),
              amountUsd: round2(amtUsd),
              igtfBs: round2(igtfBs),
              igtfUsd: round2(igtfUsd),
              physicalAmount,
            });
          }
        }
      }

      if (closureHasPays) {
        if (methodMap.has('efectivo_bs') && docsVueltoBs > 0) {
          const ef = methodMap.get('efectivo_bs');
          ef.vueltoBs = round2(docsVueltoBs);
          ef.systemBs = Math.max(0, ef.systemBs - docsVueltoBs);
        }
      } else if (cl.type !== 'LIVE') {
        // Fallback: usar columnas agregadas de SCierresCaja.dat cuando no hay .blb
        const addAgg = (key, amt) => {
          if (amt <= 0) return;
          const m = ensureMethod(key);
          m.count = 0;
          m.systemBs = round2(amt);
          m.hasTicketDetail = false;
        };
        addAgg('efectivo_bs', Number(cl.efectivo) || 0);
        addAgg('debito', Number(cl.tDebito) || 0);
        addAgg('credito', Number(cl.tCredito) || 0);
        addAgg('cheque', Number(cl.cheque) || 0);
        addAgg('transferencia', Number(cl.otrosCesta) || 0);
      }

      internalTicketsMap.set(cl.key, ticketsList);

      const recon =
        state.registerReconciliations && state.registerReconciliations[cl.key]
          ? state.registerReconciliations[cl.key]
          : null;
      const countedByMethod = (recon && recon.countedByMethod) || {};
      const ticketsByMethod = (recon && recon.ticketsByMethod) || {};

      let hasAnyCounted = false;
      let totalExpectedBs = 0;
      let totalCountedBs = 0;
      let totalDiffBs = 0;

      const methodOrder = ['efectivo_bs', 'debito', 'transferencia', 'custom_2', 'custom_3', 'credito', 'custom_4', 'custom_1', 'custom_5', 'custom_6', 'cheque'];
      const methods = Array.from(methodMap.values())
        .sort((a, b) => {
          const ia = methodOrder.indexOf(a.key);
          const ib = methodOrder.indexOf(b.key);
          if (ia >= 0 && ib >= 0) return ia - ib;
          if (ia >= 0) return -1;
          if (ib >= 0) return 1;
          return b.systemBs - a.systemBs;
        })
        .map((m) => {
          const expectedNative = m.currency === 'USD' ? round2(m.systemUsd + m.igtfUsd) : round2(m.systemBs);
          const expectedBs = round2(m.systemBs + (m.currency === 'USD' ? m.igtfBs : 0));
          const rawCounted = countedByMethod[m.key];
          const isCounted = rawCounted !== undefined && rawCounted !== null && rawCounted !== '' && Number.isFinite(Number(rawCounted));
          const countedNative = isCounted ? round2(Number(rawCounted)) : null;
          const diffNative = isCounted ? round2(countedNative - expectedNative) : 0;
          const countedBs = isCounted
            ? m.currency === 'USD' && exchangeRate > 0
              ? round2(countedNative * exchangeRate)
              : countedNative
            : 0;
          const diffBs = isCounted
            ? m.currency === 'USD' && exchangeRate > 0
              ? round2(diffNative * exchangeRate)
              : diffNative
            : 0;

          if (isCounted) {
            hasAnyCounted = true;
            totalCountedBs += countedBs;
            totalDiffBs += diffBs;
          }
          totalExpectedBs += expectedBs;

          const manualTks = Array.isArray(ticketsByMethod[m.key]) ? ticketsByMethod[m.key] : [];
          const manualTksSum = round2(manualTks.reduce((acc, t) => acc + (Number(t?.amount) || 0), 0));
          const bankNames = Array.from(m.bankCodes)
            .map((bc) => registerClosuresData.banks[bc] || `Banco ${bc}`)
            .filter(Boolean);

          return {
            key: m.key,
            label: m.label,
            currency: m.currency,
            isCustom: m.isCustom,
            count: m.count,
            systemBs: round2(m.systemBs),
            systemUsd: round2(m.systemUsd),
            igtfBs: round2(m.igtfBs),
            igtfUsd: round2(m.igtfUsd),
            vueltoBs: round2(m.vueltoBs),
            expectedNative,
            expectedBs,
            bankNames,
            hasTicketDetail: m.hasTicketDetail,
            countedNative,
            diffNative,
            countedBs,
            diffBs,
            ticketsCount: manualTks.length,
            ticketsSum: manualTksSum,
          };
        });

      const systemTotalBs =
        cl.type === 'LIVE'
          ? round2(docsNeto + docsIgtf)
          : totalExpectedBs > 0 && closureHasPays
            ? round2(totalExpectedBs)
            : round2(cl.bruto + cl.iva + docsIgtf);

      const status = !hasAnyCounted ? 'pending' : Math.abs(totalDiffBs) <= 1.0 ? 'balanced' : 'diff';

      closuresBuilt.push({
        key: cl.key,
        date: cl.date,
        machineName: cl.machineName,
        userRaw: cl.userRaw || '',
        userName: resolveUserDisplay(cl.userRaw, cl.userCode || matchedDocs[0]?.userCode || 0),
        type: cl.type,
        startTime: cl.startTime || '',
        endTime: cl.endTime || '',
        docStart: cl.docStart || 0,
        docEnd: cl.docEnd || 0,
        cierreFiscal: cl.cierreFiscal || 0,
        invoicesCount: matchedDocs.length || cl.numFacturas || 0,
        officialInvoicesCount: cl.numFacturas || matchedDocs.length || 0,
        excludedDocsCount,
        brutoBs: round2(cl.bruto || docsBruto),
        ivaBs: round2(cl.iva || docsIva),
        igtfBs: round2(docsIgtf),
        systemTotalBs,
        totalExpectedBs: round2(totalExpectedBs),
        totalCountedBs: round2(totalCountedBs),
        totalDiffBs: round2(totalDiffBs),
        hasAnyCounted,
        hasPaymentDetail: closureHasPays,
        status,
        methods,
        reconciliation: recon || null,
      });
    }

    closuresBuilt.sort((a, b) => {
      const mCmp = String(a.machineName || '').localeCompare(String(b.machineName || ''), 'es');
      if (mCmp !== 0) return mCmp;
      return String(a.startTime || '').localeCompare(String(b.startTime || ''));
    });

    const summary = {
      closuresCount: closuresBuilt.length,
      zCount: closuresBuilt.filter((c) => c.type === 'Z').length,
      xCount: closuresBuilt.filter((c) => c.type === 'X').length,
      liveCount: closuresBuilt.filter((c) => c.type === 'LIVE').length,
      balancedCount: closuresBuilt.filter((c) => c.status === 'balanced').length,
      diffCount: closuresBuilt.filter((c) => c.status === 'diff').length,
      pendingCount: closuresBuilt.filter((c) => c.status === 'pending').length,
      totalInvoices: closuresBuilt.reduce((acc, c) => acc + c.invoicesCount, 0),
      totalSystemBs: round2(closuresBuilt.reduce((acc, c) => acc + c.systemTotalBs, 0)),
      totalCountedBs: round2(closuresBuilt.reduce((acc, c) => acc + c.totalCountedBs, 0)),
      totalDiffBs: round2(closuresBuilt.reduce((acc, c) => acc + c.totalDiffBs, 0)),
    };

    return {
      date: effectiveDate,
      availableDates,
      exchangeRate,
      hasPaymentBlobs: Boolean(registerClosuresData.hasPaymentBlobs || dayHasAnyPayBlob),
      hasClosuresTable: officialClosuresDay.length > 0,
      paymentMethodLabels: state.paymentMethodLabels || {},
      summary,
      closures: closuresBuilt,
      internalTicketsMap,
    };
  }

  app.get('/api/registers/closures', (req, res) => {
    const targetDate = String(req.query.date || '').trim();
    const rawMode = String(req.query.mode || 'all').trim();
    const mode = ['all', 'Z', 'X', 'LIVE'].includes(rawMode) ? rawMode : 'all';
    const built = buildRegisterClosuresForDate(targetDate, mode);
    const { internalTicketsMap: _omit, ...payload } = built;
    return res.json(payload);
  });

  app.get('/api/registers/closures/:key/tickets', (req, res) => {
    const key = String(req.params.key || '');
    const rawMethods = String(req.query.methods || 'all').trim();
    const datePart = key.split('|')[0] || '';
    const built = buildRegisterClosuresForDate(datePart, 'all');
    const closure = built.closures.find((c) => c.key === key);
    if (!closure) {
      return res.status(404).json({ error: 'Cierre de caja no encontrado.' });
    }
    const allTickets = built.internalTicketsMap.get(key) || [];
    const selectedMethods =
      !rawMethods || rawMethods === 'all'
        ? closure.methods.filter((m) => m.hasTicketDetail).map((m) => m.key)
        : rawMethods
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
    const selectedSet = new Set(selectedMethods);
    const systemPayments = allTickets
      .filter((t) => selectedSet.has(t.methodKey))
      .sort((a, b) => String(a.timeStr || '').localeCompare(String(b.timeStr || '')) || String(a.docNumber).localeCompare(String(b.docNumber)));

    const recon = state.registerReconciliations && state.registerReconciliations[key];
    const ticketsByMethod = (recon && recon.ticketsByMethod) || {};
    const manualTickets = [];
    for (let i = 0; i < selectedMethods.length; i += 1) {
      const mk = selectedMethods[i];
      const list = ticketsByMethod[mk];
      if (!Array.isArray(list)) continue;
      for (let j = 0; j < list.length; j += 1) {
        manualTickets.push({ ...list[j], methodKey: mk });
      }
    }

    return res.json({
      closure,
      selectedMethods,
      systemPayments,
      manualTickets,
      exchangeRate: built.exchangeRate,
    });
  });

  app.put('/api/registers/reconciliations/:key', (req, res) => {
    const key = String(req.params.key || '').trim();
    if (!key) {
      return res.status(400).json({ error: 'Clave de cierre inválida.' });
    }
    const { countedByMethod, ticketsByMethod, notes, updatedBy } = req.body || {};
    if (!state.registerReconciliations) state.registerReconciliations = {};
    const prev = state.registerReconciliations[key] || {};
    const rec = {
      key,
      countedByMethod:
        countedByMethod && typeof countedByMethod === 'object'
          ? countedByMethod
          : prev.countedByMethod || {},
      ticketsByMethod:
        ticketsByMethod && typeof ticketsByMethod === 'object'
          ? ticketsByMethod
          : prev.ticketsByMethod || {},
      notes: typeof notes === 'string' ? notes : prev.notes || '',
      updatedBy: typeof updatedBy === 'string' && updatedBy.trim() ? updatedBy.trim() : prev.updatedBy || 'Usuario',
      updatedAt: new Date().toISOString(),
    };
    state.registerReconciliations[key] = rec;
    saveState();
    broadcastState();
    broadcast({ type: 'sales-updated', meta: salesData.meta });
    return res.json({ ok: true, reconciliation: rec });
  });

  app.delete('/api/registers/reconciliations/:key', (req, res) => {
    const key = String(req.params.key || '').trim();
    if (state.registerReconciliations && key in state.registerReconciliations) {
      delete state.registerReconciliations[key];
      saveState();
      broadcastState();
      broadcast({ type: 'sales-updated', meta: salesData.meta });
    }
    return res.json({ ok: true });
  });

  app.put('/api/registers/payment-labels', (req, res) => {
    const { labels } = req.body || {};
    if (!labels || typeof labels !== 'object' || Array.isArray(labels)) {
      return res.status(400).json({ error: 'Etiquetas inválidas.' });
    }
    const next = {};
    for (const [k, v] of Object.entries(labels)) {
      const clean = String(v || '').trim();
      if (k && clean) next[k] = clean.slice(0, 60);
    }
    state.paymentMethodLabels = next;
    saveState();
    broadcastState();
    broadcast({ type: 'sales-updated', meta: salesData.meta });
    return res.json({ ok: true, paymentMethodLabels: state.paymentMethodLabels });
  });

  app.get('/api/sales/exclusions', (_req, res) => {
    res.json(state.excludedSalesDocs || {});
  });

  app.post('/api/sales/exclusions', (req, res) => {
    const { key, docNumber, date, reason, excludedBy } = req.body || {};
    const cleanKey = String(key || '').trim();
    if (!cleanKey) {
      return res.status(400).json({ error: 'Clave de documento inválida.' });
    }
    const doc = salesDocsMap.get(cleanKey);
    if (!state.excludedSalesDocs) state.excludedSalesDocs = {};
    state.excludedSalesDocs[cleanKey] = {
      key: cleanKey,
      docNumber: doc ? doc.docNumber : String(docNumber || ''),
      date: doc ? doc.date : String(date || ''),
      reason: String(reason || '').trim() || 'Excluida del cierre (posible duplicada)',
      excludedBy: String(excludedBy || '').trim() || 'Usuario',
      excludedAt: new Date().toISOString(),
    };
    saveState();
    broadcastState();
    broadcast({ type: 'sales-updated', meta: salesData.meta });
    return res.json({ ok: true, excludedSalesDocs: state.excludedSalesDocs });
  });

  app.post('/api/sales/exclusions/bulk', (req, res) => {
    const { items, excludedBy } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'No hay documentos para excluir.' });
    }
    if (!state.excludedSalesDocs) state.excludedSalesDocs = {};
    const nowIso = new Date().toISOString();
    const who = String(excludedBy || '').trim() || 'Usuario';
    let added = 0;
    for (let i = 0; i < items.length; i += 1) {
      const row = items[i];
      const cleanKey = String(row?.key || '').trim();
      if (!cleanKey) continue;
      const doc = salesDocsMap.get(cleanKey);
      state.excludedSalesDocs[cleanKey] = {
        key: cleanKey,
        docNumber: doc ? doc.docNumber : String(row?.docNumber || ''),
        date: doc ? doc.date : String(row?.date || ''),
        reason: String(row?.reason || '').trim() || 'Duplicada detectada en Auditoría A2',
        excludedBy: who,
        excludedAt: nowIso,
      };
      added += 1;
    }
    if (added > 0) {
      saveState();
      broadcastState();
      broadcast({ type: 'sales-updated', meta: salesData.meta });
    }
    return res.json({ ok: true, added, excludedSalesDocs: state.excludedSalesDocs });
  });

  app.delete('/api/sales/exclusions/:key', (req, res) => {
    const cleanKey = String(req.params.key || '').trim();
    if (state.excludedSalesDocs && cleanKey in state.excludedSalesDocs) {
      delete state.excludedSalesDocs[cleanKey];
      saveState();
      broadcastState();
      broadcast({ type: 'sales-updated', meta: salesData.meta });
    }
    return res.json({ ok: true, excludedSalesDocs: state.excludedSalesDocs || {} });
  });

  app.get('/api/sales/docs', (req, res) => {
    const startDate = String(req.query.startDate || '').trim();
    const endDate = String(req.query.endDate || '').trim();
    const channel = ['caja', 'nota', 'all'].includes(String(req.query.channel || 'all'))
      ? String(req.query.channel || 'all')
      : 'all';
    const includeExcluded = String(req.query.includeExcluded ?? 'true') !== 'false';
    const client = String(req.query.client || 'all').trim();
    const filterClient = client && client !== 'all' ? normalizeText(client) : '';
    const entityType = String(req.query.entityType || 'all').trim();
    const filterEntity = entityType === 'empresa' || entityType === 'cliente' ? entityType : '';
    const entityMap = filterEntity ? getEntityTypesMap() : null;
    const normQ = normalizeText(req.query.q || '');
    const tokens = normQ ? normQ.split(/\s+/).filter(Boolean) : [];
    const rawLimit = Number.parseInt(String(req.query.limit || '50'), 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(50, Math.max(1, rawLimit)) : 50;
    const rawPage = Number.parseInt(String(req.query.page || '1'), 10);

    const audit = analyzeSalesAudit({ startDate, endDate, channel });
    const suspectedMap = audit.suspectedMap;

    const matched = [];
    let facturasCount = 0;
    let notasCount = 0;
    let totalQtyAll = 0;
    let baseBsAll = 0;
    let ivaBsAll = 0;
    let igtfBsAll = 0;
    let totalBsAll = 0;
    let baseUsdAll = 0;
    let ivaUsdAll = 0;
    let igtfUsdAll = 0;
    let totalUsdAll = 0;

    let a2DocsCount = 0;
    let a2FacturasCount = 0;
    let a2NotasCount = 0;
    let a2BaseBsAll = 0;
    let a2IvaBsAll = 0;
    let a2IgtfBsAll = 0;
    let a2TotalBsAll = 0;
    let a2TotalUsdAll = 0;
    let a2NotasBaseUsdAll = 0;
    let a2NotasIvaUsdAll = 0;
    let excludedCount = 0;
    let excludedBsAll = 0;
    let excludedUsdAll = 0;

    for (const doc of salesDocsMap.values()) {
      if (startDate && doc.date < startDate) continue;
      if (endDate && doc.date > endDate) continue;
      if (channel !== 'all' && doc.channel !== channel) continue;
      const normClient = normalizeText(doc.clientName);
      if (filterClient && normClient !== filterClient) continue;
      if (entityMap && entityMap.get(normClient) !== filterEntity) continue;

      if (tokens.length > 0) {
        let hay = `${doc.docNumber || ''} ${doc.serie || ''} ${doc.machineName || ''} ${doc.clientName || ''} ${doc.clientRif || ''}`;
        const docLines = Array.isArray(doc.lines) ? doc.lines : [];
        for (let i = 0; i < docLines.length; i += 1) {
          const code = docLines[i][0];
          const prod = resolveProductInfo(code);
          hay += ` ${code} ${prod?.name || ''}`;
        }
        const normHay = normalizeText(hay);
        let ok = true;
        for (let t = 0; t < tokens.length; t += 1) {
          if (!normHay.includes(tokens[t])) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
      }

      const computed = computeDocDetailData(doc);
      const susp = suspectedMap.get(doc.key);

      a2DocsCount += 1;
      if (doc.channel === 'caja') a2FacturasCount += 1;
      else {
        a2NotasCount += 1;
        a2NotasBaseUsdAll += computed.baseUsd;
        a2NotasIvaUsdAll += computed.ivaUsd;
      }
      a2BaseBsAll += computed.baseBs;
      a2IvaBsAll += computed.ivaBs;
      a2IgtfBsAll += computed.igtfBs;
      a2TotalBsAll += computed.totalBs;
      a2TotalUsdAll += computed.totalUsd;

      if (computed.isExcluded) {
        excludedCount += 1;
        excludedBsAll += computed.totalBs;
        excludedUsdAll += computed.totalUsd;
      } else {
        if (doc.channel === 'caja') facturasCount += 1;
        else notasCount += 1;
        totalQtyAll += computed.totalQty;
        baseBsAll += computed.baseBs;
        ivaBsAll += computed.ivaBs;
        igtfBsAll += computed.igtfBs;
        totalBsAll += computed.totalBs;
        baseUsdAll += computed.baseUsd;
        ivaUsdAll += computed.ivaUsd;
        igtfUsdAll += computed.igtfUsd;
        totalUsdAll += computed.totalUsd;
      }

      if (!includeExcluded && computed.isExcluded) continue;

      matched.push({
        key: doc.key,
        auto: doc.auto || 0,
        channel: doc.channel,
        currency: computed.currency,
        pricingBasis: computed.pricingBasis,
        docNumber: doc.docNumber,
        serie: doc.serie || '',
        date: doc.date,
        timeStr: doc.timeStr || '',
        machineName: doc.machineName || '',
        clientName: doc.clientName,
        clientRif: doc.clientRif || '',
        expectedItems: computed.expectedItems,
        itemsCount: Array.isArray(doc.lines) ? doc.lines.length : 0,
        totalQty: computed.totalQty,
        baseBs: computed.baseBs,
        ivaBs: computed.ivaBs,
        igtfBs: computed.igtfBs,
        totalBs: computed.totalBs,
        baseUsd: computed.baseUsd,
        ivaUsd: computed.ivaUsd,
        igtfUsd: computed.igtfUsd,
        totalUsd: computed.totalUsd,
        exchangeRate: computed.rate,
        detailStatus: computed.detailStatus,
        missingDetailBs: computed.missingDetailBs,
        isExcluded: computed.isExcluded,
        exclusionReason: computed.exclusion?.reason || undefined,
        isSuspectedDuplicate: Boolean(susp),
        duplicateConfidence: susp?.confidence || undefined,
        duplicateGroupId: susp?.groupId || undefined,
      });
    }

    matched.sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return b.auto - a.auto;
    });

    const total = matched.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const page = Number.isFinite(rawPage) && rawPage > 0 ? Math.min(rawPage, totalPages) : 1;
    const start = (page - 1) * limit;

    return res.json({
      items: matched.slice(start, start + limit),
      total,
      page,
      totalPages,
      limit,
      totals: {
        docsCount: facturasCount + notasCount,
        facturasCount,
        notasCount,
        totalQty: Math.round(totalQtyAll * 1000) / 1000,
        baseBs: round2(baseBsAll),
        ivaBs: round2(ivaBsAll),
        igtfBs: round2(igtfBsAll),
        totalBs: round2(totalBsAll),
        baseUsd: round2(baseUsdAll),
        ivaUsd: round2(ivaUsdAll),
        igtfUsd: round2(igtfUsdAll),
        totalUsd: round2(totalUsdAll),
        a2DocsCount,
        a2FacturasCount,
        a2NotasCount,
        a2BaseBs: round2(a2BaseBsAll),
        a2IvaBs: round2(a2IvaBsAll),
        a2IgtfBs: round2(a2IgtfBsAll),
        a2TotalBs: round2(a2TotalBsAll),
        a2TotalUsd: round2(a2TotalUsdAll),
        a2NotasBaseUsd: round2(a2NotasBaseUsdAll),
        a2NotasIvaUsd: round2(a2NotasIvaUsdAll),
        excludedCount,
        excludedBs: round2(excludedBsAll),
        excludedUsd: round2(excludedUsdAll),
        duplicateGroupsCount: audit.summary.duplicateGroupsCount,
        duplicateHighCount: audit.summary.duplicateHighCount,
        incompleteDocsCount: audit.summary.emptyDetailCount + audit.summary.partialDetailCount,
      },
    });
  });

  app.get('/api/sales/docs/:key', (req, res) => {
    const doc = salesDocsMap.get(String(req.params.key || ''));
    if (!doc) {
      return res.status(404).json({ error: 'Documento no encontrado.' });
    }
    const computed = computeDocDetailData(doc);
    return res.json({
      key: doc.key,
      channel: doc.channel,
      currency: computed.currency,
      pricingBasis: computed.pricingBasis,
      docNumber: doc.docNumber,
      serie: doc.serie || '',
      date: doc.date,
      timeStr: doc.timeStr || '',
      machineName: doc.machineName || '',
      clientName: doc.clientName,
      clientRif: doc.clientRif || '',
      expectedItems: computed.expectedItems,
      itemsCount: computed.lines.length,
      totalQty: computed.totalQty,
      baseBs: computed.baseBs,
      taxableBaseBs: computed.taxableBaseBs,
      exemptBs: computed.exemptBs,
      ivaBs: computed.ivaBs,
      igtfBs: computed.igtfBs,
      totalBs: computed.totalBs,
      baseUsd: computed.baseUsd,
      taxableBaseUsd: computed.taxableBaseUsd,
      exemptUsd: computed.exemptUsd,
      ivaUsd: computed.ivaUsd,
      igtfUsd: computed.igtfUsd,
      totalUsd: computed.totalUsd,
      exchangeRate: computed.rate,
      detailStatus: computed.detailStatus,
      missingDetailBs: computed.missingDetailBs,
      isExcluded: computed.isExcluded,
      exclusion: computed.exclusion || null,
      exclusionReason: computed.exclusion?.reason || undefined,
      lines: computed.lines,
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
    const notaUsdAcc = Object.create(null);
    for (const code of codeSet) {
      const prod = resolveProductInfo(code);
      result[code] = {
        code,
        name: prod?.name || '',
        salePrice: Number.isFinite(prod?.salePrice) ? prod.salePrice : 0,
        cost: Number.isFinite(prod?.cost) ? prod.cost : 0,
        notaUnitCost: 0,
        caja: 0,
        nota: 0,
        total: 0,
      };
      notaUsdAcc[code] = 0;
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
        if (pair.length >= 4 && Number(pair[3]) > 0) {
          notaUsdAcc[code] += Number(pair[3]);
        }
      }
    }

    // Descontar facturas o notas excluidas del cierre en este rango
    const exclKeys = state.excludedSalesDocs ? Object.keys(state.excludedSalesDocs) : [];
    for (let i = 0; i < exclKeys.length; i += 1) {
      const doc = salesDocsMap.get(exclKeys[i]);
      if (!doc) continue;
      if (startDate && doc.date < startDate) continue;
      if (endDate && doc.date > endDate) continue;
      const lines = Array.isArray(doc.lines) ? doc.lines : [];
      const currency = resolveDocCurrency(doc);
      const docRate = resolveRateForDate(doc.date, doc.exchangeRate);
      for (let j = 0; j < lines.length; j += 1) {
        const line = lines[j];
        const code = line[0];
        if (!codeSet.has(code)) continue;
        const qty = Number(line[1]) || 0;
        const rawBase = Number(line[2]) > 0 ? Number(line[2]) : 0;
        if (doc.channel === 'nota') {
          result[code].nota -= qty;
          const unitBaseUsd = currency === 'USD' ? rawBase : docRate > 0 ? rawBase / docRate : 0;
          notaUsdAcc[code] -= qty * unitBaseUsd;
        } else {
          result[code].caja -= qty;
        }
      }
    }

    for (const code of codeSet) {
      const entry = result[code];
      entry.caja = Math.max(0, Math.round(entry.caja * 1000) / 1000);
      entry.nota = Math.max(0, Math.round(entry.nota * 1000) / 1000);
      entry.total = Math.round((entry.caja + (includeNotas ? entry.nota : 0)) * 1000) / 1000;
      const cleanNotaUsd = Math.max(0, notaUsdAcc[code]);
      entry.notaUnitCost =
        entry.nota > 0 && cleanNotaUsd > 0
          ? round2(cleanNotaUsd / entry.nota)
          : entry.cost > 0
            ? round2(entry.cost)
            : 0;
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

  app.post('/api/backup/restore', (req, res) => {
    const {
      products,
      movements,
      costHistory,
      priceComparisons,
      meatReconciliations,
      meatCutsCatalog,
      cashMarkets,
      cashMovements,
      excludedSalesDocs,
      registerReconciliations,
      paymentMethodLabels,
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
    if (excludedSalesDocs && typeof excludedSalesDocs === 'object' && !Array.isArray(excludedSalesDocs)) {
      state.excludedSalesDocs = excludedSalesDocs;
    }
    if (registerReconciliations && typeof registerReconciliations === 'object' && !Array.isArray(registerReconciliations)) {
      state.registerReconciliations = registerReconciliations;
    }
    if (paymentMethodLabels && typeof paymentMethodLabels === 'object' && !Array.isArray(paymentMethodLabels)) {
      state.paymentMethodLabels = paymentMethodLabels;
    }

    let globalChanged = false;
    const g = getGlobalState();
    if (Array.isArray(cashMarkets)) {
      g.cashMarkets = cashMarkets;
      globalChanged = true;
    }
    if (Array.isArray(cashMovements)) {
      g.cashMovements = cashMovements;
      globalChanged = true;
    }
    if (globalChanged) {
      saveGlobalState();
    }

    saveState();
    if (globalChanged) {
      broadcastAllStores();
    } else {
      broadcastState();
    }
    return res.json(sanitizeStateForClient());
  });

  return {
    storeId,
    storeDir,
    router: app,
    importA2Catalog: applyA2CatalogData,
    getA2Meta: () => a2Meta,
    getSalesMeta: () => salesData.meta,
    getPurchasesMeta: () => purchasesData.meta,
    sanitizeStateForClient,
  };
}

function startLanServer({ port = 4789, dataDir, distDir, appVersion = '1.0.0' }) {
  fs.mkdirSync(dataDir, { recursive: true });
  const globalFile = path.join(dataDir, 'global-data.json');
  const globalTempFile = path.join(dataDir, 'global-data.tmp.json');
  const legacyDataFile = path.join(dataDir, 'mercado-data.json');
  const legacyCfgFile = path.join(dataDir, 'lan-config.json');

  let globalState = {
    stores: DEFAULT_STORES.map((s) => ({ ...s, createdAt: new Date().toISOString() })),
    cashMarkets: [],
    cashMovements: [],
    security: {
      enabled: true,
      masterMigratedV109: true,
      users: [createDefaultAdminUser()],
      updatedAt: new Date().toISOString(),
    },
    updatedAt: new Date().toISOString(),
  };

  function saveGlobalState() {
    globalState.updatedAt = new Date().toISOString();
    fs.writeFileSync(globalTempFile, JSON.stringify(globalState, null, 2), 'utf8');
    fs.renameSync(globalTempFile, globalFile);
  }

  let needSaveGlobal = false;
  if (fs.existsSync(globalFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(globalFile, 'utf8'));
      const rawSec = parsed.security;
      const hasUsers = rawSec && Array.isArray(rawSec.users) && rawSec.users.length > 0;
      const users = (hasUsers ? rawSec.users : [createDefaultAdminUser()]).map((u) => ({
        ...u,
        allowedStoreIds: Array.isArray(u.allowedStoreIds)
          ? u.allowedStoreIds.filter((x) => typeof x === 'string' && x.trim())
          : [],
        permissions: normalizePermissions(
          u.permissions,
          u.role === 'admin' ? DEFAULT_ADMIN_PERMISSIONS : DEFAULT_OPERATOR_PERMISSIONS
        ),
      }));
      const stores = Array.isArray(parsed.stores) && parsed.stores.length > 0
        ? parsed.stores
        : DEFAULT_STORES.map((s) => ({ ...s, createdAt: new Date().toISOString() }));
      globalState = {
        stores,
        cashMarkets: Array.isArray(parsed.cashMarkets) ? parsed.cashMarkets : [],
        cashMovements: Array.isArray(parsed.cashMovements) ? parsed.cashMovements : [],
        security: {
          enabled: rawSec && rawSec.enabled !== undefined ? Boolean(rawSec.enabled) : true,
          masterMigratedV109: Boolean(rawSec && rawSec.masterMigratedV109),
          users,
          updatedAt: rawSec?.updatedAt || new Date().toISOString(),
        },
        updatedAt: parsed.updatedAt || new Date().toISOString(),
      };
    } catch (err) {
      console.error('Error reading global-data.json, starting fresh:', err);
      needSaveGlobal = true;
    }
  } else {
    // Migracion automatica cero-perdida desde mercado-data.json (v1.3.0 -> v1.4.0)
    if (fs.existsSync(legacyDataFile)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(legacyDataFile, 'utf8'));
        if (Array.isArray(parsed.cashMarkets)) globalState.cashMarkets = parsed.cashMarkets;
        if (Array.isArray(parsed.cashMovements)) globalState.cashMovements = parsed.cashMovements;
        if (parsed.security && typeof parsed.security === 'object') {
          const rawSec = parsed.security;
          const hasUsers = Array.isArray(rawSec.users) && rawSec.users.length > 0;
          const users = (hasUsers ? rawSec.users : [createDefaultAdminUser()]).map((u) => ({
            ...u,
            allowedStoreIds: Array.isArray(u.allowedStoreIds)
              ? u.allowedStoreIds.filter((x) => typeof x === 'string' && x.trim())
              : [],
            permissions: normalizePermissions(
              u.permissions,
              u.role === 'admin' ? DEFAULT_ADMIN_PERMISSIONS : DEFAULT_OPERATOR_PERMISSIONS
            ),
          }));
          let migratedFlag = Boolean(rawSec.masterMigratedV109);
          let enabledFlag = rawSec.enabled !== undefined ? Boolean(rawSec.enabled) : true;
          if (!migratedFlag) {
            const adminIdx = users.findIndex((u) => String(u.username || '').toLowerCase() === 'admin');
            const { salt, hash } = hashPassword('27425168');
            if (adminIdx >= 0) {
              users[adminIdx] = {
                ...users[adminIdx],
                role: 'admin',
                active: true,
                permissions: { ...DEFAULT_ADMIN_PERMISSIONS },
                passwordSalt: salt,
                passwordHash: hash,
              };
            } else {
              users.unshift(createDefaultAdminUser());
            }
            enabledFlag = true;
            migratedFlag = true;
          }
          globalState.security = {
            enabled: enabledFlag,
            masterMigratedV109: migratedFlag,
            users,
            updatedAt: rawSec.updatedAt || new Date().toISOString(),
          };
        }
      } catch (err) {
        console.error('Error migrating legacy mercado-data.json to global-data.json:', err);
      }
    }
    if (fs.existsSync(legacyCfgFile)) {
      try {
        const cfg = JSON.parse(fs.readFileSync(legacyCfgFile, 'utf8'));
        if (cfg && typeof cfg.lastA2Folder === 'string' && cfg.lastA2Folder.trim()) {
          const eu = globalState.stores.find((s) => s.id === 'europa');
          if (eu) eu.lastA2Folder = cfg.lastA2Folder.trim();
        }
      } catch {
        // ignore
      }
    }
    needSaveGlobal = true;
  }

  // Asegurar que las tiendas por defecto existan si solo falta alguna al migrar
  if (globalState.stores.length === 0) {
    globalState.stores = DEFAULT_STORES.map((s) => ({ ...s, createdAt: new Date().toISOString() }));
    needSaveGlobal = true;
  }
  if (needSaveGlobal) saveGlobalState();

  function getStoreDir(storeId) {
    if (storeId === 'europa') return dataDir;
    return path.join(dataDir, 'stores', storeId);
  }

  function resolveStoreIdFromRaw(rawId) {
    const clean = String(rawId || '').trim();
    if (clean && globalState.stores.some((s) => s.id === clean)) {
      return clean;
    }
    const def = globalState.stores.find((s) => s.isDefault) || globalState.stores[0];
    return def ? def.id : 'europa';
  }

  function resolveStoreId(req) {
    return resolveStoreIdFromRaw(req?.headers?.['x-store-id'] || req?.query?.storeId || 'europa');
  }

  const storeRuntimes = new Map();

  function getEnrichedStores() {
    return globalState.stores.map((s) => {
      const rt = storeRuntimes.get(s.id);
      const dir = getStoreDir(s.id);
      let productsCount = 0;
      let salesDays = 0;
      let purchaseInvoices = 0;
      let importedAt = '';

      if (rt) {
        const a2 = rt.getA2Meta();
        const sm = rt.getSalesMeta();
        const pm = rt.getPurchasesMeta();
        productsCount = a2?.totalCount || 0;
        salesDays = sm?.totalDays || 0;
        purchaseInvoices = pm?.totalInvoices || 0;
        importedAt = a2?.importedAt || pm?.importedAt || sm?.importedAt || '';
      } else {
        const a2 = readJsonMetaSafe(path.join(dir, 'a2-catalog.json'), (p) => p?.meta || null);
        const sm = readJsonMetaSafe(path.join(dir, 'sales-history.json'), (p) => p?.meta || null);
        const pm = readJsonMetaSafe(path.join(dir, 'purchases-docs.json'), (p) => p?.meta || null);
        productsCount = a2?.totalCount || 0;
        salesDays = sm?.totalDays || 0;
        purchaseInvoices = pm?.totalInvoices || 0;
        importedAt = a2?.importedAt || pm?.importedAt || sm?.importedAt || '';
      }

      return {
        ...s,
        stats: {
          productsCount,
          salesDays,
          purchaseInvoices,
          importedAt,
        },
      };
    });
  }

  const mainApp = express();
  mainApp.use(cors());

  const server = http.createServer(mainApp);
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

  function broadcastGlobal(messageObj) {
    const raw = JSON.stringify(messageObj);
    for (const client of wss.clients) {
      if (client.readyState === 1) {
        client.send(raw);
      }
    }
  }

  function broadcastToStore(storeId, messageObj) {
    const raw = JSON.stringify({ ...messageObj, storeId });
    for (const [client, info] of connectedClients.entries()) {
      if (client.readyState === 1 && (info.storeId || 'europa') === storeId) {
        client.send(raw);
      }
    }
  }

  function broadcastAllStores() {
    for (const [client, info] of connectedClients.entries()) {
      if (client.readyState === 1) {
        const sid = resolveStoreIdFromRaw(info.storeId);
        const rt = getStoreRuntime(sid);
        client.send(
          JSON.stringify({ type: 'state', storeId: sid, payload: rt.sanitizeStateForClient() })
        );
      }
    }
  }

  function broadcastStoresUpdated() {
    broadcastGlobal({ type: 'stores-updated', stores: getEnrichedStores() });
  }

  function broadcastClientsInfo() {
    const users = getConnectedUsers();
    broadcastGlobal({ type: 'clients', count: users.length, users });
  }

  function getStoreRuntime(storeId) {
    const sid = resolveStoreIdFromRaw(storeId);
    let rt = storeRuntimes.get(sid);
    if (!rt) {
      rt = createStoreRuntime({
        storeId: sid,
        storeDir: getStoreDir(sid),
        getGlobalState: () => globalState,
        saveGlobalState,
        getEnrichedStores,
        broadcastToStore,
        broadcastAllStores,
        broadcastStoresUpdated,
      });
      storeRuntimes.set(sid, rt);
    }
    return rt;
  }

  // Pre-cargar tienda principal al iniciar
  getStoreRuntime(resolveStoreIdFromRaw('europa'));

  wss.on('connection', (ws, req) => {
    clientSeq += 1;
    const defaultSid = resolveStoreIdFromRaw('europa');
    const defaultStore = globalState.stores.find((s) => s.id === defaultSid);
    const clientInfo = {
      id: `lan-${Date.now()}-${clientSeq}`,
      name: 'Conectando...',
      role: 'client',
      storeId: defaultSid,
      storeName: defaultStore?.shortName || defaultStore?.name || defaultSid,
      ip: normalizeClientIp(req?.socket?.remoteAddress),
      connectedAt: new Date().toISOString(),
    };
    connectedClients.set(ws, clientInfo);

    ws.send(
      JSON.stringify({
        type: 'state',
        storeId: defaultSid,
        payload: getStoreRuntime(defaultSid).sanitizeStateForClient(),
      })
    );
    broadcastClientsInfo();

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(String(data));
        if (msg && msg.type === 'hello') {
          const current = connectedClients.get(ws);
          if (!current) return;
          const cleanName = typeof msg.name === 'string' ? msg.name.trim() : '';
          const validRole = ['host', 'client', 'web'].includes(msg.role) ? msg.role : current.role;
          const cleanHostName =
            typeof msg.hostName === 'string' && msg.hostName.trim()
              ? msg.hostName.trim()
              : current.hostName;
          const nextStoreId = resolveStoreIdFromRaw(msg.storeId || current.storeId);
          const nextStore = globalState.stores.find((s) => s.id === nextStoreId);
          const changedStore = nextStoreId !== current.storeId;
          connectedClients.set(ws, {
            ...current,
            name: cleanName || 'Sin nombre',
            role: validRole,
            hostName: cleanHostName,
            storeId: nextStoreId,
            storeName: nextStore?.shortName || nextStore?.name || nextStoreId,
          });
          broadcastClientsInfo();
          if (changedStore) {
            ws.send(
              JSON.stringify({
                type: 'state',
                storeId: nextStoreId,
                payload: getStoreRuntime(nextStoreId).sanitizeStateForClient(),
              })
            );
          }
        } else if (msg && msg.type === 'switch-store') {
          const current = connectedClients.get(ws);
          if (!current) return;
          const nextStoreId = resolveStoreIdFromRaw(msg.storeId);
          const nextStore = globalState.stores.find((s) => s.id === nextStoreId);
          connectedClients.set(ws, {
            ...current,
            storeId: nextStoreId,
            storeName: nextStore?.shortName || nextStore?.name || nextStoreId,
          });
          broadcastClientsInfo();
          ws.send(
            JSON.stringify({
              type: 'state',
              storeId: nextStoreId,
              payload: getStoreRuntime(nextStoreId).sanitizeStateForClient(),
            })
          );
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

  // Delegar importacion grande (25mb) al router de la tienda antes del json parser de 10mb
  mainApp.post('/api/a2-catalog/import', (req, res, next) => {
    const rt = getStoreRuntime(resolveStoreId(req));
    return rt.router(req, res, next);
  });

  mainApp.use(express.json({ limit: '10mb' }));

  // ---- Rutas GLOBALES ----
  mainApp.get('/api/ping', (_req, res) => {
    const connectedUsers = getConnectedUsers();
    res.json({
      ok: true,
      app: 'control-verduras',
      version: appVersion,
      hostName: os.hostname(),
      ips: getLocalIPv4Addresses(),
      clientsCount: connectedUsers.length,
      connectedUsers,
      multiStore: true,
      storesCount: globalState.stores.length,
    });
  });

  // Gestion de Tiendas
  mainApp.get('/api/stores', (_req, res) => {
    const def = globalState.stores.find((s) => s.isDefault) || globalState.stores[0];
    res.json({
      stores: getEnrichedStores(),
      defaultStoreId: def ? def.id : 'europa',
    });
  });

  mainApp.post('/api/stores', (req, res) => {
    if (!isLocalHostRequest(req)) {
      return res.status(403).json({
        error: 'Solo la PC Principal (Servidor) puede crear tiendas.',
      });
    }
    const cleanName = String(req.body?.name || '').trim();
    const cleanShort = String(req.body?.shortName || '').trim();
    const rawColor = String(req.body?.color || 'indigo').trim();
    const color = VALID_STORE_COLORS.includes(rawColor) ? rawColor : 'indigo';
    if (!cleanName || cleanName.length < 2) {
      return res.status(400).json({ error: 'El nombre de la tienda es obligatorio.' });
    }
    if (globalState.stores.some((s) => normalizeText(s.name) === normalizeText(cleanName))) {
      return res.status(409).json({ error: `Ya existe una tienda llamada "${cleanName}".` });
    }
    let id = slugifyStoreId(cleanShort || cleanName);
    let seq = 2;
    while (globalState.stores.some((s) => s.id === id)) {
      id = `${slugifyStoreId(cleanShort || cleanName)}-${seq}`;
      seq += 1;
    }
    const newStore = {
      id,
      name: cleanName,
      shortName: cleanShort || cleanName,
      color,
      isDefault: false,
      lastA2Folder: '',
      createdAt: new Date().toISOString(),
    };
    globalState.stores = [...globalState.stores, newStore];
    saveGlobalState();
    broadcastStoresUpdated();
    broadcastAllStores();
    return res.json({ store: newStore, stores: getEnrichedStores() });
  });

  mainApp.put('/api/stores/:id', (req, res) => {
    if (!isLocalHostRequest(req)) {
      return res.status(403).json({
        error: 'Solo la PC Principal (Servidor) puede editar tiendas.',
      });
    }
    const { id } = req.params;
    const idx = globalState.stores.findIndex((s) => s.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: 'Tienda no encontrada.' });
    }
    const current = globalState.stores[idx];
    const cleanName =
      typeof req.body?.name === 'string' && req.body.name.trim()
        ? req.body.name.trim()
        : current.name;
    const cleanShort =
      typeof req.body?.shortName === 'string' && req.body.shortName.trim()
        ? req.body.shortName.trim()
        : current.shortName || cleanName;
    const rawColor = typeof req.body?.color === 'string' ? req.body.color.trim() : current.color;
    const color = VALID_STORE_COLORS.includes(rawColor) ? rawColor : current.color;
    const lastA2Folder =
      typeof req.body?.lastA2Folder === 'string' ? req.body.lastA2Folder.trim() : current.lastA2Folder || '';

    const nextStores = [...globalState.stores];
    nextStores[idx] = { ...current, name: cleanName, shortName: cleanShort, color, lastA2Folder };
    globalState.stores = nextStores;
    saveGlobalState();
    broadcastStoresUpdated();
    broadcastAllStores();
    return res.json({ store: nextStores[idx], stores: getEnrichedStores() });
  });

  mainApp.delete('/api/stores/:id', (req, res) => {
    if (!isLocalHostRequest(req)) {
      return res.status(403).json({
        error: 'Solo la PC Principal (Servidor) puede eliminar tiendas.',
      });
    }
    const { id } = req.params;
    const target = globalState.stores.find((s) => s.id === id);
    if (!target) {
      return res.status(404).json({ error: 'Tienda no encontrada.' });
    }
    if (target.isDefault || target.id === 'europa' || globalState.stores.length <= 1) {
      return res.status(400).json({ error: 'No se puede eliminar la tienda principal.' });
    }
    globalState.stores = globalState.stores.filter((s) => s.id !== id);
    storeRuntimes.delete(id);
    saveGlobalState();
    broadcastStoresUpdated();
    broadcastAllStores();
    return res.json({ stores: getEnrichedStores() });
  });

  // Control de Efectivo GLOBAL (compartido entre todas las tiendas)
  mainApp.post('/api/cash/markets', (req, res) => {
    const { id, name, createdAt } = req.body || {};
    const cleanName = String(name || '').trim();
    if (!id || !cleanName) {
      return res.status(400).json({ error: 'Nombre de mercado inválido.' });
    }
    if (globalState.cashMarkets.some((m) => normalizeText(m.name) === normalizeText(cleanName))) {
      return res.status(409).json({ error: `El mercado "${cleanName}" ya existe.` });
    }
    globalState.cashMarkets = [
      ...globalState.cashMarkets,
      { id, name: cleanName, createdAt: createdAt || new Date().toISOString() },
    ];
    saveGlobalState();
    broadcastAllStores();
    return res.json(getStoreRuntime(resolveStoreId(req)).sanitizeStateForClient());
  });

  mainApp.delete('/api/cash/markets/:id', (req, res) => {
    const { id } = req.params;
    globalState.cashMarkets = globalState.cashMarkets.filter((m) => m.id !== id);
    globalState.cashMovements = globalState.cashMovements.filter((mv) => mv.marketId !== id);
    saveGlobalState();
    broadcastAllStores();
    return res.json(getStoreRuntime(resolveStoreId(req)).sanitizeStateForClient());
  });

  mainApp.post('/api/cash/movements', (req, res) => {
    const {
      id,
      marketId,
      type,
      amount,
      juridicoAmount,
      personalAmount,
      reason,
      createdBy,
      createdAt,
    } = req.body || {};

    const hasSplit = juridicoAmount !== undefined || personalAmount !== undefined;
    const jur = hasSplit ? Math.max(0, Number(juridicoAmount) || 0) : 0;
    const per = hasSplit
      ? Math.max(0, Number(personalAmount) || 0)
      : Math.max(0, Number(amount) || 0);
    const totalAmt = round2(hasSplit ? jur + per : Number(amount) || 0);

    if (
      !id ||
      !marketId ||
      !['add', 'sub'].includes(type) ||
      !Number.isFinite(jur) ||
      !Number.isFinite(per) ||
      !Number.isFinite(totalAmt) ||
      totalAmt <= 0
    ) {
      return res.status(400).json({ error: 'Movimiento de efectivo inválido.' });
    }
    if (!globalState.cashMarkets.some((m) => m.id === marketId)) {
      return res.status(404).json({ error: 'Mercado no encontrado.' });
    }
    if (!globalState.cashMovements.some((mv) => mv.id === id)) {
      globalState.cashMovements = [
        {
          id,
          marketId,
          type,
          amount: totalAmt,
          juridicoAmount: round2(jur),
          personalAmount: round2(per),
          reason: String(reason || '').trim(),
          createdBy: typeof createdBy === 'string' && createdBy.trim() ? createdBy.trim() : undefined,
          createdAt: createdAt || new Date().toISOString(),
        },
        ...globalState.cashMovements,
      ];
      saveGlobalState();
      broadcastAllStores();
    }
    return res.json(getStoreRuntime(resolveStoreId(req)).sanitizeStateForClient());
  });

  mainApp.delete('/api/cash/movements/:id', (req, res) => {
    const { id } = req.params;
    globalState.cashMovements = globalState.cashMovements.filter((mv) => mv.id !== id);
    saveGlobalState();
    broadcastAllStores();
    return res.json(getStoreRuntime(resolveStoreId(req)).sanitizeStateForClient());
  });

  // Usuarios, Contraseñas y Permisos GLOBALES (con acceso por tienda)
  mainApp.get('/api/security', (_req, res) => {
    res.json(sanitizeSecurity(globalState.security));
  });

  mainApp.put('/api/security/toggle', (req, res) => {
    if (!isLocalHostRequest(req)) {
      return res.status(403).json({
        error: 'Solo la PC Principal (Servidor) puede cambiar el control de acceso.',
      });
    }
    globalState.security = {
      ...globalState.security,
      enabled: Boolean(req.body?.enabled),
      updatedAt: new Date().toISOString(),
    };
    saveGlobalState();
    broadcastAllStores();
    return res.json(getStoreRuntime(resolveStoreId(req)).sanitizeStateForClient());
  });

  mainApp.post('/api/security/users', (req, res) => {
    if (!isLocalHostRequest(req)) {
      return res.status(403).json({
        error: 'Solo la PC Principal (Servidor) puede crear usuarios.',
      });
    }
    const { username, displayName, password, role, permissions, active, allowedStoreIds } = req.body || {};
    const cleanUser = String(username || '').trim().toLowerCase();
    const cleanName = String(displayName || '').trim();
    const cleanPass = String(password || '');

    if (!cleanUser || cleanUser.length < 2) {
      return res.status(400).json({ error: 'El usuario debe tener al menos 2 caracteres.' });
    }
    if (!cleanPass || cleanPass.length < 4) {
      return res.status(400).json({ error: 'La contraseña debe tener al menos 4 caracteres.' });
    }
    if (globalState.security.users.some((u) => String(u.username).toLowerCase() === cleanUser)) {
      return res.status(409).json({ error: `El usuario "${cleanUser}" ya existe.` });
    }

    const userRole = role === 'admin' ? 'admin' : 'operator';
    const { salt, hash } = hashPassword(cleanPass);
    const cleanStores = Array.isArray(allowedStoreIds)
      ? allowedStoreIds.filter((x) => typeof x === 'string' && x.trim())
      : [];
    const newUser = {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      username: cleanUser,
      displayName: cleanName || cleanUser,
      role: userRole,
      active: active !== undefined ? Boolean(active) : true,
      allowedStoreIds: userRole === 'admin' ? [] : cleanStores,
      permissions: normalizePermissions(
        permissions,
        userRole === 'admin' ? DEFAULT_ADMIN_PERMISSIONS : DEFAULT_OPERATOR_PERMISSIONS
      ),
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: new Date().toISOString(),
    };

    globalState.security = {
      ...globalState.security,
      users: [...globalState.security.users, newUser],
      updatedAt: new Date().toISOString(),
    };
    saveGlobalState();
    broadcastAllStores();
    return res.json(getStoreRuntime(resolveStoreId(req)).sanitizeStateForClient());
  });

  mainApp.put('/api/security/users/:id', (req, res) => {
    if (!isLocalHostRequest(req)) {
      return res.status(403).json({
        error: 'Solo la PC Principal (Servidor) puede editar usuarios.',
      });
    }
    const { id } = req.params;
    const idx = globalState.security.users.findIndex((u) => u.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }

    const current = globalState.security.users[idx];
    const { displayName, role, active, permissions, password, allowedStoreIds } = req.body || {};
    const nextRole = role === 'admin' ? 'admin' : role === 'operator' ? 'operator' : current.role;
    const nextActive = active !== undefined ? Boolean(active) : current.active;

    const activeAdminsAfter = globalState.security.users.filter((u, i) => {
      const r = i === idx ? nextRole : u.role;
      const a = i === idx ? nextActive : u.active;
      return r === 'admin' && a;
    }).length;
    if (activeAdminsAfter === 0) {
      return res.status(400).json({ error: 'Debe quedar al menos un administrador activo.' });
    }

    const nextAllowedStores =
      nextRole === 'admin'
        ? []
        : Array.isArray(allowedStoreIds)
          ? allowedStoreIds.filter((x) => typeof x === 'string' && x.trim())
          : current.allowedStoreIds || [];

    const updated = {
      ...current,
      displayName:
        typeof displayName === 'string' && displayName.trim() ? displayName.trim() : current.displayName,
      role: nextRole,
      active: nextActive,
      allowedStoreIds: nextAllowedStores,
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

    const nextUsers = [...globalState.security.users];
    nextUsers[idx] = updated;
    globalState.security = {
      ...globalState.security,
      users: nextUsers,
      updatedAt: new Date().toISOString(),
    };
    saveGlobalState();
    broadcastAllStores();
    return res.json(getStoreRuntime(resolveStoreId(req)).sanitizeStateForClient());
  });

  mainApp.delete('/api/security/users/:id', (req, res) => {
    if (!isLocalHostRequest(req)) {
      return res.status(403).json({
        error: 'Solo la PC Principal (Servidor) puede eliminar usuarios.',
      });
    }
    const { id } = req.params;
    const target = globalState.security.users.find((u) => u.id === id);
    if (!target) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }
    const remaining = globalState.security.users.filter((u) => u.id !== id);
    if (remaining.filter((u) => u.role === 'admin' && u.active).length === 0) {
      return res.status(400).json({ error: 'No puedes eliminar al último administrador activo.' });
    }
    globalState.security = {
      ...globalState.security,
      users: remaining,
      updatedAt: new Date().toISOString(),
    };
    saveGlobalState();
    broadcastAllStores();
    return res.json(getStoreRuntime(resolveStoreId(req)).sanitizeStateForClient());
  });

  mainApp.post('/api/security/verify', (req, res) => {
    const cleanUser = String(req.body?.username || '').trim().toLowerCase();
    const cleanPass = String(req.body?.password || '');
    const found = globalState.security.users.find(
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

  // Delegar cualquier otra ruta /api/* a la tienda solicitada
  mainApp.use((req, res, next) => {
    if (!req.path.startsWith('/api/')) return next();
    const rt = getStoreRuntime(resolveStoreId(req));
    return rt.router(req, res, next);
  });

  if (distDir && fs.existsSync(distDir)) {
    mainApp.use(express.static(distDir));
  }

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '0.0.0.0', () => {
      resolve({
        port,
        getClientsCount,
        getStores: () => getEnrichedStores(),
        importA2Catalog: (payload = {}) => {
          const sid = resolveStoreIdFromRaw(payload.storeId);
          return getStoreRuntime(sid).importA2Catalog(payload);
        },
        getA2Meta: (storeId) => getStoreRuntime(storeId).getA2Meta(),
        getSalesMeta: (storeId) => getStoreRuntime(storeId).getSalesMeta(),
        getPurchasesMeta: (storeId) => getStoreRuntime(storeId).getPurchasesMeta(),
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
