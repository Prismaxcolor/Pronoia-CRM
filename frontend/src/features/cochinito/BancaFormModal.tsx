import SelectLegible from '../../components/SelectLegible';
import { useState } from 'react';
import { useLiberarVistasPrevias } from '../../hooks/use-liberar-vistas-previas';
import Modal from '../../components/Modal';
import { X, Building2, Globe, Coins, Wallet, Check, Ban } from 'lucide-react';
import { guardarComisionAutomatica } from '../../services/banca-service';
import { actualizarCuentaWallet, ajustarSaldoCuenta, crearCuentaWallet } from '../../services/banca-wallet-service';
import { useToast } from '../../hooks/use-toast-context';
import BancaWalletCampos from './BancaWalletCampos';
import { MAX_NOMBRE_CUENTA, MOTIVO_VALOR_INICIAL, estadoInicialWallet, resolverCamposWallet } from './banca-wallet-form';
import { cuentasSoportanTipos } from '../wallet/wallet-tipos-cuenta';
import { PALETA_BANCAS, hexDeColorGuardado } from '../../lib/color-banca';
import { useAuth } from '../../hooks/use-auth-context';
import FotoMultiplePicker from '../../components/FotoMultiplePicker';
import SwitchAvisosTelegram from '../../components/SwitchAvisosTelegram';
import { fotoLocalDeFile, fotosLocalDeUrls, subirFotosLocal, type FotoLocal } from '../../lib/foto-picker';
import { subirImagenBanca } from '../../services/storage-service';
import { puedeEditarBanca } from '../usuarios/acceso-bancas';
import { errorImagenBanca, imagenParaGuardar } from './imagen-banca';
import ComisionAutomaticaSeccion from './ComisionAutomaticaSeccion';
import { comisionCambio, estadoInicialComision, validarComision, type EstadoComisionAuto } from './comision-automatica-form';
import { esChatIdTelegramValido, gruposTelegramConocidos, normalizarChatIdTelegram } from './telegram-banca';
import { esGalpon } from '../../lib/operacion-galpon';
import type { Banca, TipoBanca } from '@shared/types/index.js';

interface TipoOption {
  value: TipoBanca;
  label: string;
  icon: React.ReactNode;
  hint: string;
}

const TIPOS: TipoOption[] = [
  { value: 'banco_nacional',      label: 'Banco Nacional',      icon: <Building2 size={18} />, hint: 'Cuenta bancaria en Venezuela' },
  { value: 'banco_internacional', label: 'Banco Internacional', icon: <Globe size={18} />,     hint: 'Cuenta bancaria en el exterior' },
  { value: 'exchange',            label: 'Exchange',            icon: <Coins size={18} />,     hint: 'Plataforma cripto (Binance, etc.)' },
  { value: 'efectivo',            label: 'Efectivo',            icon: <Wallet size={18} />,    hint: 'Caja física presencial' },
];

interface Props {
  banca?: Banca | null;
  /** Bancas existentes: de ahí salen los grupos de Telegram ya usados, para reutilizarlos. */
  bancas?: Banca[];
  onClose: () => void;
  onGuardado: (modo: 'crear' | 'editar') => void;
}

const BOTON_COLOR = 'relative flex h-10 w-10 items-center justify-center rounded-full border-2 transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2';

/** Selector de color de la banca: 12 colores de la paleta + "Sin color". Botones de 40 px (táctiles); el elegido lleva una marca. */
function SelectorColor({ valor, onCambiar }: { valor: string | null; onCambiar: (c: string | null) => void }) {
  const hexActual = hexDeColorGuardado(valor);
  return (
    <div role="radiogroup" aria-label="Color de la banca">
      <p className="mb-2 text-xs font-medium text-text-secondary">Color <span className="text-text-muted">(opcional)</span></p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          role="radio"
          aria-checked={!hexActual}
          aria-label="Sin color"
          title="Sin color"
          onClick={() => onCambiar(null)}
          className={`${BOTON_COLOR} bg-surface text-text-secondary ${!hexActual ? 'border-text-primary' : 'border-border'}`}
        >
          <Ban size={16} aria-hidden="true" />
        </button>
        {PALETA_BANCAS.map(c => {
          const activo = valor === c.clave;
          return (
            <button
              key={c.clave}
              type="button"
              role="radio"
              aria-checked={activo}
              aria-label={c.nombre}
              title={c.nombre}
              onClick={() => onCambiar(c.clave)}
              style={{ backgroundColor: c.hex }}
              className={`${BOTON_COLOR} text-white ${activo ? 'border-text-primary scale-110' : 'border-transparent'}`}
            >
              {activo && <Check size={18} strokeWidth={3} aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Sube la imagen elegida (comprimida) y devuelve su URL final; { url: null } si no hay imagen; null si la subida falla. */
async function subirImagenElegida(fotos: FotoLocal[]): Promise<{ url: string | null } | null> {
  if (fotos.length === 0) return { url: null };
  const urls = await subirFotosLocal(fotos, subirImagenBanca);
  return urls ? { url: urls[0] ?? null } : null;
}

const OPCION_GENERAL = '';
const OPCION_OTRO = '__otro__';

/** Grupo de Telegram al que se envía el comprobante/aviso de la banca: el general de cajas, uno ya usado u otro por id. */
function SelectorGrupoTelegram(
  { valor, otroTexto, grupos, onValor, onOtroTexto, claseInput, editable }:
  { editable: boolean; valor: string; otroTexto: string; grupos: ReturnType<typeof gruposTelegramConocidos>;
    onValor: (v: string) => void; onOtroTexto: (v: string) => void; claseInput: string }
) {
  return (
    <div>
      <label className="block text-xs font-medium text-text-secondary mb-1">
        Grupo de Telegram del comprobante <span className="text-text-muted">(opcional)</span>
      </label>
      <SelectLegible value={valor} onChange={e => onValor(e.target.value)} className={claseInput} disabled={!editable}>
        <option value={OPCION_GENERAL}>Grupo general de cajas (predeterminado)</option>
        {grupos.map(g => (
          <option key={g.chatId} value={g.chatId}>{g.chatId} — {g.bancas.join(', ')}</option>
        ))}
        <option value={OPCION_OTRO}>Otro grupo (escribir el id)…</option>
      </SelectLegible>
      {valor === OPCION_OTRO && (
        <input
          type="text"
          inputMode="numeric"
          value={otroTexto}
          onChange={e => onOtroTexto(e.target.value)}
          className={`${claseInput} mt-2`}
          placeholder="Ej: -1001234567890"
          aria-label="Id del grupo de Telegram"
          disabled={!editable}
        />
      )}
      <p className="text-xs text-text-muted mt-1">
        Los avisos de esta banca llegan a ese grupo; sin elegir uno van al grupo general de cajas.
        {!editable && ' Solo un superadmin puede cambiar este grupo.'}
      </p>
    </div>
  );
}

function BancaFormModal({ banca, bancas = [], onClose, onGuardado }: Props) {
  const { usuario: currentUser } = useAuth();
  const esSuperadmin = currentUser?.rol === 'superadmin';
  const editando = !!banca;
  const [nombre, setNombre] = useState(banca?.nombre ?? '');
  const [tipo, setTipo] = useState<TipoBanca>(banca?.tipo ?? 'banco_nacional');
  const toast = useToast();
  const [wallet, setWallet] = useState(() => estadoInicialWallet(banca));
  const walletDisponible = cuentasSoportanTipos(banca ? [banca] : bancas);
  const [moneda, setMoneda] = useState(banca?.moneda ?? 'USD');
  const [descripcion, setDescripcion] = useState(banca?.descripcion ?? '');
  const [color, setColor] = useState<string | null>(banca?.color ?? null);
  const [fotos, setFotos] = useState<FotoLocal[]>(() => fotosLocalDeUrls(banca?.imagenUrl ? [banca.imagenUrl] : []));
  useLiberarVistasPrevias(fotos);
  const puedeCambiarImagen = !banca || puedeEditarBanca(banca);
  const grupos = gruposTelegramConocidos(bancas);
  const chatInicial = banca?.telegramChatId ?? '';
  const [grupoSel, setGrupoSel] = useState(grupos.some(g => g.chatId === chatInicial) || chatInicial === '' ? chatInicial : OPCION_OTRO);
  const [grupoOtro, setGrupoOtro] = useState(grupos.some(g => g.chatId === chatInicial) ? '' : chatInicial);
  const [reportesActivos, setReportesActivos] = useState(banca?.telegramReportesActivos !== false);
  const [comision, setComision] = useState<EstadoComisionAuto>(() => estadoInicialComision(banca));
  // La regla solo se edita en cuentas existentes y por quien puede editarlas (el servidor lo vuelve a exigir).
  const veComision = editando && !!banca && puedeEditarBanca(banca);
  // La comisión automática la cambia solo un superadmin (el backend lo exige); el resto la ve en solo lectura.
  const puedeCambiarComision = veComision && esSuperadmin;
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Reemplaza la imagen por la recién elegida si es válida; si no, avisa y deja la actual. */
  const elegirImagen = (files: File[]) => {
    const archivo = files[0];
    const problema = archivo ? errorImagenBanca(archivo) : null;
    setError(problema);
    if (archivo && !problema) setFotos([fotoLocalDeFile(archivo)]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const nombreTrim = nombre.trim();
    if (!nombreTrim) {
      setError('El nombre es obligatorio.');
      return;
    }

    const chatId = esGalpon ? null : normalizarChatIdTelegram(grupoSel === OPCION_OTRO ? grupoOtro : grupoSel);
    if (chatId !== null && !esChatIdTelegramValido(chatId)) {
      setError('El id del grupo de Telegram debe ser numérico (ej. -1001234567890).');
      return;
    }

    const comisionValida = puedeCambiarComision ? validarComision(comision) : null;
    if (comisionValida && !comisionValida.ok) {
      setError(comisionValida.error);
      return;
    }

    const camposWallet = resolverCamposWallet(wallet, { creando: !editando, disponible: walletDisponible });
    if (!camposWallet.ok) {
      setError(camposWallet.error);
      return;
    }

    setGuardando(true);

    // Solo quien puede editar la cuenta cambia su imagen; el servidor lo vuelve a exigir.
    const subida = puedeCambiarImagen ? await subirImagenElegida(fotos) : { url: banca?.imagenUrl ?? null };
    if (!subida) {
      setError('No se pudo subir la imagen. Revisa tu conexión e intenta de nuevo.');
      setGuardando(false);
      return;
    }
    const imagenUrl = imagenParaGuardar(banca?.imagenUrl, subida.url);

    let fallo: string | null;
    if (editando && banca) {
      const r = await actualizarCuentaWallet(banca.id, {
        nombre: nombreTrim,
        tipo,
        descripcion: descripcion.trim(),
        color,
        ...camposWallet.campos,
        ...(imagenUrl !== undefined ? { imagenUrl } : {}),
        ...(!esGalpon ? { telegramChatId: chatId } : {}),
        ...(!esGalpon && esSuperadmin ? { telegramReportesActivos: reportesActivos } : {}),
      });
      fallo = r.ok ? null : r.error;
    } else {
      const r = await crearCuentaWallet({
        nombre: nombreTrim,
        tipo,
        moneda,
        descripcion: descripcion.trim(),
        color,
        ...camposWallet.campos,
        ...(imagenUrl ? { imagenUrl } : {}),
        ...(!esGalpon ? { telegramChatId: chatId } : {}),
        ...(!esGalpon && esSuperadmin && !reportesActivos ? { telegramReportesActivos: false } : {}),
      });
      fallo = r.ok ? null : r.error;
      // Valor inicial = ingreso de apertura por el servidor (mismo camino que "Ajustar saldo"); la cuenta ya existe aunque falle.
      if (r.ok && camposWallet.valorInicial !== null) {
        const apertura = await ajustarSaldoCuenta(r.dato.id, {
          saldoObjetivo: camposWallet.valorInicial, saldoActual: 0, motivo: MOTIVO_VALOR_INICIAL, clientRequestId: crypto.randomUUID(),
        });
        if (!apertura.ok) toast.advertencia(`La cuenta "${nombreTrim}" SÍ se creó, pero SIN saldo inicial: no se pudo registrar el valor inicial (${apertura.error}). Para corregirlo, un superadmin debe abrir la cuenta y usar "Ajustar saldo" (no vuelvas a crearla).`);
      }
    }
    const ok = fallo === null;

    // La regla de comisión va por su propia ruta; solo se envía si cambió.
    if (ok && banca && comisionValida?.ok && comisionCambio(comision, banca)) {
      const errorComision = await guardarComisionAutomatica(banca.id, comisionValida.valor);
      if (errorComision) {
        setGuardando(false);
        setError(`Se guardaron los datos de la cuenta, pero no la comisión automática: ${errorComision}`);
        return;
      }
    }

    setGuardando(false);

    if (ok) {
      onGuardado(editando ? 'editar' : 'crear');
    } else {
      setError(fallo ?? `No se pudo ${editando ? 'actualizar' : 'crear'} la banca. Intenta de nuevo.`);
    }
  };

  const inputClass = "w-full px-3 py-2.5 bg-surface-alt border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 focus:border-transparent";

  return (
    <Modal onClose={onClose} bloqueado={guardando} ariaLabel={editando ? 'Editar banca' : 'Nueva banca'} ancho="max-w-md">
      <div className="flex items-center justify-between p-5 border-b border-border sticky top-0 bg-surface">
        <h2 className="text-lg font-bold text-text-primary">
          {editando ? 'Editar banca' : 'Nueva banca'}
        </h2>
        <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded text-text-muted hover:text-text-primary transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
          <X size={20} />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        {/* Tipo de banca — selector visual */}
        <div>
          <label className="block text-xs font-medium text-text-secondary mb-2">Tipo de banca</label>
          <div className="grid grid-cols-2 gap-2">
            {TIPOS.map(t => {
              const activo = tipo === t.value;
              return (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => setTipo(t.value)}
                  className={`flex flex-col items-start gap-1 p-3 rounded-lg border-2 text-left transition-all ${
                    activo
                      ? 'border-brand-500 bg-brand-50 text-brand-700'
                      : 'border-border text-text-secondary hover:bg-surface-alt'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {t.icon}
                    <span className="text-sm font-medium">{t.label}</span>
                  </div>
                  <span className={`text-xs ${activo ? 'text-brand-600' : 'text-text-muted'}`}>{t.hint}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Nombre */}
        <div>
          <label className="block text-xs font-medium text-text-secondary mb-1">Nombre</label>
          <input
            type="text"
            required
            maxLength={MAX_NOMBRE_CUENTA}
            value={nombre}
            onChange={e => setNombre(e.target.value)}
            className={inputClass}
            placeholder="Ej: BNC USD, Binance USDT, Caja chica"
          />
        </div>

        {/* Moneda — solo al crear */}
        <div>
          <label className="block text-xs font-medium text-text-secondary mb-1">
            Moneda {editando && <span className="text-text-muted">(no editable)</span>}
          </label>
          <SelectLegible
            value={moneda}
            onChange={e => setMoneda(e.target.value)}
            disabled={editando}
            className={`${inputClass} ${editando ? 'opacity-60 cursor-not-allowed' : ''}`}
          >
            <option value="USD">USD — Dólares estadounidenses</option>
            <option value="VES">VES — Bolívares</option>
          </SelectLegible>
          {editando && (
            <p className="text-xs text-text-muted mt-1">
              Cambiar la moneda rompería el histórico de movimientos.
            </p>
          )}
        </div>

        <BancaWalletCampos
          estado={wallet}
          onCambiar={setWallet}
          claseInput={inputClass}
          moneda={banca?.moneda ?? moneda}
          creando={!editando}
          permitirValorInicial={esSuperadmin}
          disponible={walletDisponible}
        />

        {puedeCambiarImagen && (
          <div>
            <FotoMultiplePicker
              fotos={fotos}
              max={1}
              label="Imagen (opcional)"
              onAgregar={elegirImagen}
              onQuitar={() => setFotos([])}
            />
            <p className="text-xs text-text-muted mt-1">Logo del banco o foto de la caja. Aparece al elegir la cuenta. JPG, PNG o WEBP.</p>
          </div>
        )}

        <SelectorColor valor={color} onCambiar={setColor} />

        {!esGalpon && (
          <SelectorGrupoTelegram
            editable={esSuperadmin}
            valor={grupoSel}
            otroTexto={grupoOtro}
            grupos={grupos}
            onValor={setGrupoSel}
            onOtroTexto={setGrupoOtro}
            claseInput={inputClass}
          />
        )}

        {!esGalpon && esSuperadmin && (
          <SwitchAvisosTelegram
            id="banca-avisos-telegram"
            checked={reportesActivos}
            onChange={setReportesActivos}
            ayuda={"Apagado: los movimientos de esta cuenta no se avisan a Telegram (ni al grupo de cajas ni al grupo de la cuenta). Solo lo ve el superadmin."}
          />
        )}

        {veComision && (
          <ComisionAutomaticaSeccion
            estado={comision}
            onCambiar={setComision}
            moneda={banca?.moneda ?? moneda}
            claseInput={inputClass}
            soloLectura={!puedeCambiarComision}
          />
        )}

        {/* Descripción */}
        <div>
          <label className="block text-xs font-medium text-text-secondary mb-1">
            Descripción <span className="text-text-muted">(opcional)</span>
          </label>
          <textarea
            maxLength={200}
            rows={2}
            value={descripcion}
            onChange={e => setDescripcion(e.target.value)}
            className={`${inputClass} resize-none`}
            placeholder="Ej: Cuenta operativa principal"
          />
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-lg p-3">
            <p className="text-red-600 text-sm">{error}</p>
          </div>
        )}

        <div className="flex gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 border border-border rounded-lg text-sm font-medium text-text-secondary hover:bg-surface-hover transition-colors"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={guardando}
            className="flex-1 py-2.5 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-700 transition-colors disabled:opacity-50"
          >
            {guardando ? 'Guardando...' : editando ? 'Guardar cambios' : 'Crear banca'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default BancaFormModal;
