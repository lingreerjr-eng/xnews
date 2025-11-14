const http = require('http');
const path = require('path');
const fs = require('fs');
const { AgentSession } = require('./src/agent/agentSession');

const session = new AgentSession();
const PORT = process.env.PORT || 3000;

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function sendError(res, statusCode, message) {
  sendJson(res, statusCode, { error: message });
}

function serveStatic(req, res, filePath) {
  const resolved = path.resolve(__dirname, 'public', filePath);
  if (!resolved.startsWith(path.resolve(__dirname, 'public'))) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(resolved, (error, data) => {
    if (error) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }

    const ext = path.extname(resolved).toLowerCase();
    const contentType = {
      '.html': 'text/html',
      '.js': 'application/javascript',
      '.css': 'text/css',
      '.json': 'application/json',
      '.png': 'image/png',
    }[ext] || 'application/octet-stream';

    res.writeHead(200, { 'Content-Type': contentType });
    res.end(data);
  });
}

async function parseBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const body = Buffer.concat(chunks).toString();
  if (!body) {
    return {};
  }
  try {
    return JSON.parse(body);
  } catch (error) {
    throw new Error('Invalid JSON payload');
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      serveStatic(req, res, 'index.html');
      return;
    }

    if (req.method === 'GET' && url.pathname.startsWith('/assets/')) {
      const filePath = url.pathname.replace('/assets/', '');
      serveStatic(req, res, filePath);
      return;
    }

    if (req.method === 'GET' && url.pathname.startsWith('/public/')) {
      const filePath = url.pathname.replace('/public/', '');
      serveStatic(req, res, filePath);
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/status') {
      sendJson(res, 200, session.getStatus());
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/instructions') {
      const body = await parseBody(req);
      if (!body || typeof body.message !== 'string' || !body.message.trim()) {
        sendError(res, 400, 'message is required');
        return;
      }
      const plan = await session.addUserInstruction(body.message.trim());
      sendJson(res, 200, {
        plan,
        status: session.getStatus(),
      });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/pause') {
      session.pause();
      sendJson(res, 200, session.getStatus());
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/resume') {
      await session.resume();
      sendJson(res, 200, session.getStatus());
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/reset') {
      session.reset();
      sendJson(res, 200, session.getStatus());
      return;
    }

    if (req.method === 'GET') {
      const relativePath = url.pathname.replace(/^\//, '');
      if (relativePath) {
        serveStatic(req, res, relativePath);
        return;
      }
    }

    res.writeHead(404);
    res.end('Not Found');
  } catch (error) {
    sendError(res, 500, error.message);
  }
});

server.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`Agent server listening on http://localhost:${PORT}`);
});
