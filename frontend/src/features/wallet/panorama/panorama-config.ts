/** Configuración editable del Panorama. Cambiar aquí NO exige tocar la lógica ni las pantallas. */

/** Categorías de material (tipos_material.nombre) que suman como "chatarra electrónica" en el inventario valorizado.
 *  PROPUESTA pendiente de confirmar con Julio. La comparación ignora mayúsculas y acentos. */
export const CATEGORIAS_CHATARRA_ELECTRONICA: readonly string[] = ['PCB', 'Procesadores', 'PGM', 'RAEE'];

/** Nombre de la caja de la mesa de cambio (archivada y en 0 hoy). Se muestra solo si tiene saldo. */
export const NOMBRE_CAJA_CAMBIOS = 'Caja Cambios';

/** Cuántos terceros se muestran por lista antes de "Ver todos". */
export const TOP_TERCEROS = 5;

/** Días sin actualizar el valor de una inversión a partir de los cuales se avisa que puede estar viejo. */
export const DIAS_INVERSION_DESACTUALIZADA = 14;

/** Por debajo de medio centavo un saldo es ruido de redondeo, no deuda. */
export const UMBRAL_SALDO_USD = 0.005;

/** Rutas de API que alimentan el Panorama. Para el banner "Sin conexión · datos de hace X h" hay que añadir una entrada
 *  `panorama: PREFIJOS_PANORAMA` en frontend/src/lib/offline/prefijos-lectura.ts (LECTURAS) y pasarla a EncabezadoPagina. */
export const PREFIJOS_PANORAMA: readonly string[] = [
  '/api/proveedores/saldos', '/api/clientes/saldos', '/api/mesa-cambio', '/api/inventario/costos',
  '/api/cochinito/bancas', 'bancas:', '/api/panorama', 'tasa:', '/api/tasas',
];
