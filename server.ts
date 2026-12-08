import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createApiApp } from './server/app.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

function startKeepAlivePing(): void {
  if (process.env.NODE_ENV !== 'production' || process.env.ENABLE_KEEP_ALIVE !== 'true') {
    return;
  }
  const rawUrl = (
    process.env.KEEP_ALIVE_URL ||
    process.env.RENDER_EXTERNAL_URL ||
    process.env.APP_URL ||
    ''
  ).trim();
  if (
    !rawUrl ||
    rawUrl === 'MY_APP_URL' ||
    rawUrl.includes('localhost') ||
    rawUrl.includes('127.0.0.1')
  ) {
    return;
  }

  const healthUrl = `${rawUrl.replace(/\/+$/, '')}/api/health`;
  const intervalMs = Math.max(60_000, Number(process.env.KEEP_ALIVE_INTERVAL_MS) || 10 * 60 * 1000);

  const timer = setInterval(() => {
    fetch(healthUrl, {
      headers: { 'User-Agent': 'TerraGrid-KeepAlive/1.0' },
      signal: AbortSignal.timeout(8000),
    }).catch(() => {
      // Ignore transient wake/network errors
    });
  }, intervalMs);

  timer.unref();
  console.log(`Keep-alive ping enabled for ${healthUrl} every ${Math.round(intervalMs / 1000)}s`);
}

async function startServer() {
  const app = createApiApp();

  app.get('/TerraGrid_AI_Study_Guide.pdf', (_req, res) => {
    const prodPdf = path.resolve(__dirname, 'dist', 'TerraGrid_AI_Study_Guide.pdf');
    const devPdf = path.resolve(__dirname, 'public', 'TerraGrid_AI_Study_Guide.pdf');
    const pdfPath = fs.existsSync(prodPdf) ? prodPdf : devPdf;
    if (fs.existsSync(pdfPath)) {
      res.setHeader('Content-Type', 'application/pdf');
      res.sendFile(pdfPath);
      return;
    }
    res.status(404).json({ error: 'Study guide PDF not found.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TerraGrid AI Gateway listening on http://localhost:${PORT}`);
    startKeepAlivePing();
  });
}

startServer();
