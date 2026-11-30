import { ENV } from './config/env.js';
import { instanciaGalpon } from './config/galpones.js';
import app from './app.js';
import express from 'express';
import path from 'node:path';

if (instanciaGalpon && process.env.GALPON_FRONTEND_DIR) {
  const directorio = path.resolve(process.env.GALPON_FRONTEND_DIR);
  app.use('/api', (_req, res) => { res.sendStatus(404); });
  app.use(express.static(directorio, {
    setHeaders: (res, archivo) => {
      if (/\.(html|json)$|[\\/]sw\.js$|[\\/]registerSW\.js$/.test(archivo)) res.setHeader('Cache-Control', 'no-store');
    },
  }));
  app.get(/.*/, (_req, res) => res.set('Cache-Control', 'no-store').sendFile(path.join(directorio, 'index.html')));
}

app.listen(ENV.PORT, () => {
  console.log(`Servidor corriendo en http://localhost:${ENV.PORT}`);
  console.log(`Entorno: ${ENV.NODE_ENV}`);
});
