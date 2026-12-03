import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createApiApp } from './server/app.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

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
  });
}

startServer();
