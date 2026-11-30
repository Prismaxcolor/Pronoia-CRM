/**
 * Siembra de etiquetas por persona (T6a): genera, SIN tocar ninguna base de datos, dos archivos para revisar:
 *   - mapa_etiquetas.csv      : las etiquetas de la app y qué se propone hacer con cada una.
 *   - siembra_entidades.sql   : SQL de revisión (solo agrega aliases a entidades existentes; crear/borrar va comentado).
 *
 * El mapa con los nombres REALES vive fuera del repo, en un JSON local sin versionar (datos reservados: personal de
 * nómina, proveedores...). Ruta, en orden de prioridad: 3.er argumento, variable ENTIDADES_MAPA_PRIVADO, o
 * <carpeta-de-salida>/mapa-privado.json. Formato: { "etiquetas": [...], "categorias": [...], "uniones": [...] }.
 *
 * Uso (desde backend/):  npx tsx scripts/sembrar-entidades-wallet.ts <carpeta-de-salida> [mapa-privado.json]
 * El SQL NO se ejecuta aquí: Julio decide cuándo y cuáles bloques descomentar.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { generarCsv, generarSql, resumenPorGrupo, validarMapaPrivado } from '../src/utils/entidades-siembra.js';

const destino = process.argv[2];
if (!destino) {
  process.stderr.write('Indica la carpeta de salida: npx tsx scripts/sembrar-entidades-wallet.ts <carpeta> [mapa-privado.json]\n');
  process.exit(1);
}
const rutaMapa = process.argv[3] ?? process.env.ENTIDADES_MAPA_PRIVADO ?? path.join(destino, 'mapa-privado.json');
if (!existsSync(rutaMapa)) {
  process.stderr.write(`No existe el mapa privado: ${rutaMapa}\n`);
  process.exit(1);
}
const mapa = validarMapaPrivado(JSON.parse(readFileSync(rutaMapa, 'utf8')));
mkdirSync(destino, { recursive: true });
writeFileSync(path.join(destino, 'mapa_etiquetas.csv'), generarCsv(mapa.etiquetas), 'utf8');
writeFileSync(path.join(destino, 'siembra_entidades.sql'), generarSql(mapa), 'utf8');
const r = resumenPorGrupo(mapa.etiquetas);
process.stdout.write(`Generado en ${destino}: A=${r.A} directas, B=${r.B} por confirmar, C=${r.C} sin ficha, D=${r.D} no son personas.\n`);
