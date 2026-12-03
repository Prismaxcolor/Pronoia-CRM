import { AsyncLocalStorage } from 'node:async_hooks';
import type { clienteCatalogoGalpon } from '../services/sesion-galpon-compartido.js';

type ClienteGalpon = ReturnType<typeof clienteCatalogoGalpon>;

const contextoGalpon = new AsyncLocalStorage<{ id: string; cliente: ClienteGalpon }>();

export function enContextoGalpon<T>(id: string, cliente: ClienteGalpon, actuar: () => T): T {
  return contextoGalpon.run({ id, cliente }, actuar);
}

export function contextoGalponActual() {
  return contextoGalpon.getStore();
}

/** Lee una credencial global de integración sin consultar el esquema de la operación. */
export function sinContextoGalpon<T>(actuar: () => T): T {
  return contextoGalpon.exit(actuar);
}
