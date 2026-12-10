import ImagenDeOperacion from '../../components/ImagenDeOperacion';
import { Coins, CreditCard, HandCoins, House, Landmark, Network, PiggyBank, ScrollText, ShieldCheck, Wallet, type LucideIcon } from 'lucide-react';
import type { GrupoWallet } from '@shared/types/index.js';
import type { TipoWallet } from '../../../../shared/types/banca-wallet.js';
import { defGrupo } from './wallet-grupos';
import type { ColorCuenta } from './wallet-cuentas-logica';

const ICONO_POR_TIPO: Record<TipoWallet, LucideIcon> = {
  cuenta_general: Wallet,
  efectivo: Coins,
  cuenta_corriente: Landmark,
  tarjeta_credito: CreditCard,
  cuenta_ahorros: PiggyBank,
  bono: ScrollText,
  seguro: ShieldCheck,
  inversion: Network,
  prestamo: HandCoins,
  hipoteca: House,
};

const ICONO_POR_GRUPO: Record<GrupoWallet, LucideIcon> = {
  efectivo: Coins, corriente: Landmark, ahorros: PiggyBank, inversiones: Network, general: Wallet,
};

interface Props {
  /** Tipo de cuenta (10 tipos): manda sobre el grupo. */
  tipoWallet?: TipoWallet | null;
  grupo: GrupoWallet;
  imagenUrl?: string | null;
  tamano?: number;
  colorPropio?: ColorCuenta;
}

/** Cuadrado de color con el ícono del tipo de cuenta (o, sin tipo, el de su grupo), o su imagen. Decorativo: el nombre va en texto. */
function IconoTipoCuenta({ tipoWallet, grupo, imagenUrl, tamano = 56, colorPropio }: Props) {
  const def = defGrupo(grupo);
  const fondo = colorPropio?.color ?? def.color;
  const oscuro = colorPropio ? colorPropio.textoOscuro : def.textoOscuro;
  const Icono = tipoWallet ? ICONO_POR_TIPO[tipoWallet] : ICONO_POR_GRUPO[grupo];
  return (
    <span
      aria-hidden="true"
      className="flex shrink-0 items-center justify-center overflow-hidden rounded-xl"
      style={{ width: tamano, height: tamano, backgroundColor: fondo, color: oscuro ? '#1F1F1F' : '#FFFFFF' }}
    >
      {imagenUrl
        ? <ImagenDeOperacion src={imagenUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
        : <Icono size={Math.round(tamano * 0.5)} strokeWidth={2} />}
    </span>
  );
}

export default IconoTipoCuenta;
