import logoAlcoven from '../assets/logo-alcoven.png';
import { nombreOperacion, operacionGalpon } from '../lib/operacion-galpon';

export default function MarcaDocumento() {
  return operacionGalpon?.alcoven
    ? <img src={logoAlcoven} alt={nombreOperacion} className="h-14 w-auto rounded" />
    : <img src="/pronoia-icon.png" alt={nombreOperacion} className="w-14 h-14" />;
}
