# Galpones con administración propia

El panel del dueño aparece en **Inventario → Almacenes** al configurar la administración central. El botón habitual de nuevo almacén sigue creando almacenes de la operación actual. El botón del panel nuevo toma un destino aislado preparado y arranca su operación desde cero. Los nombres de galpón son únicos sin distinguir mayúsculas. Reintentar con el mismo nombre continúa la reserva anterior.

## Preparar un destino

1. Crear un proyecto Supabase vacío y un origen web HTTPS exclusivo para el galpón. Usar la misma versión de código que la operación principal. La web y la API del destino comparten el mismo origen para guardar la sesión de archivos en una cookie protegida.
2. Instalar la estructura de la versión a desplegar, incluidas sus funciones, secuencias y restricciones. Utilizar un volcado **solo de esquema** de un ambiente verificado. Revisar que las definiciones estén libres de credenciales, URLs o valores operativos de Pronoia. Crear los buckets pertinentes desde cero y mantenerlos privados. Ejecutar [migration_galpon_instancia.sql](migration_galpon_instancia.sql) en el destino vacío, con permisos de administración de esquema. Revisar los permisos de Storage y conservar el acceso al servicio que atiende la API.
3. Construir el frontend con `VITE_GALPON_INSTANCIA=1`. Construir el backend con `npm run build` y arrancarlo con `npm start`. Si Express sirve ambos, indicar la ubicación absoluta del `dist` del frontend en `GALPON_FRONTEND_DIR`. El proxy de entrada termina TLS y conserva el origen público. `/health` debe responder desde Express.
4. Configurar `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `JWT_SECRET` y `PORTAL_JWT_SECRET` propios del destino, así como `CORS_ORIGINS` y `GALPON_WEB_ORIGEN` con el origen HTTPS exacto. Crear un UUID distinto para `GALPON_INSTANCIA_ID` y una clave aleatoria de al menos 32 bytes para `GALPON_INSTANCIA_CLAVE`. La clave del enlace entre servidores es independiente de las claves de sesión. Las integraciones se configuran en el destino con sus propios destinos de envío.

## Activar la administración central

Ejecutar [migration_galpones_administrados.sql](migration_galpones_administrados.sql) en la operación principal. Configurar `GALPONES_DUENIO_ID` con el UUID del superadmin dueño. En el secreto de entorno `GALPONES_DESTINOS` registrar una lista JSON con `id`, `web`, `api` y `clave` por cada destino. `web` y `api` son el mismo origen HTTPS. `id` y `clave` coinciden con los del servidor que atiende ese destino. La operación principal conserva únicamente esa clave de enlace por destino. Cuando se agoten los destinos disponibles, se agrega otro por el procedimiento anterior.

El dueño genera una entrada de un solo uso al pulsar «Entrar como dueño». El código vence en un minuto y se canjea únicamente en el destino seleccionado. Los gerentes entran en el origen del galpón con su correo y contraseña inicial. Al retirarlos, la cuenta queda inactiva en ese galpón y su historial conserva el identificador del autor.

## Verificación del piloto

- Crear dos destinos vacíos con datos sintéticos y confirmar que los galpones normales de la operación principal se comportan como antes.
- Asignar un gerente a cada destino. Probar que cada token funciona solo con su propia API, que un enlace de dueño no se puede reutilizar y que la revocación rechaza una petición con un token previamente emitido.
- Registrar producto, pesaje, compra, cobro y egreso en cada destino. Verificar totales independientes, adjuntos privados, reportes, portal, notificaciones y colas offline. Abrir los enlaces de adjuntos desde una sesión del otro destino y sin sesión.
- Revisar que la operación principal y sus integraciones siguen usando el mismo esquema, dominio y credenciales anteriores. Mantener fuera a usuarios reales hasta completar el piloto.

El envío a Telegram de los movimientos de cualquier tipo de los galpones administrados está pendiente. Mantener sus avisos desactivados hasta que exista el grupo separado y se pueda verificar su destino.
