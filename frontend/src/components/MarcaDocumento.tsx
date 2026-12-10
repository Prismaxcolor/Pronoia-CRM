import logoAlcoven from '../assets/logo-alcoven-fondo-claro.png';
import { nombreOperacion, operacionGalpon } from '../lib/operacion-galpon';

export default function MarcaDocumento() {
  return operacionGalpon?.alcoven
    ? <img src={logoAlcoven} alt={nombreOperacion} className="h-14 w-auto" />
    : <img src="/pronoia-icon.png" alt={nombreOperacion} className="w-14 h-14" />;
}
