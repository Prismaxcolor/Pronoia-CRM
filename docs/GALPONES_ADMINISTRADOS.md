# Galpones con administración propia

## Integración en una base compartida

El diseño para la misma URL mantiene el esquema `public` para el principal. Las migraciones `migration_galpones_base_compartida_control.sql`, `migration_galpones_base_compartida_acceso.sql` y `migration_galpones_base_compartida_gerentes.sql` definen membresías, verificación de ámbito en PostgREST y credenciales exclusivas de gerente. El ensayo conecta la comprobación en una instancia local de PostgREST y registra los esquemas de prueba. El SQL por sí solo no conecta la comprobación de producción.

En el ensayo, cada esquema y su rol PostgreSQL se llaman `galpon_` más el UUID del galpón sin guiones. El rol es `NOLOGIN`, `NOINHERIT` y `NOBYPASSRLS`. Solo `authenticator` puede cambiar a ese rol. El rol recibe permiso de lectura sobre `productos`, `tipos_material` y `producto_lotes` en su propio esquema. Se revoca el acceso directo al esquema para `public`, `anon`, `authenticated` y `service_role`, y se revoca cualquier ejecución implícita de funciones copiadas. Si el hook falta, la consulta del catálogo se rechaza en la base.

La sesión de ensayo se crea con `POST /api/galpones-compartidos/:id/sesion` desde la cuenta principal del dueño. El dueño asigna y retira gerentes mediante `POST /api/galpones-compartidos/:id/gerentes` y `POST /api/galpones-compartidos/:id/gerentes/:gerente/retirar`. El gerente inicia sesión en `POST /api/galpones-compartidos/:id/login`. La autenticación principal rechaza la cuenta exclusiva.

Con el token de galpón, las rutas que se prueban son `GET /api/galpones-compartidos/:id/productos`, `POST /api/galpones-compartidos/:id/comprobantes` y `GET /api/galpones-compartidos/:id/comprobantes/:nombre`. El bucket debe ser privado y tiene el mismo nombre que el esquema. El token se presenta como Bearer también para descargar la imagen. La API comprueba la membresía vigente en cada petición. El panel operativo, la conexión al inicio habitual y el resto de módulos están pendientes de integración.

La sesión también permite consultar y crear catálogos, almacenes, bancas, categorías, movimientos, pesajes y facturas de compra a través de sus rutas habituales. Instala `migration_galpones_base_compartida_actores.sql` en el piloto después del registro de control. El canje y el inicio del gerente crean una referencia local para las claves de auditoría del esquema. Las solicitudes usan el rol restringido del galpón y los comprobantes de Wallet aceptan la ruta privada de ese ámbito. Los avisos de Telegram y el modo offline de la sesión de galpón están desactivados en esta fase.

`GET /api/galpones-compartidos` devuelve al dueño los nombres, estados y gerentes activos del registro. En el piloto se habilita la consulta con `migration_galpones_base_compartida_panel.sql`, después de instalar el registro de control. La consulta exige la sesión principal de Jesús y la designación de dueño registrada en la base.

Después de preparar cada esquema de prueba, ejecuta `psql -v galpon=<UUID> -f docs/sql/verificar_esquema_galpon.sql`. La consulta de solo lectura comprueba los permisos del rol, las dependencias entre esquemas y que las funciones del galpón se ejecuten con los privilegios de la sesión. También revisa el acceso del rol a funciones privilegiadas de otras operaciones. Completa esta comprobación con pruebas HTTP de lectura, escritura y revocación.

## Diseño histórico con instancias independientes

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
