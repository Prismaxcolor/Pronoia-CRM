import { useEffect, useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useAuth } from '../../../hooks/use-auth-context';
import type { EntidadWallet, SugerenciaEntidad, SugerenciaParaBorrador } from '@shared/types/entidades-wallet.js';
import { esFalloEtiquetas, obtenerSugerencias } from '../../../services/entidades-wallet-service';
import SelectorPersonaDialogo, { type OpcionFija } from '../../wallet/etiquetas/SelectorPersonaDialogo';
import { useCatalogoPersonas, useRecientesPersonas } from '../../wallet/etiquetas/useCatalogoPersonas';
import { agruparSugerencias } from '../../wallet/etiquetas/etiquetas-logica';
import { TEXTO_NO_APLICA, hayEleccion, parametrosSugerencia, resumenEleccion, type PersonaElegida } from './persona-logica';
import type { FormularioMovimiento } from './useFormularioMovimiento';

const ENTRADA = 'w-full px-3 py-2.5 bg-w-grupo border border-w-borde rounded-lg text-sm text-w-texto focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento';
const ETIQUETA = 'mb-1 block text-xs font-medium text-w-texto2';
const BOTON_TEXTO = 'min-h-[44px] rounded-lg px-3 text-sm font-medium text-w-acento hover:bg-w-grupo focus:outline-none focus-visible:ring-2 focus-visible:ring-w-acento';
/** Espera tras dejar de escribir la nota antes de pedir sugerencias (evita una petición por tecla). */
const ESPERA_SUGERENCIA_MS = 600;
const OPCIONES_PRINCIPAL: readonly OpcionFija[] = [
  { valor: 'no_aplica', etiqueta: 'No aplica', descripcion: 'No hay una persona en este movimiento' },
  { valor: 'sin', etiqueta: 'Dejar sin identificar', descripcion: 'Elegirla después en «Sin identificar»' },
];

const comoElegida = (e: EntidadWallet): PersonaElegida => ({ entidadId: e.id, nombre: e.nombre });

/** Pide sugerencias del sistema para lo que ya se escribió (nota, cuenta, categoría, proveedor/cliente). Nunca bloquea. */
function useSugerenciasBorrador(f: FormularioMovimiento, activo: boolean): SugerenciaParaBorrador | null {
  const categoriaId = f.categoria.actual?.id;
  const { tipo, descripcion, bancaId, bancaDestinoId } = f;
  const atribuidoId = f.atribucion.entidadId;
  const params = useMemo(() => parametrosSugerencia({
    tipo, descripcion, categoriaId, bancaId, bancaDestinoId,
    proveedorId: tipo === 'egreso' ? atribuidoId : undefined, clienteId: tipo === 'ingreso' ? atribuidoId : undefined,
  }), [tipo, descripcion, categoriaId, bancaId, bancaDestinoId, atribuidoId]);
  const clave = JSON.stringify(params);
  const [respuesta, setRespuesta] = useState<{ clave: string; datos: SugerenciaParaBorrador } | null>(null);
  useEffect(() => {
    if (!activo) return;
    let vigente = true;
    const temporizador = setTimeout(() => {
      obtenerSugerencias(JSON.parse(clave) as Record<string, string>).then(r => {
        if (vigente && !esFalloEtiquetas(r)) setRespuesta({ clave, datos: r });
      });
    }, ESPERA_SUGERENCIA_MS);
    return () => { vigente = false; clearTimeout(temporizador); };
  }, [clave, activo]);
  return respuesta?.clave === clave ? respuesta.datos : null;
}

function AvisoSugerida({ sugerida, onUsar }: { sugerida: SugerenciaEntidad; onUsar: () => void }) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm" role="status">
      <span className="rounded-full border border-dashed border-w-borde px-2.5 py-1 text-w-texto">¿Es {sugerida.nombre}?</span>
      <span className="text-xs text-w-texto2">{sugerida.motivo}</span>
      <button type="button" onClick={onUsar} className={BOTON_TEXTO}>Sí, usar</button>
    </div>
  );
}

/**
 * "Persona o entidad" del formulario "+" (final de la vista de detalles). Lista cerrada: se elige, no se escribe. Es opcional:
 * guardar sin elegir deja el movimiento en «Sin identificar». La elección se asigna DESPUÉS de guardar el movimiento.
 */
function CampoPersona({ f }: { f: FormularioMovimiento }) {
  const { tienePermiso, usuario } = useAuth();
  const puede = tienePermiso('cochinito', 'ver') && tienePermiso('cochinito', 'editar');
  const [abierto, setAbierto] = useState<'principal' | 'secundaria' | null>(null);
  const catalogo = useCatalogoPersonas(false, puede);
  const { recientesIds, recordar } = useRecientesPersonas(usuario?.id);
  const borrador = useSugerenciasBorrador(f, puede);
  const { persona } = f;
  const agrupadas = useMemo(() => agruparSugerencias(borrador?.sugerencias ?? []), [borrador]);
  const primera = agrupadas.personas[0];
  if (!puede) return null;
  const { eleccion } = persona;
  const principalReal = eleccion.principal !== null && eleccion.principal !== 'no_aplica' ? eleccion.principal : null;

  const alElegir = (entidad: EntidadWallet) => {
    if (abierto === 'secundaria') persona.elegirSegunda(comoElegida(entidad)); else persona.elegir(comoElegida(entidad));
    recordar(entidad.id);
    setAbierto(null);
  };
  const alElegirFija = (valor: string) => {
    if (valor === 'no_aplica') persona.noAplica(); else persona.dejarSinIdentificar();
    setAbierto(null);
  };

  return (
    <div>
      <span className={ETIQUETA}>Persona o entidad <span className="text-w-texto2">(opcional)</span></span>
      <button type="button" onClick={() => setAbierto('principal')} aria-haspopup="dialog" className={`${ENTRADA} flex min-h-[44px] items-center justify-between gap-2 text-left`}>
        <span className={hayEleccion(eleccion) ? 'min-w-0 break-words' : 'text-w-texto2'}>{resumenEleccion(eleccion)}</span>
        <ChevronDown size={14} aria-hidden="true" className="shrink-0 text-w-texto2" />
      </button>
      {!hayEleccion(eleccion) && primera?.entidadId && (
        <AvisoSugerida sugerida={primera} onUsar={() => { persona.elegir({ entidadId: primera.entidadId as string, nombre: primera.nombre }); recordar(primera.entidadId as string); }} />
      )}
      {!hayEleccion(eleccion) && !primera && agrupadas.sugiereNoAplica && (
        <p className="mt-2 text-xs text-w-texto2">El sistema cree que este movimiento no tiene persona. Puedes elegir «{TEXTO_NO_APLICA}».</p>
      )}
      {(borrador?.nombresNoReconocidos.length ?? 0) > 0 && (
        <p className="mt-2 text-xs text-w-texto2">«{borrador?.nombresNoReconocidos.join('», «')}» no está en la lista. Pide a administración que lo agregue.</p>
      )}
      <div className="flex flex-wrap gap-1">
        {principalReal && !eleccion.secundaria && <button type="button" onClick={() => setAbierto('secundaria')} className={BOTON_TEXTO}>Agregar otra persona</button>}
        {eleccion.secundaria && <button type="button" onClick={persona.sinSegunda} className={BOTON_TEXTO}>Quitar a {eleccion.secundaria.nombre}</button>}
        {hayEleccion(eleccion) && <button type="button" onClick={persona.dejarSinIdentificar} className={BOTON_TEXTO}>Dejar sin identificar</button>}
      </div>
      <p className="text-xs text-w-texto2">Sin persona el movimiento se guarda igual y queda en «Sin identificar» para elegirla después.</p>
      {abierto && (
        <SelectorPersonaDialogo
          titulo={abierto === 'secundaria' ? 'Otra persona del movimiento' : 'Persona o entidad'}
          entidades={catalogo.entidades} cargando={catalogo.cargando} fallo={catalogo.fallo} onReintentar={catalogo.recargar}
          sugeridas={abierto === 'principal' ? agrupadas.personas : undefined} recientesIds={recientesIds} modo="una"
          seleccionadas={new Set(principalReal ? [principalReal.entidadId, ...(eleccion.secundaria ? [eleccion.secundaria.entidadId] : [])] : [])}
          excluirIds={abierto === 'secundaria' && principalReal ? [principalReal.entidadId] : undefined}
          opcionesFijas={abierto === 'principal' ? OPCIONES_PRINCIPAL : undefined}
          puedeAgregar={usuario?.rol === 'superadmin' || usuario?.rol === 'administracion'}
          onElegir={alElegir} onElegirFija={alElegirFija} onCerrar={() => setAbierto(null)}
        />
      )}
    </div>
  );
}

export default CampoPersona;
