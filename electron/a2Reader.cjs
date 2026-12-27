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
    readDouble,
  };
}

function readSalesFromFolder(resolvedDir) {
  const salesPath = findTableFile(resolvedDir, 'SDetalleVenta');
  if (!salesPath) return null;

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
    const isoDate = new Date((dtVal - 719163) * 86400000).toISOString().slice(0, 10);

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
    let pair = dayMap[code];
    if (!pair) {
      pair = [0, 0];
      dayMap[code] = pair;
    }
    if (isCaja) {
      pair[0] += qty;
      cajaRows += 1;
    } else {
      pair[1] += qty;
      notaRows += 1;
    }
  }

  // Redondear a 3 decimales y convertir a objetos planos serializables
  const dates = Object.keys(byDay).sort();
  const cleanByDay = {};
  for (let i = 0; i < dates.length; i += 1) {
    const d = dates[i];
    const src = byDay[d];
    const dst = {};
    const codes = Object.keys(src);
    for (let j = 0; j < codes.length; j += 1) {
      const c = codes[j];
      dst[c] = [
        Math.round(src[c][0] * 1000) / 1000,
        Math.round(src[c][1] * 1000) / 1000,
      ];
    }
    cleanByDay[d] = dst;
  }

  return {
    byDay: cleanByDay,
    stats: {
      daysCount: dates.length,
      minDate: dates[0] || '',
      maxDate: dates[dates.length - 1] || '',
      cajaRows,
      notaRows,
      importedAt: new Date().toISOString(),
    },
  };
}

function readA2Folder(selectedFolder) {
  const resolvedDir = resolveA2DataDir(selectedFolder);
  const sinvPath = findTableFile(resolvedDir, 'Sinventario');
  const cpPath = findTableFile(resolvedDir, 'a2InvCostosPrecios');
  const catPath = findTableFile(resolvedDir, 'Scategoria');

  if (!sinvPath) {
    throw new Error('No se encontró el archivo de inventario en la carpeta seleccionada.');
  }
  if (!cpPath) {
    throw new Error(
      'No se encontró el archivo de costos y precios en la carpeta seleccionada. Copia también ese archivo.'
    );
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

  const tCp = parseDbisamTable(cpPath);
  const cpMap = new Map();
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

    const cost = round2(costRaw * mult);
    const salePrice = round2(priceRaw * mult);
    const utilityPercent =
      cost > 0 && salePrice > 0 ? round2(((salePrice / cost) - 1) * 100) : round2(utilRaw);

    cpMap.set(itemCode, {
      isExempt,
      taxRate,
      cost,
      salePrice,
      utilityPercent,
    });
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
      utilityPercent: cp.utilityPercent,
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
  };
}

module.exports = {
  readA2Folder,
  readSalesFromFolder,
  resolveA2DataDir,
  normalizeSearchText,
};
