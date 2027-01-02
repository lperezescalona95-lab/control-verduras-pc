const fs = require('fs');
const path = require('path');

const CP1252_HIGH = {
  0x80: 0x20ac,
  0x82: 0x201a,
  0x83: 0x0192,
  0x84: 0x201e,
  0x85: 0x2026,
  0x86: 0x2020,
  0x87: 0x2021,
  0x88: 0x02c6,
  0x89: 0x2030,
  0x8a: 0x0160,
  0x8b: 0x2039,
  0x8c: 0x0152,
  0x8e: 0x017d,
  0x91: 0x2018,
  0x92: 0x2019,
  0x93: 0x201c,
  0x94: 0x201d,
  0x95: 0x2022,
  0x96: 0x2013,
  0x97: 0x2014,
  0x98: 0x02dc,
  0x99: 0x2122,
  0x9a: 0x0161,
  0x9b: 0x203a,
  0x9c: 0x0153,
  0x9e: 0x017e,
  0x9f: 0x0178,
};

function decodeCp1252(buf, start, end) {
  let out = '';
  for (let i = start; i < end; i += 1) {
    const b = buf[i];
    if (b < 0x20) {
      out += ' ';
    } else if (b >= 0x80 && b <= 0x9f) {
      out += String.fromCharCode(CP1252_HIGH[b] || 0x20);
    } else {
      out += String.fromCharCode(b);
    }
  }
  return out;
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

function formatHoraMs(ms) {
  if (!Number.isFinite(ms) || ms < 0 || ms >= 86_400_000) return '';
  const hh = String(Math.floor(ms / 3_600_000)).padStart(2, '0');
  const mm = String(Math.floor((ms % 3_600_000) / 60_000)).padStart(2, '0');
  const ss = String(Math.floor((ms % 60_000) / 1000)).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

// DBISAM / Delphi TTimeStamp epoch: 1970-01-01 = day 719163 (DateDelta 693594 + 25569)
const DELPHI_UNIX_EPOCH_DAYS = 719163;
const MS_PER_DAY = 86_400_000;
const DELPHI_UNIX_EPOCH_MS = DELPHI_UNIX_EPOCH_DAYS * MS_PER_DAY; // 62135683200000

function normalizeSearchText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function findTableFile(dir, baseName) {
  if (!fs.existsSync(dir)) return null;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  const targetDat = `${baseName}.dat`.toLowerCase();
  const targetDbk = `${baseName}.dbk`.toLowerCase();
  const candidates = [];

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const lower = entry.name.toLowerCase();
    if (lower === targetDat || lower === targetDbk) {
      const fullPath = path.join(dir, entry.name);
      try {
        const stat = fs.statSync(fullPath);
        candidates.push({
          fullPath,
          isDat: lower === targetDat,
          mtimeMs: stat.mtimeMs,
        });
      } catch {
        // ignore unreadable entry
      }
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => {
    if (b.mtimeMs !== a.mtimeMs) return b.mtimeMs - a.mtimeMs;
    if (a.isDat !== b.isDat) return a.isDat ? -1 : 1;
    return 0;
  });
  return candidates[0].fullPath;
}

function resolveA2DataDir(selectedFolder) {
  if (!selectedFolder || typeof selectedFolder !== 'string') {
    throw new Error('No se seleccionó ninguna carpeta.');
  }
  const clean = selectedFolder.trim();
  const candidates = [
    clean,
    path.join(clean, 'Data'),
    path.join(clean, 'Empre001', 'Data'),
    path.join(clean, 'EMPRE001', 'Data'),
  ];

  for (const dir of candidates) {
    if (!fs.existsSync(dir)) continue;
    try {
      if (!fs.statSync(dir).isDirectory()) continue;
    } catch {
      continue;
    }
    const sinv = findTableFile(dir, 'Sinventario');
    if (sinv) {
      return dir;
    }
  }

  throw new Error(
    'No se encontró el archivo de inventario (Sinventario .dat o .dbk) en la carpeta seleccionada ni en sus subcarpetas Data / Empre001\\Data.'
  );
}

function parseDbisamTable(filePath) {
  // Lectura 100% en modo solo lectura (sin bloquear ni modificar el archivo original)
  const buf = fs.readFileSync(filePath);
  const fields = Object.create(null);
  let fieldCount = 0;
  let lastEnd = 0;

  for (let i = 0; i < 200; i += 1) {
    const off = 512 + i * 768;
    if (off + 180 >= buf.length) break;
    const nmLen = buf[off + 2];
    if (nmLen === 0 || nmLen > 64) break;
    const nm = buf.subarray(off + 3, off + 3 + nmLen).toString('ascii');
    const fsize = buf.readUInt16LE(off + 166);
    const fbuf = buf.readUInt16LE(off + 169);
    const foff = buf.readUInt16LE(off + 172);
    fields[nm] = { name: nm, size: fsize, bufSize: fbuf, offset: foff };
    fieldCount += 1;
    if (foff + fbuf > lastEnd) lastEnd = foff + fbuf;
  }

  if (fieldCount === 0 || lastEnd === 0) {
    throw new Error(`No se pudo leer la estructura de la tabla: ${path.basename(filePath)}`);
  }

  const dataStart = 512 + fieldCount * 768;
  const stride = Math.ceil(lastEnd / 8) * 8;
  const recordSlots = stride > 0 ? Math.floor((buf.length - dataStart) / stride) : 0;

  function isDeleted(slot) {
    return buf[dataStart + slot * stride] !== 0;
  }

  function readString(slot, fieldName) {
    const f = fields[fieldName];
    if (!f) return '';
    const p = dataStart + slot * stride + f.offset;
    if (p + 1 >= buf.length || buf[p] === 0) return '';
    const maxLen = Math.min(f.size, buf.length - (p + 1));
    if (maxLen <= 0) return '';
    let len = 0;
    while (len < maxLen && buf[p + 1 + len] !== 0) {
      len += 1;
    }
    return decodeCp1252(buf, p + 1, p + 1 + len).trim();
  }

  function readBool(slot, fieldName) {
    const f = fields[fieldName];
    if (!f) return null;
    const p = dataStart + slot * stride + f.offset;
    if (p + 1 >= buf.length || buf[p] === 0) return null;
    return buf[p + 1];
  }

  function readInt32(slot, fieldName) {
    const f = fields[fieldName];
    if (!f) return null;
    const p = dataStart + slot * stride + f.offset;
    if (p + 4 >= buf.length || buf[p] === 0) return null;
    return buf.readInt32LE(p + 1);
  }

  function readDouble(slot, fieldName) {
    const f = fields[fieldName];
    if (!f) return null;
    const p = dataStart + slot * stride + f.offset;
    if (p + 8 >= buf.length || buf[p] === 0) return null;
    return buf.readDoubleLE(p + 1);
  }

  return {
    fields,
    recordSlots,
    isDeleted,
    readString,
    readBool,
    readInt32,
    readDouble,
  };
}

function readClientsMap(resolvedDir) {
  const cliPath = findTableFile(resolvedDir, 'Sclientes');
  const map = new Map();
  if (!cliPath) return map;
  try {
    const tCli = parseDbisamTable(cliPath);
    for (let r = 0; r < tCli.recordSlots; r += 1) {
      if (tCli.isDeleted(r)) continue;
      const code = tCli.readString(r, 'FC_CODIGO');
      const desc = tCli.readString(r, 'FC_DESCRIPCION');
      const rif = tCli.readString(r, 'FC_RIF');
      if (code && desc) map.set(code, { name: desc, rif: rif || '' });
    }
  } catch {
    // opcional
  }
  return map;
}

function validExchangeRate(value) {
  return value !== null && Number.isFinite(value) && value > 1 && value < 100000
    ? round2(value)
    : 0;
}

function readSMonedaInfo(resolvedDir) {
  const monedaIsUsd = new Map();
  let rateHint = 0;
  const monPath = findTableFile(resolvedDir, 'SMoneda');
  if (!monPath) return { rateHint, monedaIsUsd };
  try {
    const tMon = parseDbisamTable(monPath);
    for (let r = 0; r < tMon.recordSlots; r += 1) {
      if (tMon.isDeleted(r)) continue;
      const code = tMon.readInt32(r, 'FM_CODE');
      const factor = tMon.readDouble(r, 'FM_FACTOR');
      const cambio = tMon.readDouble(r, 'FM_CAMBIO');
      const effFactor =
        factor !== null && Number.isFinite(factor) && factor > 0
          ? factor
          : cambio !== null && Number.isFinite(cambio) && cambio > 0
            ? cambio
            : 0;
      const isUsd = effFactor > 1 && effFactor < 100000;
      if (code !== null) {
        monedaIsUsd.set(code, isUsd);
      }
      if (rateHint === 0 && isUsd) {
        rateHint = round2(effFactor);
      }
    }
  } catch {
    // opcional
  }
  return { rateHint, monedaIsUsd };
}

function resolveCurrencyFromMoneda(monedaIsUsd, monedaCode, factorCambio) {
  if (monedaCode !== null && monedaIsUsd.has(monedaCode)) {
    return monedaIsUsd.get(monedaCode) ? 'USD' : 'BS';
  }
  if (validExchangeRate(factorCambio) > 1) return 'USD';
  if (monedaCode === 2 || monedaCode === 6) return 'USD';
  return 'BS';
}

function findMatchingBlobFile(dir, tableFilePath, baseName) {
  if (!dir || !fs.existsSync(dir)) return null;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  const isDbk = String(tableFilePath || '').toLowerCase().endsWith('.dbk');
  const firstExt = isDbk ? '.bbk' : '.blb';
  const secondExt = isDbk ? '.blb' : '.bbk';
  const firstTarget = `${baseName}${firstExt}`.toLowerCase();
  const secondTarget = `${baseName}${secondExt}`.toLowerCase();
  let firstMatch = null;
  let secondMatch = null;

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const lower = entry.name.toLowerCase();
    if (lower === firstTarget) firstMatch = path.join(dir, entry.name);
    else if (lower === secondTarget) secondMatch = path.join(dir, entry.name);
  }
  return firstMatch || secondMatch;
}

function readDbisamBlobChain(blbBuf, startBlock) {
  if (!blbBuf || !Number.isInteger(startBlock) || startBlock <= 0) return null;
  const blockSize = 512;
  const parts = [];
  let blk = startBlock;
  let hops = 0;
  const seen = new Set();

  while (blk > 0 && hops < 32 && !seen.has(blk) && (blk + 1) * blockSize <= blbBuf.length) {
    seen.add(blk);
    const off = blk * blockSize;
    const nextBlk = blbBuf.readUInt32LE(off + 4);
    const used = blbBuf.readUInt16LE(off + 8);
    if (hops === 0) {
      const len = Math.min(used, 494);
      if (len > 0) parts.push(blbBuf.subarray(off + 18, off + 18 + len));
    } else {
      const len = Math.min(used, 502);
      if (len > 0) parts.push(blbBuf.subarray(off + 10, off + 10 + len));
    }
    blk = nextBlk;
    hops += 1;
  }

  return parts.length > 0 ? Buffer.concat(parts) : null;
}

function readShortStr(buf, off, maxLen) {
  if (!buf || off < 0 || off >= buf.length) return '';
  const len = Math.min(buf[off], maxLen, buf.length - off - 1);
  if (len <= 0) return '';
  return decodeCp1252(buf, off + 1, off + 1 + len).trim();
}

function readFormasPagoMap(resolvedDir) {
  const map = new Map();
  const fpPath = findTableFile(resolvedDir, 'SFormasPago');
  if (!fpPath) return map;
  try {
    const tFp = parseDbisamTable(fpPath);
    for (let r = 0; r < tFp.recordSlots; r += 1) {
      if (tFp.isDeleted(r)) continue;
      const code = tFp.readInt32(r, 'PG_CODE');
      const name = tFp.readString(r, 'PG_DESCRIPCION');
      const moneda = tFp.readString(r, 'PG_MONEDA');
      if (code !== null && code > 0 && name) {
        map.set(code, { code, name, moneda: moneda || '' });
      }
    }
  } catch {
    // opcional
  }
  return map;
}

function readBancosMap(resolvedDir) {
  const map = Object.create(null);
  const instPath = findTableFile(resolvedDir, 'SInstitucion');
  if (!instPath) return map;
  try {
    const tInst = parseDbisamTable(instPath);
    for (let r = 0; r < tInst.recordSlots; r += 1) {
      if (tInst.isDeleted(r)) continue;
      const code = tInst.readInt32(r, 'FIF_CODIGO');
      const desc = tInst.readString(r, 'FIF_DESCRIPCION');
      if (
        code !== null &&
        code > 0 &&
        code < 10000 &&
        desc &&
        /^[\x20-\x7eÁÉÍÓÚÑáéíóúñ\-.,()/\s]+$/.test(desc)
      ) {
        map[String(code)] = desc;
      }
    }
  } catch {
    // opcional
  }
  return map;
}

function readUsersMap(resolvedDir) {
  const map = Object.create(null);
  const uPath = findTableFile(resolvedDir, 'Susuarios');
  if (!uPath) return map;
  try {
    const tU = parseDbisamTable(uPath);
    for (let r = 0; r < tU.recordSlots; r += 1) {
      if (tU.isDeleted(r)) continue;
      const code = tU.readInt32(r, 'Code');
      const nombre = tU.readString(r, 'Nombre');
      const desc = tU.readString(r, 'Descripcion');
      const display = desc || nombre;
      if (nombre && display) map[nombre] = display;
      if (code !== null && code > 0 && display) map[String(code)] = display;
    }
  } catch {
    // opcional
  }
  return map;
}

const STANDARD_PAYMENT_METHODS = [
  { key: 'efectivo_bs', label: 'Efectivo (Bs.)', currency: 'BS', isCustom: false, code: 0 },
  { key: 'debito', label: 'Tarjeta de Débito (Punto)', currency: 'BS', isCustom: false, code: 2 },
  { key: 'transferencia', label: 'Transferencia / Pago Móvil', currency: 'BS', isCustom: false, code: 8 },
  { key: 'credito', label: 'Tarjeta de Crédito', currency: 'BS', isCustom: false, code: 3 },
  { key: 'cheque', label: 'Cheque', currency: 'BS', isCustom: false, code: 1 },
];

function classifyPaymentSlot(tipo, isCustom, monStr, tasa, amtBs, amtExt, formasPagoMap) {
  if (!isCustom) {
    if (tipo === 0) return { key: 'efectivo_bs', label: 'Efectivo (Bs.)', currency: 'BS', isCustom: false, code: 0 };
    if (tipo === 1) return { key: 'cheque', label: 'Cheque', currency: 'BS', isCustom: false, code: 1 };
    if (tipo === 2) return { key: 'debito', label: 'Tarjeta de Débito (Punto)', currency: 'BS', isCustom: false, code: 2 };
    if (tipo === 3) return { key: 'credito', label: 'Tarjeta de Crédito', currency: 'BS', isCustom: false, code: 3 };
    if (tipo === 8) return { key: 'transferencia', label: 'Transferencia / Pago Móvil', currency: 'BS', isCustom: false, code: 8 };
    return { key: `base_${tipo}`, label: `Medio #${tipo}`, currency: 'BS', isCustom: false, code: tipo };
  }
  const fp = formasPagoMap.get(tipo);
  const label = fp ? fp.name : `Forma Pago #${tipo}`;
  const isUsd =
    monStr === '2' ||
    monStr === '6' ||
    (fp && (fp.moneda === '2' || fp.moneda === '6')) ||
    (tasa > 1 && amtExt > 0 && amtBs > 0 && Math.abs(amtExt * tasa - amtBs) < Math.max(5, amtBs * 0.05));
  return {
    key: `custom_${tipo}`,
    label,
    currency: isUsd ? 'USD' : 'BS',
    isCustom: true,
    code: tipo,
  };
}

function parsePaymentBlob(blob, formasPagoMap, observedMethodsMap) {
  if (!blob || blob.length < 168) return [];
  const out = [];
  const recSize = 168;
  const count = Math.floor(blob.length / recSize);

  for (let i = 0; i < count; i += 1) {
    const o = i * recSize;
    const amtLo = blob.readUInt32LE(o + 152);
    const amtHi = blob.readInt32LE(o + 156);
    const amtBsRaw = (amtHi * 4294967296 + amtLo) / 10000;
    const amtBs = Number.isFinite(amtBsRaw) && amtBsRaw >= 0 && amtBsRaw < 1e11 ? round2(amtBsRaw) : 0;

    const amtExtRaw = blob.readDoubleLE(o + 144);
    const amtExt = Number.isFinite(amtExtRaw) && amtExtRaw >= 0 && amtExtRaw < 1e10 ? round2(amtExtRaw) : 0;
    if (amtBs <= 0 && amtExt <= 0) continue;

    const tipo = blob.readInt32LE(o + 0);
    const isCustom = blob[o + 116] === 1;
    const bankCode = readShortStr(blob, o + 4, 20);
    const monStr = readShortStr(blob, o + 111, 10);
    const tasaRaw = blob.readDoubleLE(o + 128);
    const tasa = validExchangeRate(tasaRaw);
    const igtfFlag = blob[o + 28];
    const igtfExtRaw = blob.readDoubleLE(o + 32);
    const igtfExt =
      igtfFlag === 1 && Number.isFinite(igtfExtRaw) && igtfExtRaw > 0 && igtfExtRaw < 1e7
        ? round2(igtfExtRaw)
        : 0;

    const meta = classifyPaymentSlot(tipo, isCustom, monStr, tasa, amtBs, amtExt, formasPagoMap);
    if (!observedMethodsMap.has(meta.key)) {
      observedMethodsMap.set(meta.key, meta);
    }

    const igtfBs = igtfExt > 0 && tasa > 1 ? round2(igtfExt * tasa) : 0;
    const amtUsd = meta.currency === 'USD' ? amtExt : 0;
    const igtfUsd = meta.currency === 'USD' ? igtfExt : 0;
    out.push([meta.key, amtBs, amtUsd, igtfBs, igtfUsd, bankCode]);
  }
  return out;
}

function readRegisterClosuresFromFolder(resolvedDir) {
  const scPath = findTableFile(resolvedDir, 'SCierresCaja');
  if (!scPath) return [];
  try {
    const tSc = parseDbisamTable(scPath);
    const rawRows = [];
    for (let r = 0; r < tSc.recordSlots; r += 1) {
      if (tSc.isDeleted(r)) continue;
      const machineName = tSc.readString(r, 'FP_MACHINENAME');
      const dtInt = tSc.readInt32(r, 'FP_FECHAINICIO') || tSc.readInt32(r, 'FP_FECHAFINAL');
      if (!machineName || !dtInt || dtInt < 700000 || dtInt > 800000) continue;
      const dateIso = new Date((dtInt - DELPHI_UNIX_EPOCH_DAYS) * MS_PER_DAY).toISOString().slice(0, 10);
      const dtEndInt = tSc.readInt32(r, 'FP_FECHAFINAL');
      const endDateIso =
        dtEndInt && dtEndInt >= 700000 && dtEndInt <= 800000
          ? new Date((dtEndInt - DELPHI_UNIX_EPOCH_DAYS) * MS_PER_DAY).toISOString().slice(0, 10)
          : dateIso;
      const tipoCierreFlag = tSc.readBool(r, 'FP_TIPOCIERRE');
      const type = tipoCierreFlag === 1 ? 'Z' : 'X';
      const horaIni = tSc.readInt32(r, 'FP_HORAINICIO') || 0;
      const horaFin = tSc.readInt32(r, 'FP_HORAFINAL') || 0;
      const docStart = tSc.readInt32(r, 'FP_DOCUMENTOINICIO') || 0;
      const docEnd = tSc.readInt32(r, 'FP_DOCUMENTOFINAL') || 0;
      const cierreFiscal = tSc.readInt32(r, 'FP_CIERREFISCAL') || 0;
      const numFacturas = tSc.readInt32(r, 'FP_NUMEROFACTURAS') || 0;
      const numDevoluciones = tSc.readInt32(r, 'FP_NUMDEVOLUCIONES') || 0;
      const userRaw = tSc.readString(r, 'FP_USERS');
      const d = (fn) => {
        const v = tSc.readDouble(r, fn);
        return v !== null && Number.isFinite(v) && v >= 0 ? round2(v) : 0;
      };
      const bruto = d('FP_MONTOBRUTO');
      const gravable = d('FP_MONTOGRAVABLE1');
      const exento = d('FP_MONTOEXENTO1');
      const iva = d('FP_MONTOIMPUESTO1');
      const efectivo = d('FP_MONTOEFECTIVO');
      const cheque = d('FP_MONTOCHEQUE');
      const tDebito = d('FP_MONTOTDEBITO');
      const tCredito = d('FP_MONTOTCREDITO');
      const otrosCesta = round2(
        d('FP_MONTOCESTA1') + d('FP_MONTOCESTA2') + d('FP_MONTOCESTA3') + d('FP_MONTOCESTA4')
      );

      rawRows.push({
        date: dateIso,
        endDate: endDateIso,
        machineName,
        userRaw,
        type,
        startTime: formatHoraMs(horaIni),
        endTime: formatHoraMs(horaFin),
        startMs: horaIni,
        endMs: horaFin,
        docStart,
        docEnd,
        cierreFiscal,
        numFacturas,
        numDevoluciones,
        bruto,
        gravable,
        exento,
        iva,
        totalNeto: round2(bruto + iva),
        efectivo,
        cheque,
        tDebito,
        tCredito,
        otrosCesta,
      });
    }

    // Deduplicar pares (Corte X + Cierre Z) identicos que a2 escribe con milisegundos de diferencia
    const zKeys = new Set();
    for (let i = 0; i < rawRows.length; i += 1) {
      const row = rawRows[i];
      if (row.type === 'Z') {
        zKeys.add(`${row.date}|${row.machineName}|${row.docStart}-${row.docEnd}|${row.cierreFiscal}`);
      }
    }

    const deduped = [];
    const seenKeys = new Set();
    for (let i = 0; i < rawRows.length; i += 1) {
      const row = rawRows[i];
      const basePairKey = `${row.date}|${row.machineName}|${row.docStart}-${row.docEnd}|${row.cierreFiscal}`;
      if (row.type === 'X' && zKeys.has(basePairKey)) {
        continue;
      }
      const key = `${row.date}|${row.machineName}|${row.type}|${row.docStart}-${row.docEnd}|${row.cierreFiscal}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      deduped.push({
        key,
        ...row,
        hasXCopy: row.type === 'Z',
      });
    }

    return deduped;
  } catch {
    return [];
  }
}

function medianOf(arr) {
  if (!arr || arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? round2(sorted[mid])
    : round2((sorted[mid - 1] + sorted[mid]) / 2);
}

function readSalesFromFolder(resolvedDir) {
  const salesPath = findTableFile(resolvedDir, 'SDetalleVenta');
  if (!salesPath) return null;

  // Leer clientes, moneda, formas de pago, bancos, usuarios y encabezados de operacion (opcionales)
  const clientsMap = readClientsMap(resolvedDir);
  const { rateHint: monedaRateHint, monedaIsUsd } = readSMonedaInfo(resolvedDir);
  const formasPagoMap = readFormasPagoMap(resolvedDir);
  const banksMap = readBancosMap(resolvedDir);
  const a2UsersMap = readUsersMap(resolvedDir);
  const observedMethodsMap = new Map();
  for (let i = 0; i < STANDARD_PAYMENT_METHODS.length; i += 1) {
    observedMethodsMap.set(STANDARD_PAYMENT_METHODS[i].key, STANDARD_PAYMENT_METHODS[i]);
  }
  for (const fp of formasPagoMap.values()) {
    const isUsd = fp.moneda === '2' || fp.moneda === '6';
    observedMethodsMap.set(`custom_${fp.code}`, {
      key: `custom_${fp.code}`,
      label: fp.name,
      currency: isUsd ? 'USD' : 'BS',
      isCustom: true,
      code: fp.code,
    });
  }

  const opPath = findTableFile(resolvedDir, 'SOperacionInv');
  const opBlbPath = opPath ? findMatchingBlobFile(resolvedDir, opPath, 'SOperacionInv') : null;
  let opBlbBuf = null;
  if (opBlbPath) {
    try {
      opBlbBuf = fs.readFileSync(opBlbPath);
    } catch {
      opBlbBuf = null;
    }
  }
  const opDocsMap = new Map();
  const ratesSamplesByDay = Object.create(null);

  if (opPath) {
    const ob = fs.readFileSync(opPath);
    const oFields = Object.create(null);
    let oCount = 0;
    let oLast = 0;
    for (let i = 0; i < 200; i += 1) {
      const off = 512 + i * 768;
      if (off + 180 >= ob.length) break;
      const nmLen = ob[off + 2];
      if (nmLen === 0 || nmLen > 64) break;
      const nm = ob.subarray(off + 3, off + 3 + nmLen).toString('ascii');
      const fsize = ob.readUInt16LE(off + 166);
      const fbuf = ob.readUInt16LE(off + 169);
      const foff = ob.readUInt16LE(off + 172);
      oFields[nm] = { size: fsize, bufSize: fbuf, offset: foff };
      oCount += 1;
      if (foff + fbuf > oLast) oLast = foff + fbuf;
    }

    const oAuto = oFields.FTI_AUTOINCREMENT;
    const oTipo = oFields.FTI_TIPO;
    const oSt = oFields.FTI_STATUS;
    const oDoc = oFields.FTI_DOCUMENTO;
    const oFecha = oFields.FTI_FECHAEMISION;
    const oResp = oFields.FTI_RESPONSABLE;
    const oPers = oFields.FTI_PERSONACONTACTO;
    const oRif = oFields.FTI_RIFCLIENTE;
    const oTot = oFields.FTI_TOTALNETO;
    const oBruto = oFields.FTI_TOTALBRUTO;
    const oBase1 = oFields.FTI_BASEIMPONIBLE;
    const oImp1 = oFields.FTI_IMPUESTO1MONTO;
    const oImp1Pct = oFields.FTI_IMPUESTO1PORCENT;
    const oBaseIgtf = oFields.FTI_BASEIGTF;
    const oCuadre = oFields.FTI_DESCUENTOCUADRE;
    const oTotItems = oFields.FTI_TOTALITEMS;
    const oHora = oFields.FTI_HORA;
    const oMachine = oFields.FTI_MACHINENAME;
    const oSerie = oFields.FTI_SERIE;
    const oMoneda = oFields.FTI_MONEDA;
    const oFactor = oFields.FTI_FACTORCAMBIO;
    const oFactorRef = oFields.FTI_FACTORREFERENCIA;
    const oFormaPago = oFields.FTI_FORMADEPAGO;
    const oVuelto = oFields.FTI_VUELTO;
    const oUser = oFields.FTI_USER;

    if (oAuto && oTipo && oSt && oLast > 0) {
      const oStart = 512 + oCount * 768;
      const oStride = Math.ceil(oLast / 8) * 8;
      const oSlots = oStride > 0 ? Math.floor((ob.length - oStart) / oStride) : 0;

      const readOStr = (base, f) => {
        if (!f) return '';
        const p = base + f.offset;
        if (p + 1 >= ob.length || ob[p] === 0) return '';
        const mx = Math.min(f.size, ob.length - (p + 1));
        let l = 0;
        while (l < mx && ob[p + 1 + l] !== 0) l += 1;
        return decodeCp1252(ob, p + 1, p + 1 + l).trim();
      };

      for (let s = 0; s < oSlots; s += 1) {
        const base = oStart + s * oStride;
        if (ob[base] !== 0) continue;
        if (ob[base + oAuto.offset] === 0 || ob[base + oTipo.offset] === 0 || ob[base + oSt.offset] === 0) continue;

        const auto = ob.readInt32LE(base + oAuto.offset + 1);
        const tipo = ob.readInt32LE(base + oTipo.offset + 1);
        const st = ob.readInt32LE(base + oSt.offset + 1);
        const isCaja = tipo === 11 && st === 1;
        const isNota = tipo === 13 && st === 4;
        if (!isCaja && !isNota) continue;

        let dateIso = '';
        if (oFecha && ob[base + oFecha.offset] !== 0) {
          if (oFecha.size === 4) {
            const dtVal = ob.readInt32LE(base + oFecha.offset + 1);
            if (dtVal >= 700000 && dtVal <= 800000) {
              try {
                dateIso = new Date((dtVal - DELPHI_UNIX_EPOCH_DAYS) * MS_PER_DAY).toISOString().slice(0, 10);
              } catch {
                dateIso = '';
              }
            }
          } else {
            const rawMs = ob.readDoubleLE(base + oFecha.offset + 1);
            if (Number.isFinite(rawMs) && rawMs >= 60_000_000_000_000 && rawMs <= 70_000_000_000_000) {
              try {
                dateIso = new Date(rawMs - DELPHI_UNIX_EPOCH_MS).toISOString().slice(0, 10);
              } catch {
                dateIso = '';
              }
            }
          }
        }

        const docNumber = readOStr(base, oDoc) || String(auto);
        const clientCode = readOStr(base, oResp);
        const contactName = readOStr(base, oPers);
        const clientRec = clientsMap.get(clientCode);
        const clientName = contactName || (clientRec ? clientRec.name : '') || 'CONSUMIDOR FINAL';
        const clientRif = readOStr(base, oRif) || (clientRec ? clientRec.rif : '') || '';
        const readODbl = (f) => (f && ob[base + f.offset] !== 0 ? ob.readDoubleLE(base + f.offset + 1) : 0);
        const readOInt = (f) => (f && ob[base + f.offset] !== 0 ? ob.readInt32LE(base + f.offset + 1) : 0);

        const totalNetoRaw = readODbl(oTot);
        const totalNeto = Number.isFinite(totalNetoRaw) && totalNetoRaw >= 0 ? round2(totalNetoRaw) : 0;
        const totalBrutoRaw = readODbl(oBruto);
        const totalBruto = Number.isFinite(totalBrutoRaw) && totalBrutoRaw >= 0 ? round2(totalBrutoRaw) : 0;
        const baseImpRaw = readODbl(oBase1);
        const baseImponible = Number.isFinite(baseImpRaw) && baseImpRaw >= 0 ? round2(baseImpRaw) : 0;
        const ivaRaw = readODbl(oImp1);
        const ivaAmount = Number.isFinite(ivaRaw) && ivaRaw >= 0 ? round2(ivaRaw) : 0;
        const ivaPctRaw = readODbl(oImp1Pct);
        const ivaPercent =
          Number.isFinite(ivaPctRaw) && ivaPctRaw > 0 && ivaPctRaw < 100
            ? round2(ivaPctRaw)
            : ivaAmount > 0
              ? 16
              : 0;
        const igtfBaseRaw = readODbl(oBaseIgtf);
        const igtfBase = Number.isFinite(igtfBaseRaw) && igtfBaseRaw >= 0 ? round2(igtfBaseRaw) : 0;
        const igtfAmount = isCaja && igtfBase > 0 ? round2(igtfBase * 0.03) : 0;
        const cuadreRaw = readODbl(oCuadre);
        const descuentoCuadre = Number.isFinite(cuadreRaw) ? round2(cuadreRaw) : 0;
        const expectedItemsRaw = readOInt(oTotItems);
        const expectedItems = Number.isFinite(expectedItemsRaw) && expectedItemsRaw >= 0 ? expectedItemsRaw : 0;
        const horaRaw = readOInt(oHora);
        const horaMs = Number.isFinite(horaRaw) && horaRaw >= 0 ? horaRaw : 0;
        const timeStr = formatHoraMs(horaMs);
        const machineName = readOStr(base, oMachine);
        const serie = readOStr(base, oSerie);
        const monedaCode = oMoneda && ob[base + oMoneda.offset] !== 0 ? ob.readInt32LE(base + oMoneda.offset + 1) : null;
        const factorCambioRaw = readODbl(oFactor);
        const factorRefRaw = readODbl(oFactorRef);
        const currency = resolveCurrencyFromMoneda(monedaIsUsd, monedaCode, factorCambioRaw);
        const exchangeRate = validExchangeRate(factorCambioRaw) || validExchangeRate(factorRefRaw);
        const channel = isCaja ? 'caja' : 'nota';
        const vueltoRaw = readODbl(oVuelto);
        const vuelto = Number.isFinite(vueltoRaw) && vueltoRaw >= 0 && vueltoRaw < 1e10 ? round2(vueltoRaw) : 0;
        const userCode = readOInt(oUser);
        let pays = null;
        if (isCaja && opBlbBuf && oFormaPago && ob[base + oFormaPago.offset] !== 0) {
          const bStart = ob.readUInt32LE(base + oFormaPago.offset + 1);
          if (bStart > 0) {
            const blob = readDbisamBlobChain(opBlbBuf, bStart);
            if (blob) {
              const parsedPays = parsePaymentBlob(blob, formasPagoMap, observedMethodsMap);
              if (parsedPays.length > 0) pays = parsedPays;
            }
          }
        }

        if (exchangeRate > 1 && dateIso) {
          if (!ratesSamplesByDay[dateIso]) ratesSamplesByDay[dateIso] = [];
          ratesSamplesByDay[dateIso].push(exchangeRate);
        }

        const docObj = {
          v: 3,
          key: `${channel}-${dateIso || 'nodate'}-${auto}`,
          auto,
          channel,
          currency,
          docNumber,
          serie,
          date: dateIso,
          horaMs,
          timeStr,
          machineName,
          clientCode,
          clientName,
          clientRif,
          expectedItems,
          totalBruto,
          baseImponible,
          ivaAmount,
          ivaPercent,
          igtfBase,
          igtfAmount,
          descuentoCuadre,
          totalNeto,
          exchangeRate,
          lines: [],
        };
        if (pays) docObj.pays = pays;
        if (vuelto > 0) docObj.vuelto = vuelto;
        if (userCode > 0) docObj.userCode = userCode;

        opDocsMap.set(auto, docObj);
      }
    }
  }

  // Lectura directa y rapida de SDetalleVenta (100% solo lectura)
  const buf = fs.readFileSync(salesPath);
  const fields = Object.create(null);
  let fieldCount = 0;
  let lastEnd = 0;

  for (let i = 0; i < 200; i += 1) {
    const off = 512 + i * 768;
    if (off + 180 >= buf.length) break;
    const nmLen = buf[off + 2];
    if (nmLen === 0 || nmLen > 64) break;
    const nm = buf.subarray(off + 3, off + 3 + nmLen).toString('ascii');
    const fsize = buf.readUInt16LE(off + 166);
    const fbuf = buf.readUInt16LE(off + 169);
    const foff = buf.readUInt16LE(off + 172);
    fields[nm] = { size: fsize, bufSize: fbuf, offset: foff };
    fieldCount += 1;
    if (foff + fbuf > lastEnd) lastEnd = foff + fbuf;
  }

  const fTipo = fields.FDI_TIPOOPERACION;
  const fStatus = fields.FDI_STATUS;
  const fDate = fields.FDI_FECHAOPERACION;
  const fCode = fields.FDI_CODIGO;
  const fQty = fields.FDI_CANTIDAD;
  const fOpAuto = fields.FDI_OPERACION_AUTOINCREMENT;
  const fPrice = fields.FDI_PRECIODEVENTA;
  const fPriceBase = fields.FDI_PRECIOCONDESCUENTO;
  const fPriceNoDisc = fields.FDI_PRECIOSINDESCUENTO;
  const fTaxPct = fields.FDI_IMPUESTO1;
  const fTaxAmt = fields.FDI_MONTOIMPUESTO1;
  const fMoneda = fields.FDI_MONEDA;
  const fFactor = fields.FDI_FACTORCAMBIO;

  if (!fTipo || !fStatus || !fDate || !fCode || !fQty || lastEnd === 0) {
    return null;
  }

  const dataStart = 512 + fieldCount * 768;
  const stride = Math.ceil(lastEnd / 8) * 8;
  const slots = stride > 0 ? Math.floor((buf.length - dataStart) / stride) : 0;

  const byDay = Object.create(null);
  let cajaRows = 0;
  let notaRows = 0;

  for (let s = 0; s < slots; s += 1) {
    const base = dataStart + s * stride;
    if (buf[base] !== 0) continue; // eliminado

    const tp = base + fTipo.offset;
    const sp = base + fStatus.offset;
    const dp = base + fDate.offset;
    const qp = base + fQty.offset;
    const cp = base + fCode.offset;

    if (
      buf[tp] === 0 ||
      buf[sp] === 0 ||
      buf[dp] === 0 ||
      buf[qp] === 0 ||
      buf[cp] === 0
    ) {
      continue;
    }

    const tipo = buf.readInt32LE(tp + 1);
    const st = buf.readInt32LE(sp + 1);
    const isCaja = tipo === 11 && st === 1;
    const isNota = tipo === 13 && st === 4;
    if (!isCaja && !isNota) continue;

    const dtVal = buf.readInt32LE(dp + 1);
    if (dtVal < 700000 || dtVal > 800000) continue;
    const isoDate = new Date((dtVal - DELPHI_UNIX_EPOCH_DAYS) * MS_PER_DAY).toISOString().slice(0, 10);

    const qty = buf.readDoubleLE(qp + 1);
    if (!Number.isFinite(qty) || qty <= 0) continue;

    const maxCodeLen = Math.min(fCode.size, buf.length - (cp + 1));
    let len = 0;
    while (len < maxCodeLen && buf[cp + 1 + len] !== 0) {
      len += 1;
    }
    const code = decodeCp1252(buf, cp + 1, cp + 1 + len).trim();
    if (!code) continue;

    let dayMap = byDay[isoDate];
    if (!dayMap) {
      dayMap = Object.create(null);
      byDay[isoDate] = dayMap;
    }
    let entry = dayMap[code];
    if (!entry) {
      entry = {
        cajaQty: 0,
        notaQty: 0,
        cajaBaseBs: 0,
        cajaIvaBs: 0,
        cajaTotalBs: 0,
        cajaBaseUsd: 0,
        cajaIvaUsd: 0,
        cajaTotalUsd: 0,
        cajaBsNoRate: 0,
        cajaIvaBsNoRate: 0,
        notaBaseUsd: 0,
        notaIvaUsd: 0,
        notaBaseBs: 0,
        notaIvaBs: 0,
        notaUsdNoRate: 0,
        notaIvaUsdNoRate: 0,
      };
      dayMap[code] = entry;
    }

    const lineChannel = isCaja ? 'caja' : 'nota';
    let doc = null;
    if (opDocsMap.size > 0 && fOpAuto && buf[base + fOpAuto.offset] !== 0) {
      const opAuto = buf.readInt32LE(base + fOpAuto.offset + 1);
      const candidate = opDocsMap.get(opAuto);
      if (candidate && candidate.channel === lineChannel) {
        doc = candidate;
      }
    }

    const readLineDbl = (f) =>
      f && buf[base + f.offset] !== 0 ? buf.readDoubleLE(base + f.offset + 1) : 0;

    const unitFinalCandidate = readLineDbl(fPrice);
    let unitFinalRaw =
      Number.isFinite(unitFinalCandidate) && unitFinalCandidate >= 0 && unitFinalCandidate < 1_000_000_000
        ? unitFinalCandidate
        : 0;
    const taxPctCandidate = readLineDbl(fTaxPct);
    const taxPct =
      Number.isFinite(taxPctCandidate) && taxPctCandidate > 0.001 && taxPctCandidate < 100
        ? round2(taxPctCandidate)
        : 0;
    const unitIvaCandidate = readLineDbl(fTaxAmt);
    let unitIvaRaw =
      Number.isFinite(unitIvaCandidate) && unitIvaCandidate >= 0 && unitIvaCandidate < 1_000_000_000
        ? unitIvaCandidate
        : 0;
    const baseCandidate1 = readLineDbl(fPriceBase);
    const baseCandidate2 = readLineDbl(fPriceNoDisc);
    let unitBaseRaw =
      Number.isFinite(baseCandidate1) && baseCandidate1 > 0 && baseCandidate1 < 1_000_000_000
        ? baseCandidate1
        : Number.isFinite(baseCandidate2) && baseCandidate2 > 0 && baseCandidate2 < 1_000_000_000
          ? baseCandidate2
          : 0;

    if (unitBaseRaw <= 0 && unitFinalRaw > 0) {
      if (unitIvaRaw > 0 && unitIvaRaw < unitFinalRaw) {
        unitBaseRaw = unitFinalRaw - unitIvaRaw;
      } else if (taxPct > 0) {
        unitBaseRaw = unitFinalRaw / (1 + taxPct / 100);
      } else {
        unitBaseRaw = unitFinalRaw;
      }
    }
    if (unitIvaRaw <= 0 && taxPct > 0 && unitFinalRaw > unitBaseRaw) {
      unitIvaRaw = unitFinalRaw - unitBaseRaw;
    }
    if (unitFinalRaw <= 0 && unitBaseRaw > 0) {
      unitFinalRaw = unitBaseRaw + unitIvaRaw;
    }

    const lineBase = qty * unitBaseRaw;
    const lineIva = qty * unitIvaRaw;
    const lineFinal = qty * unitFinalRaw;

    let lineCurrency;
    let lineRate;
    if (doc) {
      lineCurrency = doc.currency;
      lineRate = doc.exchangeRate;
    } else {
      const lineMonedaCode =
        fMoneda && buf[base + fMoneda.offset] !== 0
          ? buf.readInt32LE(base + fMoneda.offset + 1)
          : null;
      const lineFactorRaw = readLineDbl(fFactor);
      lineCurrency = resolveCurrencyFromMoneda(monedaIsUsd, lineMonedaCode, lineFactorRaw);
      lineRate = validExchangeRate(lineFactorRaw);
      if (lineRate > 1 && isoDate) {
        if (!ratesSamplesByDay[isoDate]) ratesSamplesByDay[isoDate] = [];
        ratesSamplesByDay[isoDate].push(lineRate);
      }
    }

    if (isCaja) {
      entry.cajaQty += qty;
      cajaRows += 1;
      if (lineFinal > 0 || lineBase > 0) {
        if (lineCurrency === 'BS') {
          entry.cajaBaseBs += lineBase;
          entry.cajaIvaBs += lineIva;
          entry.cajaTotalBs += lineFinal;
          if (lineRate > 1) {
            entry.cajaBaseUsd += lineBase / lineRate;
            entry.cajaIvaUsd += lineIva / lineRate;
            entry.cajaTotalUsd += lineFinal / lineRate;
          } else {
            entry.cajaBsNoRate += lineFinal;
            entry.cajaIvaBsNoRate += lineIva;
          }
        } else {
          entry.cajaBaseUsd += lineBase;
          entry.cajaIvaUsd += lineIva;
          entry.cajaTotalUsd += lineFinal;
          if (lineRate > 1) {
            entry.cajaBaseBs += lineBase * lineRate;
            entry.cajaIvaBs += lineIva * lineRate;
            entry.cajaTotalBs += lineFinal * lineRate;
          }
        }
      }
    } else {
      entry.notaQty += qty;
      notaRows += 1;
      if (lineBase > 0) {
        // Notas de entrega: se valoran a COSTO BASE SIN IVA (el IVA queda desglosado aparte)
        if (lineCurrency === 'USD') {
          entry.notaBaseUsd += lineBase;
          entry.notaIvaUsd += lineIva;
          if (lineRate > 1) {
            entry.notaBaseBs += lineBase * lineRate;
            entry.notaIvaBs += lineIva * lineRate;
          } else {
            entry.notaUsdNoRate += lineBase;
            entry.notaIvaUsdNoRate += lineIva;
          }
        } else {
          entry.notaBaseBs += lineBase;
          entry.notaIvaBs += lineIva;
          if (lineRate > 1) {
            entry.notaBaseUsd += lineBase / lineRate;
            entry.notaIvaUsd += lineIva / lineRate;
          }
        }
      }
    }

    // Vincular linea al documento de operacion (Factura o Nota de Entrega)
    if (doc) {
      if (!doc.date) doc.date = isoDate;
      const qty3 = round3(qty);
      if (taxPct > 0 || unitIvaRaw > 0.0001) {
        doc.lines.push([code, qty3, round4(unitBaseRaw), round4(unitIvaRaw), taxPct]);
      } else {
        doc.lines.push([code, qty3, round4(unitBaseRaw)]);
      }
    }
  }

  const dates = Object.keys(byDay).sort();

  // Incluir tambien las fechas que solo existen en SOperacionInv (ej. facturas sin lineas en SDetalleVenta)
  const opDatesSet = new Set(dates);
  if (opPath) {
    for (const doc of opDocsMap.values()) {
      if (doc.date && (doc.lines.length > 0 || doc.totalNeto > 0 || doc.totalBruto > 0 || doc.expectedItems > 0)) {
        opDatesSet.add(doc.date);
      }
    }
  }
  const allDates = Array.from(opDatesSet).sort();

  // Calcular tasa diaria (mediana de FTI_FACTORCAMBIO / FTI_FACTORREFERENCIA por fecha)
  const ratesByDay = {};
  const rateDates = Object.keys(ratesSamplesByDay).sort();
  for (let i = 0; i < rateDates.length; i += 1) {
    const dt = rateDates[i];
    const med = medianOf(ratesSamplesByDay[dt]);
    if (med > 1) ratesByDay[dt] = med;
  }
  if (monedaRateHint > 1 && allDates.length > 0) {
    const latestDay = allDates[allDates.length - 1];
    if (!ratesByDay[latestDay]) {
      ratesByDay[latestDay] = monedaRateHint;
    }
  }

  // Redondear a 3 decimales (qty) y 2 decimales (montos) y guardar valores nativos exactos + IVA desglosado
  const cleanByDay = {};
  for (let i = 0; i < dates.length; i += 1) {
    const d = dates[i];
    const dayRate = ratesByDay[d] || 0;
    const src = byDay[d];
    const dst = {};
    const codes = Object.keys(src);
    for (let j = 0; j < codes.length; j += 1) {
      const c = codes[j];
      const entry = src[c];
      const finalCajaTotalUsd = round2(entry.cajaTotalUsd + (dayRate > 1 ? entry.cajaBsNoRate / dayRate : 0));
      const finalCajaIvaUsd = round2(entry.cajaIvaUsd + (dayRate > 1 ? entry.cajaIvaBsNoRate / dayRate : 0));
      const finalNotaBaseUsd = round2(entry.notaBaseUsd);
      const finalNotaIvaUsd = round2(entry.notaIvaUsd);
      const finalCajaTotalBs = round2(entry.cajaTotalBs);
      const finalCajaBaseBs = round2(entry.cajaBaseBs);
      const finalCajaIvaBs = round2(entry.cajaIvaBs);
      const finalNotaBaseBs = round2(entry.notaBaseBs + (dayRate > 1 ? entry.notaUsdNoRate * dayRate : 0));
      const finalNotaIvaBs = round2(entry.notaIvaBs + (dayRate > 1 ? entry.notaIvaUsdNoRate * dayRate : 0));

      dst[c] = [
        round3(entry.cajaQty), // 0: qty caja
        round3(entry.notaQty), // 1: qty notas
        finalCajaTotalUsd, // 2: caja total USD (con IVA)
        finalNotaBaseUsd, // 3: nota costo base USD (SIN IVA)
        finalCajaTotalBs, // 4: caja total Bs real (con IVA)
        finalCajaBaseBs, // 5: caja base Bs real (SIN IVA)
        finalCajaIvaBs, // 6: caja IVA Bs real
        finalNotaBaseBs, // 7: nota costo base Bs real (SIN IVA)
        finalNotaIvaUsd, // 8: nota IVA USD desglosado (NO sumado)
        finalNotaIvaBs, // 9: nota IVA Bs desglosado (NO sumado)
        finalCajaIvaUsd, // 10: caja IVA USD desglosado
      ];
    }
    cleanByDay[d] = dst;
  }

  // NO descartar facturas sin lineas en SDetalleVenta para cuadrar 100% con A2 y auditarlas
  const docs = opPath
    ? Array.from(opDocsMap.values()).filter(
        (d) =>
          d.date &&
          (d.lines.length > 0 || d.totalNeto > 0 || d.totalBruto > 0 || d.expectedItems > 0)
      )
    : null;

  const closures = readRegisterClosuresFromFolder(resolvedDir);
  const paymentCatalog = Array.from(observedMethodsMap.values());

  return {
    byDay: cleanByDay,
    docs,
    ratesByDay,
    closures,
    paymentCatalog,
    banks: banksMap,
    a2Users: a2UsersMap,
    hasPaymentBlobs: Boolean(opBlbBuf),
    stats: {
      daysCount: allDates.length,
      docsCount: docs ? docs.length : 0,
      closuresCount: closures.length,
      hasPaymentBlobs: Boolean(opBlbBuf),
      minDate: allDates[0] || '',
      maxDate: allDates[allDates.length - 1] || '',
      cajaRows,
      notaRows,
      importedAt: new Date().toISOString(),
    },
  };
}

function readCurrencyLE(buf, off) {
  if (!buf || off < 0 || off + 8 > buf.length) return 0;
  const lo = buf.readUInt32LE(off);
  const hi = buf.readInt32LE(off + 4);
  return (hi * 4294967296 + lo) / 10000;
}

function readDbisamBlobChainFromFd(fd, fileSize, startBlock, scratchBuf) {
  if (!Number.isInteger(startBlock) || startBlock <= 0) return null;
  const blockSize = 512;
  const blkBuf = scratchBuf || Buffer.alloc(blockSize);
  const parts = [];
  let blk = startBlock;
  let hops = 0;
  const seen = new Set();

  while (blk > 0 && hops < 32 && !seen.has(blk) && (blk + 1) * blockSize <= fileSize) {
    seen.add(blk);
    const bytesRead = fs.readSync(fd, blkBuf, 0, blockSize, blk * blockSize);
    if (bytesRead < blockSize) break;
    const nextBlk = blkBuf.readUInt32LE(4);
    const used = blkBuf.readUInt16LE(8);
    if (hops === 0) {
      const len = Math.min(used, 494);
      if (len > 0) parts.push(Buffer.from(blkBuf.subarray(18, 18 + len)));
    } else {
      const len = Math.min(used, 502);
      if (len > 0) parts.push(Buffer.from(blkBuf.subarray(10, 10 + len)));
    }
    blk = nextBlk;
    hops += 1;
  }

  return parts.length > 0 ? Buffer.concat(parts) : null;
}

function readCostsPricesFromSFixed(resolvedDir, monedaRateHint = 0) {
  const cpMap = new Map();
  const sfPath = findTableFile(resolvedDir, 'SFixed');
  if (!sfPath) return cpMap;
  const blbPath = findMatchingBlobFile(resolvedDir, sfPath, 'SFixed');
  if (!blbPath) return cpMap;

  let fd = null;
  try {
    const dbBuf = fs.readFileSync(sfPath);
    const fields = Object.create(null);
    let fieldCount = 0;
    let lastEnd = 0;
    for (let i = 0; i < 200; i += 1) {
      const off = 512 + i * 768;
      if (off + 180 >= dbBuf.length) break;
      const nmLen = dbBuf[off + 2];
      if (nmLen === 0 || nmLen > 64) break;
      const nm = dbBuf.subarray(off + 3, off + 3 + nmLen).toString('ascii');
      const fsize = dbBuf.readUInt16LE(off + 166);
      const fbuf = dbBuf.readUInt16LE(off + 169);
      const foff = dbBuf.readUInt16LE(off + 172);
      fields[nm] = { name: nm, size: fsize, bufSize: fbuf, offset: foff };
      fieldCount += 1;
      if (foff + fbuf > lastEnd) lastEnd = foff + fbuf;
    }

    const fTipo = fields.FX_TIPO;
    const fCode = fields.FX_CODIGO;
    const fCostos = fields.FX_COSTOS;
    if (!fTipo || !fCode || !fCostos || lastEnd === 0) return cpMap;

    const dataStart = 512 + fieldCount * 768;
    const stride = Math.ceil(lastEnd / 8) * 8;
    const slots = stride > 0 ? Math.floor((dbBuf.length - dataStart) / stride) : 0;

    const fileSize = fs.statSync(blbPath).size;
    fd = fs.openSync(blbPath, 'r');
    const scratch = Buffer.alloc(512);

    for (let r = 0; r < slots; r += 1) {
      const base = dataStart + r * stride;
      if (dbBuf[base] !== 0) continue;

      const tp = base + fTipo.offset;
      if (dbBuf[tp] === 0) continue;
      let tLen = 0;
      while (tLen < fTipo.size && dbBuf[tp + 1 + tLen] !== 0) tLen += 1;
      if (decodeCp1252(dbBuf, tp + 1, tp + 1 + tLen).trim() !== 'B') continue;

      const cp = base + fCode.offset;
      if (dbBuf[cp] === 0) continue;
      let cLen = 0;
      while (cLen < fCode.size && dbBuf[cp + 1 + cLen] !== 0) cLen += 1;
      const itemCode = decodeCp1252(dbBuf, cp + 1, cp + 1 + cLen).trim();
      if (!itemCode) continue;

      const kp = base + fCostos.offset;
      if (dbBuf[kp] === 0) continue;
      const startBlk = dbBuf.readUInt32LE(kp + 1);
      if (startBlk <= 0) continue;

      const blob = readDbisamBlobChainFromFd(fd, fileSize, startBlk, scratch);
      if (!blob || blob.length < 500) continue;

      let costExt = 0;
      let costBs = 0;
      let ivaPctRaw = 0;
      let exentoFlag = 1;
      let utilBs = 0;
      let utilExt = 0;
      let priceExt = 0;

      if (blob.length >= 683) {
        costExt = readCurrencyLE(blob, 199);
        if (!(costExt > 0 && costExt < 1_000_000)) {
          costExt = readCurrencyLE(blob, 247);
        }
        if (!(costExt > 0 && costExt < 1_000_000)) {
          costExt = readCurrencyLE(blob, 161);
        }
        costBs = readCurrencyLE(blob, 207);
        ivaPctRaw = readCurrencyLE(blob, 255);
        exentoFlag = blob[293];
        utilBs = readCurrencyLE(blob, 491);
        utilExt = readCurrencyLE(blob, 507);
        priceExt = readCurrencyLE(blob, 675);
      } else {
        costBs = readCurrencyLE(blob, 207);
        ivaPctRaw = readCurrencyLE(blob, 255);
        exentoFlag = blob[293];
        utilBs = readCurrencyLE(blob, 491);
      }

      if ((!(costExt > 0 && costExt < 1_000_000)) && costBs > 0 && monedaRateHint > 1) {
        costExt = costBs / monedaRateHint;
      }

      const isExempt =
        exentoFlag === 1 ||
        !(Number.isFinite(ivaPctRaw) && ivaPctRaw > 0.001 && ivaPctRaw < 100);
      const taxRate = isExempt ? 0 : round2(ivaPctRaw);
      const mult = isExempt ? 1 : 1 + taxRate / 100;

      const costRaw =
        Number.isFinite(costExt) && costExt > 0 && costExt < 1_000_000 ? costExt : 0;
      const utilRaw =
        Number.isFinite(utilExt) && utilExt >= 0 && utilExt < 10_000
          ? utilExt
          : Number.isFinite(utilBs) && utilBs >= 0 && utilBs < 10_000
            ? utilBs
            : 0;
      let priceRaw =
        Number.isFinite(priceExt) && priceExt > 0 && priceExt < 1_000_000 ? priceExt : 0;
      if (priceRaw <= 0 && costRaw > 0 && utilRaw > 0) {
        priceRaw = costRaw * (1 + utilRaw / 100);
      }

      const cost = round2(costRaw);
      const costIva = isExempt ? 0 : round2(costRaw * (taxRate / 100));
      const salePriceBase = round2(priceRaw);
      const salePrice = round2(priceRaw * mult);
      const utilityPercent =
        costRaw > 0 && priceRaw > 0 ? round2(((priceRaw / costRaw) - 1) * 100) : round2(utilRaw);

      cpMap.set(itemCode, {
        isExempt,
        taxRate,
        cost,
        costIva,
        salePriceBase,
        salePrice,
        utilityPercent,
      });
    }
  } catch {
    // opcional
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch {}
    }
  }
  return cpMap;
}

function readA2Folder(selectedFolder) {
  const resolvedDir = resolveA2DataDir(selectedFolder);
  const sinvPath = findTableFile(resolvedDir, 'Sinventario');
  const cpPath = findTableFile(resolvedDir, 'a2InvCostosPrecios');
  const catPath = findTableFile(resolvedDir, 'Scategoria');

  if (!sinvPath) {
    throw new Error('No se encontró el archivo de inventario en la carpeta seleccionada.');
  }
  const catNames = new Map();
  if (catPath) {
    const tCat = parseDbisamTable(catPath);
    for (let r = 0; r < tCat.recordSlots; r += 1) {
      if (tCat.isDeleted(r)) continue;
      const code = tCat.readString(r, 'FD_CODIGO');
      const desc = tCat.readString(r, 'FD_DESCRIPCION');
      if (code) catNames.set(code, desc);
    }
  }

  let cpMap = new Map();
  if (cpPath) {
    const tCp = parseDbisamTable(cpPath);
    for (let r = 0; r < tCp.recordSlots; r += 1) {
      if (tCp.isDeleted(r)) continue;
      const itemCode = tCp.readString(r, 'FIC_CODEITEM');
      if (!itemCode) continue;

      const ex = tCp.readBool(r, 'FIC_IMP01EXENTO');
      const imp = tCp.readDouble(r, 'FIC_IMP01MONTO');
      const isExempt = ex === 1 || !(imp !== null && Number.isFinite(imp) && imp > 0.001);
      const taxRate = isExempt ? 0 : round2(imp);
      const mult = isExempt ? 1 : 1 + taxRate / 100;

      const cExt = tCp.readDouble(r, 'FIC_COSTOACTEXTRANJERO');
      const uExt = tCp.readDouble(r, 'FIC_P01UTILIDADEXT');
      const pExt = tCp.readDouble(r, 'FIC_P01PRECIOTOTALEXT');

      const costRaw = cExt !== null && Number.isFinite(cExt) && cExt > 0 && cExt < 1_000_000 ? cExt : 0;
      const utilRaw = uExt !== null && Number.isFinite(uExt) && uExt >= 0 && uExt < 10_000 ? uExt : 0;
      let priceRaw = pExt !== null && Number.isFinite(pExt) && pExt > 0 && pExt < 1_000_000 ? pExt : 0;
      if (priceRaw <= 0 && costRaw > 0 && utilRaw > 0) {
        priceRaw = costRaw * (1 + utilRaw / 100);
      }

      const cost = round2(costRaw); // Costo base SIN IVA
      const costIva = isExempt ? 0 : round2(costRaw * (taxRate / 100));
      const salePriceBase = round2(priceRaw); // Precio venta base SIN IVA
      const salePrice = round2(priceRaw * mult); // PVP final (con IVA si aplica)
      const utilityPercent =
        costRaw > 0 && priceRaw > 0 ? round2(((priceRaw / costRaw) - 1) * 100) : round2(utilRaw);

      cpMap.set(itemCode, {
        isExempt,
        taxRate,
        cost,
        costIva,
        salePriceBase,
        salePrice,
        utilityPercent,
      });
    }
  } else {
    // Version clasica de a2 Softway sin a2InvCostosPrecios: leer costos, utilidad, IVA y precios desde SFixed.dat + SFixed.blb
    const { rateHint } = readSMonedaInfo(resolvedDir);
    cpMap = readCostsPricesFromSFixed(resolvedDir, rateHint);
  }

  const tInv = parseDbisamTable(sinvPath);
  const items = [];
  const categoryCountMap = new Map();
  let verdurasCount = 0;

  for (let r = 0; r < tInv.recordSlots; r += 1) {
    if (tInv.isDeleted(r)) continue;
    const st = tInv.readBool(r, 'FI_STATUS');
    if (st !== 1) continue;

    const code = tInv.readString(r, 'FI_CODIGO');
    let name = tInv.readString(r, 'FI_DESCRIPCION');
    if (!code || !name) continue;
    if (name.length > 150) name = name.slice(0, 150).trim();

    const upperName = name.toUpperCase();
    const compactName = upperName.replace(/\s+/g, '');
    if (upperName === 'DISPONIBLE' || /^(.)\1{4,}$/.test(compactName)) {
      continue;
    }

    const reference = tInv.readString(r, 'FI_REFERENCIA');
    const categoryCode = tInv.readString(r, 'FI_CATEGORIA').trim();
    const categoryName = (catNames.get(categoryCode) || categoryCode || 'SIN CATEGORIA').trim();
    let brand = tInv.readString(r, 'FI_MARCA');
    if (brand.length > 80) brand = brand.slice(0, 80).trim();
    const isScale = tInv.readBool(r, 'FI_BALANZA') === 1;
    const isDecimal = tInv.readBool(r, 'FI_EXISTDECIMAL') === 1;

    const cp = cpMap.get(code) || {
      isExempt: true,
      taxRate: 0,
      cost: 0,
      costIva: 0,
      salePriceBase: 0,
      salePrice: 0,
      utilityPercent: 0,
    };

    const isVerdura =
      categoryCode === '00001' ||
      categoryCode === '00020' ||
      /verdura|hortaliza/i.test(categoryName);

    if (isVerdura) verdurasCount += 1;

    const catKey = categoryCode || 'SIN_CAT';
    const existingCat = categoryCountMap.get(catKey);
    if (existingCat) {
      existingCat.count += 1;
    } else {
      categoryCountMap.set(catKey, {
        code: catKey,
        name: categoryName,
        count: 1,
      });
    }

    items.push({
      code,
      reference,
      name,
      brand,
      categoryCode: catKey,
      categoryName,
      isVerdura,
      isWeight: isScale || isDecimal,
      isExempt: cp.isExempt,
      taxRate: cp.taxRate,
      cost: cp.cost,
      costIva: cp.costIva,
      utilityPercent: cp.utilityPercent,
      salePriceBase: cp.salePriceBase,
      salePrice: cp.salePrice,
    });
  }

  items.sort((a, b) => a.name.localeCompare(b.name, 'es'));

  const verdurasItems = items.filter((item) => item.isVerdura);
  const categories = Array.from(categoryCountMap.values()).sort((a, b) => b.count - a.count);

  const meta = {
    totalCount: items.length,
    verdurasCount,
    generalCount: items.length - verdurasCount,
    importedAt: new Date().toISOString(),
    sourcePath: resolvedDir,
    categories,
  };

  const sales = readSalesFromFolder(resolvedDir);

  return {
    items,
    verdurasItems,
    meta,
    sales,
    purchases: readPurchasesFromFolder(resolvedDir),
  };
}

function readSuppliersMap(resolvedDir) {
  const provPath = findTableFile(resolvedDir, 'Sproveedor');
  const map = new Map();
  if (!provPath) return map;
  try {
    const tProv = parseDbisamTable(provPath);
    for (let r = 0; r < tProv.recordSlots; r += 1) {
      if (tProv.isDeleted(r)) continue;
      const code = tProv.readString(r, 'FP_CODIGO');
      const name = tProv.readString(r, 'FP_DESCRIPCION');
      const rif = tProv.readString(r, 'FP_RIF');
      const phone = tProv.readString(r, 'FP_TELEFONO');
      const contact = tProv.readString(r, 'FP_CONTACTO');
      if (!code) continue;
      map.set(code, {
        code,
        name: name || code,
        rif: rif || '',
        phone: phone || '',
        contact: contact || '',
      });
    }
  } catch {
    // opcional
  }
  return map;
}

function readDepositsMap(resolvedDir) {
  const depPath = findTableFile(resolvedDir, 'Sdepositos');
  const map = new Map();
  if (!depPath) return map;
  try {
    const tDep = parseDbisamTable(depPath);
    for (let r = 0; r < tDep.recordSlots; r += 1) {
      if (tDep.isDeleted(r)) continue;
      const code = tDep.readInt32(r, 'FDP_CODIGO');
      const desc = tDep.readString(r, 'FDP_DESCRIPCION');
      if (
        code !== null &&
        code > 0 &&
        code < 10000 &&
        desc &&
        /^[\x20-\x7eÁÉÍÓÚÑáéíóúñ\-.,()/\s]+$/.test(desc)
      ) {
        map.set(code, desc);
      }
    }
  } catch {
    // opcional
  }
  return map;
}

function readDbisamDateIso(table, row, fieldName) {
  const f = table.fields[fieldName];
  if (!f) return '';
  if (f.size === 4 || f.bufSize === 5) {
    const dtVal = table.readInt32(row, fieldName);
    if (dtVal !== null && dtVal >= 700000 && dtVal <= 800000) {
      try {
        return new Date((dtVal - DELPHI_UNIX_EPOCH_DAYS) * MS_PER_DAY).toISOString().slice(0, 10);
      } catch {
        return '';
      }
    }
    return '';
  }
  const rawMs = table.readDouble(row, fieldName);
  if (rawMs !== null && Number.isFinite(rawMs) && rawMs >= 60_000_000_000_000 && rawMs <= 70_000_000_000_000) {
    try {
      return new Date(rawMs - DELPHI_UNIX_EPOCH_MS).toISOString().slice(0, 10);
    } catch {
      return '';
    }
  }
  return '';
}

function readPurchasesFromFolder(resolvedDir) {
  const detailPath = findTableFile(resolvedDir, 'SDetalleCompra');
  const opPath = findTableFile(resolvedDir, 'SOperacionInv');
  if (!detailPath || !opPath) return null;

  const suppliersMap = readSuppliersMap(resolvedDir);
  const depositsMap = readDepositsMap(resolvedDir);
  const { rateHint: monedaRateHint, monedaIsUsd } = readSMonedaInfo(resolvedDir);
  const a2UsersMap = readUsersMap(resolvedDir);

  const docsByAuto = new Map();
  const seenSuppliers = Object.create(null);

  const tOp = parseDbisamTable(opPath);
  for (let r = 0; r < tOp.recordSlots; r += 1) {
    if (tOp.isDeleted(r)) continue;
    const auto = tOp.readInt32(r, 'FTI_AUTOINCREMENT');
    const tipo = tOp.readInt32(r, 'FTI_TIPO');
    const st = tOp.readInt32(r, 'FTI_STATUS');
    if (auto === null || tipo === null || st === null) continue;

    // Solo Facturas de Compra (tipo=6, st=1) y OC Pendientes (tipo=5, st=4|2).
    // NO incluir tipo=5, st=1 (son OC ya facturadas en tipo=6).
    const isFactura = tipo === 6 && st === 1;
    const isPendingOc = tipo === 5 && (st === 4 || st === 2);
    if (!isFactura && !isPendingOc) continue;

    const dateIso = readDbisamDateIso(tOp, r, 'FTI_FECHAEMISION');
    if (!dateIso) continue;

    const horaRaw = tOp.readInt32(r, 'FTI_HORA') || 0;
    const timeStr = formatHoraMs(horaRaw >= 0 ? horaRaw : 0);
    const docNumber = tOp.readString(r, 'FTI_DOCUMENTO') || String(auto);
    const controlNumber = tOp.readString(r, 'FTI_NUMEROCONTROL');
    const originDoc = tOp.readString(r, 'FTI_DOCUMENTOORIGEN');
    const supplierCode = tOp.readString(r, 'FTI_RESPONSABLE');
    const contactName = tOp.readString(r, 'FTI_PERSONACONTACTO');
    const supRec = supplierCode ? suppliersMap.get(supplierCode) : null;
    const supplierName = (supRec && supRec.name) || contactName || supplierCode || 'SIN PROVEEDOR';
    const supplierRif = tOp.readString(r, 'FTI_RIFCLIENTE') || (supRec ? supRec.rif : '') || '';
    const condition = tOp.readString(r, 'FTI_AUTORIZADOPOR') || '';
    const userCode = tOp.readInt32(r, 'FTI_USER');
    const userName = (userCode !== null && a2UsersMap[String(userCode)]) || (userCode ? `Usuario #${userCode}` : '');
    const machineName = tOp.readString(r, 'FTI_MACHINENAME');

    const monedaCode = tOp.readInt32(r, 'FTI_MONEDA');
    const factorCambioRaw = tOp.readDouble(r, 'FTI_FACTORCAMBIO');
    const factorRefRaw = tOp.readDouble(r, 'FTI_FACTORREFERENCIA');
    const currency = resolveCurrencyFromMoneda(monedaIsUsd, monedaCode, factorCambioRaw);
    const exchangeRate =
      validExchangeRate(factorCambioRaw) ||
      validExchangeRate(factorRefRaw) ||
      validExchangeRate(monedaRateHint) ||
      0;

    const safeDbl = (fn) => {
      const v = tOp.readDouble(r, fn);
      return v !== null && Number.isFinite(v) && v >= 0 && v < 1e12 ? v : 0;
    };

    const brutoRaw = safeDbl('FTI_TOTALBRUTO');
    const baseImpRaw = safeDbl('FTI_BASEIMPONIBLE');
    const ivaRaw = safeDbl('FTI_IMPUESTO1MONTO');
    const discountRaw = safeDbl('FTI_DESCUENTO1MONTO');
    const freightRaw = safeDbl('FTI_FLETEMONEDA');
    const netoRaw = safeDbl('FTI_TOTALNETO');
    const expectedItemsRaw = tOp.readInt32(r, 'FTI_TOTALITEMS');
    const expectedItems = expectedItemsRaw !== null && expectedItemsRaw >= 0 ? expectedItemsRaw : 0;

    const toUsd = (v) => (currency === 'USD' ? round2(v) : exchangeRate > 1 ? round2(v / exchangeRate) : 0);
    const toBs = (v) => (currency === 'BS' ? round2(v) : exchangeRate > 1 ? round2(v * exchangeRate) : 0);

    const docType = isFactura ? 'factura' : 'orden_pendiente';
    const key = isFactura
      ? `compra:${dateIso || 'nodate'}:${auto}`
      : `oc:${dateIso || 'nodate'}:${auto}`;

    if (supplierCode) {
      seenSuppliers[supplierCode] = {
        code: supplierCode,
        name: supplierName,
        rif: supplierRif,
      };
    }

    docsByAuto.set(auto, {
      key,
      auto,
      docType,
      status: st,
      docNumber,
      controlNumber,
      originDoc,
      date: dateIso,
      timeStr,
      supplierCode,
      supplierName,
      supplierRif,
      condition,
      userName,
      machineName,
      currency,
      exchangeRate,
      expectedItems,
      brutoUsd: toUsd(brutoRaw),
      brutoBs: toBs(brutoRaw),
      baseImpUsd: toUsd(baseImpRaw),
      baseImpBs: toBs(baseImpRaw),
      ivaUsd: toUsd(ivaRaw),
      ivaBs: toBs(ivaRaw),
      discountUsd: toUsd(discountRaw),
      freightUsd: toUsd(freightRaw),
      netoUsd: toUsd(netoRaw),
      netoBs: toBs(netoRaw),
      lines: [],
    });
  }

  let linesCount = 0;
  const tDc = parseDbisamTable(detailPath);
  for (let r = 0; r < tDc.recordSlots; r += 1) {
    if (tDc.isDeleted(r)) continue;
    const tipoOp = tDc.readInt32(r, 'FDI_TIPOOPERACION');
    if (tipoOp !== 6 && tipoOp !== 5) continue;

    const opAuto = tDc.readInt32(r, 'FDI_OPERACION_AUTOINCREMENT');
    if (opAuto === null) continue;
    const doc = docsByAuto.get(opAuto);
    if (!doc) continue;

    const code = tDc.readString(r, 'FDI_CODIGO');
    if (!code) continue;

    const safeNum = (fn) => {
      const v = tDc.readDouble(r, fn);
      return v !== null && Number.isFinite(v) && v >= 0 && v < 1e11 ? v : 0;
    };

    const qty = safeNum('FDI_CANTIDAD');
    if (qty <= 0) continue;

    const prevCostRaw = safeNum('FDI_COSTO');
    const costOpRaw = safeNum('FDI_COSTOOPERACION');
    const pSinDescRaw = safeNum('FDI_PRECIOSINDESCUENTO');
    const pConDescRaw = safeNum('FDI_PRECIOCONDESCUENTO');
    const discountPct = round2(safeNum('FDI_PORCENTDESCPARCIAL'));
    const ivaPctRaw = safeNum('FDI_IMPUESTO1');
    const unitIvaRaw = safeNum('FDI_MONTOIMPUESTO1');
    const depCode = tDc.readInt32(r, 'FDI_DEPOSITOSOURCE') || 0;
    const lineMon = tDc.readInt32(r, 'FDI_MONEDA');
    const lineFcRaw = tDc.readDouble(r, 'FDI_FACTORCAMBIO');
    const lineRate = validExchangeRate(lineFcRaw) || doc.exchangeRate;
    const lineCurrency =
      lineMon !== null ? resolveCurrencyFromMoneda(monedaIsUsd, lineMon, lineFcRaw) : doc.currency;

    const toLineUsd = (v) =>
      lineCurrency === 'USD' ? v : lineRate > 1 ? v / lineRate : 0;

    let unitCostRaw = 0;
    if (pConDescRaw > 0) unitCostRaw = pConDescRaw;
    else if (costOpRaw > 0) unitCostRaw = costOpRaw;
    else if (pSinDescRaw > 0) unitCostRaw = pSinDescRaw;
    else if (prevCostRaw > 0) unitCostRaw = prevCostRaw;

    const unitCostUsd = round4(toLineUsd(unitCostRaw));
    const prevCostUsd = round4(toLineUsd(prevCostRaw));
    const unitCostBeforeDiscUsd = round4(toLineUsd(pSinDescRaw > 0 ? pSinDescRaw : unitCostRaw));
    const ivaPct = ivaPctRaw > 0 && ivaPctRaw < 100 ? round2(ivaPctRaw) : unitIvaRaw > 0 ? 16 : 0;
    const unitIvaUsdRaw =
      unitIvaRaw > 0
        ? toLineUsd(unitIvaRaw)
        : ivaPct > 0
          ? unitCostUsd * (ivaPct / 100)
          : 0;
    const unitIvaUsd = round4(unitIvaUsdRaw);
    const lineBaseUsd = round2(qty * unitCostUsd);
    const lineIvaUsd = round2(qty * unitIvaUsd);
    const lineTotalUsd = round2(lineBaseUsd + lineIvaUsd);
    const depositName = depCode > 0 ? depositsMap.get(depCode) || `Depósito #${depCode}` : '';

    doc.lines.push({
      code,
      qty: round3(qty),
      prevCostUsd,
      unitCostUsd,
      unitCostBeforeDiscUsd,
      discountPct,
      ivaPct,
      unitIvaUsd,
      lineBaseUsd,
      lineIvaUsd,
      lineTotalUsd,
      depositCode: depCode,
      depositName,
    });
    linesCount += 1;
  }

  const invoices = [];
  const pendingOrders = [];
  let minDate = '';
  let maxDate = '';

  for (const doc of docsByAuto.values()) {
    if (doc.date) {
      if (!minDate || doc.date < minDate) minDate = doc.date;
      if (!maxDate || doc.date > maxDate) maxDate = doc.date;
    }
    if (doc.docType === 'factura') {
      invoices.push(doc);
    } else {
      pendingOrders.push(doc);
    }
  }

  // Exportar todos los proveedores conocidos en Sproveedor para consulta
  for (const [code, sup] of suppliersMap.entries()) {
    if (!seenSuppliers[code]) {
      seenSuppliers[code] = { code, name: sup.name, rif: sup.rif };
    }
  }

  return {
    invoices,
    pendingOrders,
    suppliers: seenSuppliers,
    deposits: Object.fromEntries(depositsMap.entries()),
    stats: {
      invoicesCount: invoices.length,
      pendingOrdersCount: pendingOrders.length,
      suppliersCount: Object.keys(seenSuppliers).length,
      linesCount,
      minDate,
      maxDate,
      importedAt: new Date().toISOString(),
    },
  };
}

module.exports = {
  readA2Folder,
  readSalesFromFolder,
  readPurchasesFromFolder,
  readCostsPricesFromSFixed,
  resolveA2DataDir,
  normalizeSearchText,
};
