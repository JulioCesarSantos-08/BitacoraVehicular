# Fotos, tarjeta y respaldos

Actualización preparada sobre main 55adb61. No crea cuentas, no cambia reglas de Firebase y no migra los registros. La app actual guarda sus datos en Realtime Database, en visionfundPersonal; las reglas de Firestore no controlan esta base.

## Lo que incluye

- Inicio con cuadros y captura; historial separado. Se corrigieron elementos ausentes del HTML que detenían el arranque del JavaScript en la versión publicada en GitHub.
- Fotos de cámara o galería, comprimidas en el teléfono y con marca de fecha de registro (zona America/Mexico_City) y estado seleccionado. No solicita GPS, no guarda coordenadas y elimina los metadatos originales al generar el JPG. Una foto histórica no demuestra una fecha de captura actual.
- Fotos y referencias sincronizadas entre dispositivos en visionfundCompanion/photos. Ninguna foto ni número de tarjeta se agrega al repositorio.
- Teléfono de combustible, opción 1, WhatsApp de Claudia y copia de tarjeta/vencimiento. La tarjeta se introduce en el teléfono y se cifra con AES-GCM y una clave derivada con PBKDF2. No incluye el número que se recibió en el chat. La clave se pide para copiar cada dato; no hay recuperación de clave. El portapapeles queda bajo control del sistema. El vencimiento se copia sin separadores para el teclado telefónico; algunos teléfonos no permiten pegar durante llamadas. No se envían tonos automáticamente.
- Aviso de foto el día 10 de cada mes, detección de foto guardada ese mes, archivo de calendario mensual. El usuario importa el archivo y confirma el recordatorio en su calendario. La app no instala notificaciones push ni manda WhatsApp por sí sola. Compartir foto abre el selector del teléfono; abrir WhatsApp prepara texto y requiere adjuntar/enviar la foto.
- Facturas con lectura por IA bajo petición y revisión del texto. Al usarlo se llena el formulario de mantenimiento; costo y kilometraje se confirman manualmente. Al guardar el servicio se vincula la factura. Una foto puede guardarse aunque la IA esté pendiente.
- Respaldo del servidor cada diez días: copia registros existentes y referencias de fotos, nunca inventa kilometraje ni toma una foto. No duplica el contenido binario de Cloudinary: conserva su enlace. El servicio diario revisa el intervalo y no sobrescribe la copia ya creada. Si la ejecución falla, reintenta al día siguiente; no hay garantía de una hora exacta.

## Activar en Vercel

El código está preparado; las integraciones no estarán activas hasta configurar y desplegar.

1. En el proyecto Vercel conectado a este repositorio, añade variables de entorno para Production. No agregues claves al código ni a GitHub.
2. Para Cloudinary firmado: CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET. La firma se genera en servidor. Alternativamente se puede configurar cloud name y un preset unsigned en la app, restringido en Cloudinary a imágenes y un límite de tamaño. Las imágenes de esta implementación son de tipo upload, accesibles mediante su enlace; la firma protege la subida, no hace privadas las imágenes. Los metadatos siguen las reglas actuales de Realtime Database.
3. APP_ACCESS_KEY: genera una clave aleatoria larga. En cada teléfono, Fotos y asistencia → Configurar fotos e IA → Clave de acceso a funciones de servidor. Es un acceso personal a estas funciones, sin cuenta ni login; no la compartas con terceros. No se guarda la clave de Cloudinary ni de IA en el navegador.
4. IA opcional: OPENAI_API_KEY con saldo y, si se desea, OPENAI_VISION_MODEL (predeterminado gpt-4.1-mini). Al tocar Leer factura se envía esa foto al proveedor de IA. Las respuestas se solicitan con store:false. Configura el límite de gasto del proveedor.
5. Respaldos: CRON_SECRET (otra clave aleatoria larga) y BACKUP_START_DATE (AAAA-MM-DD). El primer respaldo se crea a partir de esa fecha y los siguientes a intervalos de diez días. Vercel revisa diariamente a las 13:00 UTC. El endpoint rechaza llamadas sin el secreto. No usa el calendario del cliente para ejecutar respaldos.
6. FIREBASE_DATABASE_URL es opcional si se usa la base actual. Para ejecutar con permisos administrativos configura FIREBASE_SERVICE_ACCOUNT con el JSON de una cuenta de servicio que tenga los permisos necesarios sobre esa base, únicamente en Vercel. Si no se configura, se usan las reglas públicas actuales. Si esas reglas no permiten visionfundCompanion, será necesaria la cuenta de servicio para los respaldos y una solución de acceso para las fotos; este código no modifica reglas. La consulta y el guardado de fotos del cliente necesitan lectura/escritura en visionfundCompanion/photos y lectura en backups/snapshots según esas mismas reglas.
7. Vuelve a desplegar. Comprueba en Vercel que aparece el cron /api/backup y ejecuta una prueba desde su panel. En Fotos y asistencia debe aparecer la copia con fecha. Guarda una foto de prueba y comprueba que aparece desde otro equipo. Luego prueba una factura y revisa la sugerencia antes de guardar un servicio.

Los respaldos se guardan en visionfundCompanion/snapshots y su índice en visionfundCompanion/backups. No se borran automáticamente. Descargar una copia entrega el JSON compatible con Importar respaldo para gasolina/servicios y un JSON adicional con las referencias de fotos. La importación de fotos no está automatizada. Si se borran imágenes en Cloudinary, sus referencias dejan de funcionar.

La cámara, el portapapeles y Web Crypto necesitan HTTPS o localhost. Live Server permite probar la parte estática; /api/media y /api/backup requieren Vercel o un entorno que ejecute sus funciones. La memoria del navegador puede borrarse al limpiar datos del sitio: esto afecta la tarjeta local y la configuración, no las fotos guardadas ni la bitácora compartida.

## Validación

node --test tests/backup.test.js
node --check js/app.js
node --check js/companion.js
node --check api/media.js
node --check api/backup.js

Se verificó en navegador el inicio, la consulta real de los registros existentes y el acceso al formulario de servicio y al selector de facturas. No se crearon cargas ni servicios de prueba en producción. Falta la prueba real de subida Cloudinary, lectura IA, ejecución cron y uso en un teléfono físico, porque no se proporcionaron credenciales ni despliegue.

Referencias: https://cloudinary.com/documentation/upload_images · https://developers.openai.com/api/reference/resources/responses/methods/create · https://vercel.com/docs/cron-jobs
