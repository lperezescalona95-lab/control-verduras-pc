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

function startLanServer({ port = 4789, dataDir, distDir, appVersion = '1.0.0' }) {
  fs.mkdirSync(dataDir, { recursive: true });
  const dataFile = path.join(dataDir, 'mercado-data.json');
  const tempFile = path.join(dataDir, 'mercado-data.tmp.json');
  const a2File = path.join(dataDir, 'a2-catalog.json');
  const a2TempFile = path.join(dataDir, 'a2-catalog.tmp.json');
  const salesFile = path.join(dataDir, 'sales-history.json');
  const salesTempFile = path.join(dataDir, 'sales-history.tmp.json');
  const salesDocsFile = path.join(dataDir, 'sales-docs.json');
  const salesDocsTempFile = path.join(dataDir, 'sales-docs.tmp.json');
  const productHistFile = path.join(dataDir, 'product-history.json');
  const productHistTempFile = path.join(dataDir, 'product-history.tmp.json');

  let state = {
    products: [],
    movements: [],
    costHistory: [],
    priceComparisons: [],
    meatReconciliations: [],
    meatCutsCatalog: [],
    cashMarkets: [],
    cashMovements: [],
    exchangeRates: {},
    security: {
      enabled: true,
      masterMigratedV109: true,
      users: [createDefaultAdminUser()],
      updatedAt: new Date().toISOString(),
    },
    updatedAt: new Date().toISOString(),
  };

  let shouldSaveAfterBoot = false;
  if (fs.existsSync(dataFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
      const rawSec = parsed.security;
      const hasUsers = rawSec && Array.isArray(rawSec.users) && rawSec.users.length > 0;
      const users = (hasUsers ? rawSec.users : [createDefaultAdminUser()]).map((u) => ({
        ...u,
        permissions: normalizePermissions(
          u.permissions,
          u.role === 'admin' ? DEFAULT_ADMIN_PERMISSIONS : DEFAULT_OPERATOR_PERMISSIONS
        ),
      }));

      let migratedFlag = Boolean(rawSec && rawSec.masterMigratedV109);
      let enabledFlag = rawSec && rawSec.enabled !== undefined ? Boolean(rawSec.enabled) : true;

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
        shouldSaveAfterBoot = true;
      }

      state = {
        products: Array.isArray(parsed.products) ? parsed.products : [],
        movements: Array.isArray(parsed.movements) ? parsed.movements : [],
        costHistory: Array.isArray(parsed.costHistory) ? parsed.costHistory : [],
        priceComparisons: Array.isArray(parsed.priceComparisons) ? parsed.priceComparisons : [],
        meatReconciliations: Array.isArray(parsed.meatReconciliations) ? parsed.meatReconciliations : [],
        meatCutsCatalog: Array.isArray(parsed.meatCutsCatalog) ? parsed.meatCutsCatalog : [],
        cashMarkets: Array.isArray(parsed.cashMarkets) ? parsed.cashMarkets : [],
        cashMovements: Array.isArray(parsed.cashMovements) ? parsed.cashMovements : [],
        exchangeRates:
          parsed.exchangeRates && typeof parsed.exchangeRates === 'object' && !Array.isArray(parsed.exchangeRates)
            ? parsed.exchangeRates
            : {},
        security: {
          enabled: enabledFlag,
          masterMigratedV109: migratedFlag,
          users,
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

  function mergeSalesDocs(incomingDocs, coveredDates) {
    if (!Array.isArray(incomingDocs)) return;
    const datesToReplace = new Set();
    if (coveredDates && typeof coveredDates[Symbol.iterator] === 'function') {
      for (const dt of coveredDates) {
        if (typeof dt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dt)) {
          datesToReplace.add(dt);
        }
      }
    }
    for (let i = 0; i < incomingDocs.length; i += 1) {
      const d = incomingDocs[i];
      if (d && typeof d.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.date)) {
        datesToReplace.add(d.date);
      }
    }
    if (datesToReplace.size > 0) {
      for (const [key, existing] of salesDocsMap.entries()) {
        if (existing && datesToReplace.has(existing.date)) {
          salesDocsMap.delete(key);
        }
      }
    }
    for (let i = 0; i < incomingDocs.length; i += 1) {
      const d = incomingDocs[i];
      if (d && d.key && Array.isArray(d.lines) && d.lines.length > 0) {
        salesDocsMap.set(d.key, d);
      }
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

    // Regla anti-duplicados: cada fecha presente en el archivo nuevo REEMPLAZA ese dia completo
    const incomingDates = Object.keys(incomingSales.byDay);
    const coveredDates = new Set();
    for (let i = 0; i < incomingDates.length; i += 1) {
      const dateKey = incomingDates[i];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
      salesData.byDay[dateKey] = incomingSales.byDay[dateKey];
      coveredDates.add(dateKey);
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
      mergeSalesDocs(incomingSales.docs, coveredDates);
    }

    const allDates = Object.keys(salesData.byDay).sort();
    const nowIso = new Date().toISOString();
    salesData.meta = {
      totalDays: allDates.length,
      totalDocs: salesDocsMap.size,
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

  function computeDocDetailData(doc) {
    const isNota = doc.channel === 'nota';
    const currency = resolveDocCurrency(doc);
    const rate = resolveRateForDate(doc.date, doc.exchangeRate);
    let totalQty = 0;
    let totalBsCalc = 0;
    let totalUsdCalc = 0;
    const lines = doc.lines.map(([code, qty, unitPriceRaw]) => {
      const prod = resolveProductInfo(code);
      const qNum = Number(qty) || 0;
      const rawPrice = Number(unitPriceRaw) > 0 ? Number(unitPriceRaw) : 0;
      const fallbackUsd = isNota ? Number(prod?.cost) || 0 : Number(prod?.salePrice) || 0;

      let unitPriceUsd = 0;
      let subtotalUsd = 0;
      let unitPriceBs = 0;
      let subtotalBs = 0;

      if (currency === 'USD') {
        unitPriceUsd = rawPrice > 0 ? round2(rawPrice) : round2(fallbackUsd);
        subtotalUsd = round2(qNum * unitPriceUsd);
        unitPriceBs = rate > 0 ? round2(unitPriceUsd * rate) : 0;
        subtotalBs = rate > 0 ? round2(subtotalUsd * rate) : 0;
      } else {
        unitPriceBs =
          rawPrice > 0
            ? round2(rawPrice)
            : rate > 0 && fallbackUsd > 0
              ? round2(fallbackUsd * rate)
              : 0;
        subtotalBs = round2(qNum * unitPriceBs);
        unitPriceUsd =
          rate > 0 && unitPriceBs > 0 ? round2(unitPriceBs / rate) : round2(fallbackUsd);
        subtotalUsd =
          rate > 0 && subtotalBs > 0 ? round2(subtotalBs / rate) : round2(qNum * unitPriceUsd);
      }

      totalQty += qNum;
      totalBsCalc += subtotalBs;
      totalUsdCalc += subtotalUsd;

      return {
        code,
        name: prod?.name || `Producto ${code}`,
        categoryName: prod?.categoryName || 'SIN CATEGORIA',
        qty: qNum,
        unitPrice: unitPriceUsd,
        subtotal: subtotalUsd,
        unitPriceBs,
        subtotalBs,
        unitPriceUsd,
        subtotalUsd,
      };
    });

    const docTotalNeto = Number(doc.totalNeto) || 0;
    let totalBs = 0;
    let totalUsd = 0;
    if (currency === 'USD') {
      totalUsd = round2(docTotalNeto > 0 ? docTotalNeto : totalUsdCalc);
      totalBs = rate > 0 ? round2(totalUsd * rate) : 0;
    } else {
      totalBs = round2(docTotalNeto > 0 ? docTotalNeto : totalBsCalc);
      totalUsd = rate > 0 && totalBs > 0 ? round2(totalBs / rate) : round2(totalUsdCalc);
    }

    return {
      currency,
      pricingBasis: isNota ? 'cost' : 'sale',
      rate,
      totalQty: Math.round(totalQty * 1000) / 1000,
      totalUsd,
      totalBs,
      lines,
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

    if (useDocsSource) {
      const entityMap = filterEntity ? getEntityTypesMap() : null;
      for (const doc of salesDocsMap.values()) {
        if (minD && doc.date < minD) continue;
        if (maxD && doc.date > maxD) continue;
        if (channel === 'caja' && doc.channel !== 'caja') continue;
        if (channel === 'nota' && doc.channel !== 'nota') continue;
        const normClient = normalizeText(doc.clientName);
        if (filterClient && normClient !== filterClient) continue;
        if (entityMap && entityMap.get(normClient) !== filterEntity) continue;

        const isNota = doc.channel === 'nota';
        const currency = resolveDocCurrency(doc);
        const docRate = resolveRateForDate(doc.date, doc.exchangeRate);
        for (let i = 0; i < doc.lines.length; i += 1) {
          const line = doc.lines[i];
          const code = line[0];
          const qty = Number(line[1]) || 0;
          const rawPrice = Number(line[2]) > 0 ? Number(line[2]) : 0;
          if (!code || qty <= 0) continue;
          let acc = byCode.get(code);
          if (!acc) {
            acc = { caja: 0, nota: 0, cajaUsd: 0, notaUsd: 0, estBs: 0, hasDayRate: false };
            byCode.set(code, acc);
          }

          const prod = resolveProductInfo(code);
          const fallbackUsd = isNota ? Number(prod?.cost) || 0 : Number(prod?.salePrice) || 0;
          let lineUsd = 0;
          let lineBs = 0;
          if (currency === 'USD') {
            const uUsd = rawPrice > 0 ? rawPrice : fallbackUsd;
            lineUsd = qty * uUsd;
            lineBs = docRate > 0 ? lineUsd * docRate : 0;
          } else {
            const uBs = rawPrice > 0 ? rawPrice : docRate > 0 ? fallbackUsd * docRate : 0;
            lineBs = qty * uBs;
            lineUsd = docRate > 0 ? lineBs / docRate : qty * fallbackUsd;
          }

          if (isNota) {
            acc.nota += qty;
            acc.notaUsd += lineUsd;
          } else {
            acc.caja += qty;
            acc.cajaUsd += lineUsd;
          }
          if (lineBs > 0) {
            acc.estBs += lineBs;
            acc.hasDayRate = true;
          } else if (docRate > 0) {
            acc.hasDayRate = true;
          }
        }
      }
    } else {
      const dayKeys = Object.keys(salesData.byDay);
      for (let i = 0; i < dayKeys.length; i += 1) {
        const day = dayKeys[i];
        if (minD && day < minD) continue;
        if (maxD && day > maxD) continue;

        const dayRate = resolveRateForDate(day, 0);
        const dayMap = salesData.byDay[day];
        if (!dayMap) continue;
        const codes = Object.keys(dayMap);
        for (let j = 0; j < codes.length; j += 1) {
          const code = codes[j];
          const pair = dayMap[code];
          if (!Array.isArray(pair)) continue;
          const caja = channel === 'nota' ? 0 : Number(pair[0]) || 0;
          const nota = channel === 'caja' ? 0 : Number(pair[1]) || 0;
          const effQtyDay = caja + nota;
          if (effQtyDay <= 0) continue;
          let acc = byCode.get(code);
          if (!acc) {
            acc = { caja: 0, nota: 0, cajaUsd: 0, notaUsd: 0, estBs: 0, hasDayRate: false };
            byCode.set(code, acc);
          }

          const prod = resolveProductInfo(code);
          const rawCajaUsd = pair.length >= 4 && Number(pair[2]) > 0 ? Number(pair[2]) : 0;
          const rawNotaUsd = pair.length >= 4 && Number(pair[3]) > 0 ? Number(pair[3]) : 0;
          const dayCajaUsd =
            caja > 0 ? (rawCajaUsd > 0 ? rawCajaUsd : caja * (Number(prod?.salePrice) || 0)) : 0;
          const dayNotaUsd =
            nota > 0 ? (rawNotaUsd > 0 ? rawNotaUsd : nota * (Number(prod?.cost) || 0)) : 0;

          acc.caja += caja;
          acc.nota += nota;
          acc.cajaUsd += dayCajaUsd;
          acc.notaUsd += dayNotaUsd;
          if (dayRate > 0) {
            acc.estBs += (dayCajaUsd + dayNotaUsd) * dayRate;
            acc.hasDayRate = true;
          }
        }
      }
    }

    const rows = [];
    let totalCaja = 0;
    let totalNota = 0;
    let totalQtySum = 0;
    let totalCajaUsd = 0;
    let totalNotaUsd = 0;
    let totalEstUsd = 0;
    let totalEstBs = 0;

    for (const [code, acc] of byCode.entries()) {
      const effCaja = channel === 'nota' ? 0 : Math.round(acc.caja * 1000) / 1000;
      const effNota = channel === 'caja' ? 0 : Math.round(acc.nota * 1000) / 1000;
      const effTotal = Math.round((effCaja + effNota) * 1000) / 1000;
      if (effTotal <= 0) continue;

      const prod = resolveProductInfo(code);
      const name = prod?.name || `Producto ${code}`;
      const catCode = prod?.categoryCode || 'SIN_CAT';
      const catName = prod?.categoryName || 'SIN CATEGORIA';
      const salePrice = Number.isFinite(prod?.salePrice) ? round2(prod.salePrice) : 0;
      let cost = Number.isFinite(prod?.cost) ? round2(prod.cost) : 0;
      if (cost <= 0 && effNota > 0 && acc.notaUsd > 0) {
        cost = round2(acc.notaUsd / effNota);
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

      const cajaUsd = round2(acc.cajaUsd);
      const notaUsd = round2(acc.notaUsd);
      const estimatedUsd = round2(cajaUsd + notaUsd);
      const estimatedBs = acc.hasDayRate ? round2(acc.estBs) : 0;
      totalCaja += effCaja;
      totalNota += effNota;
      totalQtySum += effTotal;
      totalCajaUsd += cajaUsd;
      totalNotaUsd += notaUsd;
      totalEstUsd += estimatedUsd;
      totalEstBs += estimatedBs;

      rows.push({
        code,
        name,
        categoryCode: catCode,
        categoryName: catName,
        isVerdura: Boolean(prod?.isVerdura),
        salePrice,
        cost,
        cajaQty: effCaja,
        notaQty: effNota,
        totalQty: effTotal,
        cajaUsd,
        notaUsd,
        estimatedUsd,
        estimatedBs,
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
        cajaUsd: round2(totalCajaUsd),
        notaUsd: round2(totalNotaUsd),
        estimatedUsd: round2(totalEstUsd),
        estimatedBs: round2(totalEstBs),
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
    mergeHistoricalProducts(safeItems);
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

  app.get('/api/sales/docs', (req, res) => {
    const startDate = String(req.query.startDate || '').trim();
    const endDate = String(req.query.endDate || '').trim();
    const channel = ['caja', 'nota', 'all'].includes(String(req.query.channel || 'all'))
      ? String(req.query.channel || 'all')
      : 'all';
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

    const matched = [];
    let facturasCount = 0;
    let notasCount = 0;
    let totalQtyAll = 0;
    let totalUsdAll = 0;
    let totalBsAll = 0;

    for (const doc of salesDocsMap.values()) {
      if (startDate && doc.date < startDate) continue;
      if (endDate && doc.date > endDate) continue;
      if (channel !== 'all' && doc.channel !== channel) continue;
      const normClient = normalizeText(doc.clientName);
      if (filterClient && normClient !== filterClient) continue;
      if (entityMap && entityMap.get(normClient) !== filterEntity) continue;

      if (tokens.length > 0) {
        let hay = `${doc.docNumber || ''} ${doc.clientName || ''} ${doc.clientRif || ''}`;
        for (let i = 0; i < doc.lines.length; i += 1) {
          const code = doc.lines[i][0];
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

      if (doc.channel === 'caja') facturasCount += 1;
      else notasCount += 1;
      totalQtyAll += computed.totalQty;
      totalUsdAll += computed.totalUsd;
      totalBsAll += computed.totalBs;

      matched.push({
        key: doc.key,
        auto: doc.auto || 0,
        channel: doc.channel,
        currency: computed.currency,
        pricingBasis: computed.pricingBasis,
        docNumber: doc.docNumber,
        date: doc.date,
        clientName: doc.clientName,
        clientRif: doc.clientRif || '',
        itemsCount: doc.lines.length,
        totalQty: computed.totalQty,
        totalUsd: computed.totalUsd,
        totalBs: computed.totalBs,
        exchangeRate: computed.rate,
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
        docsCount: total,
        facturasCount,
        notasCount,
        totalQty: Math.round(totalQtyAll * 1000) / 1000,
        totalUsd: round2(totalUsdAll),
        totalBs: round2(totalBsAll),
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
      date: doc.date,
      clientName: doc.clientName,
      clientRif: doc.clientRif || '',
      itemsCount: computed.lines.length,
      totalQty: computed.totalQty,
      totalUsd: computed.totalUsd,
      totalBs: computed.totalBs,
      exchangeRate: computed.rate,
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

    for (const code of codeSet) {
      const entry = result[code];
      entry.caja = Math.round(entry.caja * 1000) / 1000;
      entry.nota = Math.round(entry.nota * 1000) / 1000;
      entry.total = Math.round((entry.caja + (includeNotas ? entry.nota : 0)) * 1000) / 1000;
      entry.notaUnitCost =
        entry.nota > 0 && notaUsdAcc[code] > 0
          ? round2(notaUsdAcc[code] / entry.nota)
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

  // Endpoints de Control de Efectivo por Mercado
  app.post('/api/cash/markets', (req, res) => {
    const { id, name, createdAt } = req.body || {};
    const cleanName = String(name || '').trim();
    if (!id || !cleanName) {
      return res.status(400).json({ error: 'Nombre de mercado inválido.' });
    }
    if (state.cashMarkets.some((m) => normalizeText(m.name) === normalizeText(cleanName))) {
      return res.status(409).json({ error: `El mercado "${cleanName}" ya existe.` });
    }
    state.cashMarkets = [
      ...state.cashMarkets,
      { id, name: cleanName, createdAt: createdAt || new Date().toISOString() },
    ];
    saveState();
    broadcastState();
    return res.json(sanitizeStateForClient());
  });

  app.delete('/api/cash/markets/:id', (req, res) => {
    const { id } = req.params;
    state.cashMarkets = state.cashMarkets.filter((m) => m.id !== id);
    state.cashMovements = state.cashMovements.filter((mv) => mv.marketId !== id);
    saveState();
    broadcastState();
    return res.json(sanitizeStateForClient());
  });

  app.post('/api/cash/movements', (req, res) => {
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
    if (!state.cashMarkets.some((m) => m.id === marketId)) {
      return res.status(404).json({ error: 'Mercado no encontrado.' });
    }
    if (!state.cashMovements.some((mv) => mv.id === id)) {
      state.cashMovements = [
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
        ...state.cashMovements,
      ];
      saveState();
      broadcastState();
    }
    return res.json(sanitizeStateForClient());
  });

  app.delete('/api/cash/movements/:id', (req, res) => {
    const { id } = req.params;
    state.cashMovements = state.cashMovements.filter((mv) => mv.id !== id);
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
      cashMarkets,
      cashMovements,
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
    if (Array.isArray(cashMarkets)) {
      state.cashMarkets = cashMarkets;
    }
    if (Array.isArray(cashMovements)) {
      state.cashMovements = cashMovements;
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
