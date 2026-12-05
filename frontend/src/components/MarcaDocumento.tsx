import { nombreOperacion, operacionGalpon } from '../lib/operacion-galpon';

export default function MarcaDocumento() {
  return operacionGalpon?.alcoven
    ? <span className="font-bold tracking-wide text-[#2449c5]">{nombreOperacion}</span>
    : <img src="/pronoia-icon.png" alt={nombreOperacion} className="w-14 h-14" />;
}
