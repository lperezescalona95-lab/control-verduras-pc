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

  let state = {
    products: [],
    movements: [],
    costHistory: [],
    updatedAt: new Date().toISOString(),
  };

  if (fs.existsSync(dataFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
      state = {
        products: Array.isArray(parsed.products) ? parsed.products : [],
        movements: Array.isArray(parsed.movements) ? parsed.movements : [],
        costHistory: Array.isArray(parsed.costHistory) ? parsed.costHistory : [],
        updatedAt: parsed.updatedAt || new Date().toISOString(),
      };
    } catch (err) {
      console.error('Error reading mercado-data.json, starting fresh:', err);
    }
  }

  function saveState() {
    state.updatedAt = new Date().toISOString();
    fs.writeFileSync(tempFile, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tempFile, dataFile);
  }

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '10mb' }));

  const server = http.createServer(app);
  const sockets = new Set();
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  const wss = new WebSocketServer({ server, path: '/ws' });

  function getClientsCount() {
    let count = 0;
    for (const client of wss.clients) {
      if (client.readyState === 1) count += 1;
    }
    return count;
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

  function broadcastClientsCount() {
    broadcast({ type: 'clients', count: getClientsCount() });
  }

  wss.on('connection', (ws) => {
    ws.send(JSON.stringify({ type: 'state', payload: state }));
    broadcastClientsCount();

    ws.on('close', () => {
      broadcastClientsCount();
    });
  });

  // API endpoints
  app.get('/api/ping', (_req, res) => {
    res.json({
      ok: true,
      app: 'control-verduras',
      version: appVersion,
      hostName: os.hostname(),
      ips: getLocalIPv4Addresses(),
      clientsCount: getClientsCount(),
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

  app.post('/api/backup/restore', (req, res) => {
    const { products, movements, costHistory } = req.body || {};
    if (!Array.isArray(products) || !Array.isArray(movements)) {
      return res.status(400).json({ error: 'Respaldo inválido' });
    }
    state.products = products;
    state.movements = movements;
    state.costHistory = Array.isArray(costHistory) ? costHistory : [];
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
