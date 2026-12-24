# Configuración de persistencia y despliegue

Este procedimiento debe ejecutarse primero en una copia sintética. Ninguno de
los pasos se ejecutó durante esta intervención. Las pestañas `Respuestas`,
`Base Manual` y `Consolidado`, su fórmula y los PDF de Drive no se modifican.

## 1. Preparar OAuth de Google

1. En Google Cloud Console, crear o seleccionar un proyecto y configurar la
   pantalla de consentimiento OAuth para uso interno o para los usuarios de
   prueba necesarios.
2. Crear un **ID de cliente OAuth > Aplicación web**. No se necesita secreto de
   cliente porque Google Identity Services entrega un ID token firmado.
3. Registrar como orígenes JavaScript autorizados:
   `http://localhost:3000` y el dominio HTTPS definitivo de Vercel.
4. Conservar el Client ID `….apps.googleusercontent.com`. Se usará tanto en
   `VITE_GOOGLE_CLIENT_ID` como en `GOOGLE_OAUTH_CLIENT_ID`.

La autorización efectiva no depende del navegador: `/api/cv` verifica firma,
emisor, audiencia, vencimiento, `email_verified` y pertenencia exacta a
`ALLOWED_GOOGLE_EMAILS` antes de aceptar cualquier escritura.

## 2. Crear el Apps Script vinculado

1. Abrir **Extensiones > Apps Script** desde una copia de la planilla.
2. Copiar los archivos de `apps-script/` manteniendo sus nombres y reemplazar el
   manifiesto por `appsscript.json`.
3. En **Configuración del proyecto > Propiedades del script**, agregar:

   - `CV_HMAC_SECRET`: secreto aleatorio de al menos 32 bytes. Debe coincidir
     exactamente con `APPS_SCRIPT_HMAC_SECRET` en Vercel; nunca se coloca en el
     frontend.
   - `CV_FORM_ID`: ID del formulario que se verificará.

4. Para localizar la pregunta sin modificar el formulario, ejecutar desde el
   editor `inspectConfiguredFormItems()` y revisar el resultado. Luego agregar
   `CV_FORM_CATEGORY_ITEM_ID` con el ID numérico de la pregunta de categoría. La
   sincronización admite solamente una pregunta de tipo lista desplegable u
   opción múltiple y conserva todas las demás preguntas.
5. Implementar como **Aplicación web**, ejecutar como el propietario y permitir
   acceso de red a cualquiera. Esta URL no otorga permisos: `doPost` rechaza
   todo lo que no lleve HMAC válido, timestamp dentro de cinco minutos y nonce
   no reutilizado. Copiar la URL `/exec` únicamente a variables server-side.

No publicar `Identidades`, `Ediciones`, `Categorias`, `Documentos`,
`OrdenAntecedentes` ni `Operaciones` como CSV.

`Ediciones` usa el siguiente esquema, creado automáticamente por la migración:

```text
event_uuid, entry_uuid, title, category_uuid, category_name, date_value,
date_precision, entry_status, version, actor, idempotency_key, created_at
```

`entry_status` admite únicamente `ACTIVO` o `ARCHIVADO`. La ausencia de un
evento se interpreta como `ACTIVO`, de modo que la incorporación del archivo
lógico no exige reescribir antecedentes existentes. Archivar agrega una nueva
instantánea al ledger: no elimina la fila original ni ningún PDF de Drive.

`Documentos` usa el siguiente esquema:

```text
document_uuid, entry_uuid, document_type, source_url, active, created_at,
updated_at
```

`document_type` distingue `COMPROBANTE` y `ANALITICO`; cada fila recibe un UUID
v4 propio y permanente. `OrdenAntecedentes` es append-only y guarda una
instantánea versionada por categoría:

```text
event_uuid, category_uuid, order_json, version, actor, idempotency_key,
created_at
```

`order_json` contiene exclusivamente UUID de `Documentos`. El modo ACADÉMICO
ordena primero las categorías según `Categorias.academic_order`, luego respeta
esta secuencia y usa fecha descendente sólo para PDF nuevos que aún no aparecen
en la instantánea guardada.

## 3. Ensayar la migración con datos sintéticos

Ejecutar en este orden desde el editor de Apps Script:

1. `previewUuidMigration()` — debe devolver los conteos previstos y cero
   duplicados. Si informa `DUPLICATE_SOURCE_IDENTITIES`, detenerse: el proceso
   nunca desambigua por índice de fila.
2. `createMigrationBackup()` — crea una copia completa en Drive y devuelve
   `backupId` y un `confirmationToken` de un solo uso. Verificar manualmente que
   la copia abre y conserva todas las pestañas y fórmulas.
3. `executeUuidMigration('confirmationToken')` — crea las pestañas internas,
   asigna UUID v4 a cada huella original, UUID v4 distintos a cada comprobante
   y analítico, y carga el catálogo en orden académico. No escribe UUID ni
   ediciones en las pestañas originales.
4. Volver a ejecutar `previewUuidMigration()` — `toCreate` debe ser `0`.
5. Ejecutar `installMaintenanceTriggers()` — instala un trigger al enviar el
   formulario y otro horario de respaldo. Ambos escanean huellas nuevas; no
   usan números de fila como identidad.
6. Revisar visualmente `Categorias`. Solo entonces ejecutar
   `syncCategoriesWithForm()`. Confirmar que cambió únicamente la lista de
   opciones de la pregunta configurada.

Si se creó una copia de ensayo con una versión anterior del script, descartarla
y repetir la migración sobre una copia nueva. No adaptar manualmente una pestaña
`Ediciones` real: la cabecera completa, incluido `entry_status`, debe ser creada
y validada por el script actual.

La huella SHA-256 se usa solo para vincular la fuente inmutable con su UUID. Las
ediciones posteriores viven como eventos append-only en `Ediciones`; por eso no
alteran la huella ni `Consolidado`.

### Actualización incremental de una instalación ya migrada

No se vuelve a ejecutar `executeUuidMigration`. Copiar únicamente las versiones
actuales de `Config.gs`, `Code.gs` y `Migration.gs` al proyecto vinculado y,
antes de publicar una nueva versión del Web App, ejecutar manualmente
`synchronizeNewAntecedentUuids()` sobre una copia de la planilla. La función:

- crea `Documentos` y `OrdenAntecedentes` con cabeceras verificadas;
- asigna UUID a comprobantes y analíticos existentes sin tocar sus archivos;
- conserva los UUID de documentos ya registrados;
- deja `OrdenAntecedentes` vacío hasta el primer movimiento o restablecimiento.

Revisar que `documentsCreated` coincida con la cantidad de enlaces PDF vigentes.
Después repetir el ensayo funcional y recién entonces crear una nueva versión
del despliegue. Guardar los archivos en el editor no actualiza el `/exec` activo.

## 4. Configurar local sin Vercel CLI

Copiar `.env.example` a `.env.local` y completar:

```dotenv
VITE_GOOGLE_CLIENT_ID=CLIENT_ID
GOOGLE_OAUTH_CLIENT_ID=CLIENT_ID
ALLOWED_GOOGLE_EMAILS=cuenta1@example.com,cuenta2@example.com
APP_ALLOWED_ORIGINS=http://localhost:3000
APPS_SCRIPT_WEB_APP_URL=https://script.google.com/macros/s/DEPLOYMENT_ID/exec
APPS_SCRIPT_HMAC_SECRET=EL_MISMO_SECRETO_DEL_SCRIPT
```

Ejecutar `npm run dev`. Vite atiende `/api/proxy` y `/api/cv` con los mismos
nucleos usados en producción; los secretos permanecen en el proceso Node y
solo las variables prefijadas `VITE_` llegan al bundle.

El `bootstrap.read` también entrega la proyección de lectura de `Consolidado`.
De este modo, antecedentes, UUID, ediciones y categorías siempre proceden de
la misma planilla configurada en Apps Script. El CSV público anterior queda
solo como compatibilidad temporal con despliegues del script que todavía no
incluyan `sourceEntries`.

Después de cambiar `.env.local` es obligatorio detener y volver a iniciar
`npm run dev`: Vite carga las variables server-side al arrancar. Si se cambia
algún archivo de `apps-script/`, hay que crear una nueva versión del despliegue
Web App; guardar el editor no actualiza una versión ya desplegada.

Pruebas manuales mínimas sobre la copia:

1. Abrir Administración: el bootstrap debe indicar persistencia disponible.
2. Probar una cuenta no permitida: debe recibir `403 EMAIL_NOT_ALLOWED`.
3. Probar una cuenta permitida y editar un antecedente: debe agregarse una fila
   a `Ediciones` y persistir al recargar.
4. Repetir exactamente el mismo comando/idempotency key: no debe agregarse otra
   fila.
5. Crear y reordenar una categoría: debe persistir entre dos navegadores y la
   pregunta configurada del formulario debe conservar el resto de su contenido.
6. Verificar nuevamente descarga, exclusión, reintento y unión de PDF.
7. Archivar un antecedente con PDF: debe desaparecer de la unificación y del PDF
   final, pero seguir visible en Administración > Archivados y conservar el
   documento original de Drive.
8. Restaurarlo: debe volver a la unificación con el mismo UUID y una versión
   incrementada. Repetir en otro navegador para verificar persistencia.
9. En una categoría con dos o más PDF, usar una flecha. Debe agregarse una fila
   a `OrdenAntecedentes`, mostrarse la confirmación discreta y conservarse el
   orden al recargar y en otro navegador.
10. En Formación de Grado/Posgrado, comprobar que título y analítico tengan UUID
    distintos en `Documentos` y que ambos mantengan su posición relativa.
11. Incorporar un antecedente, ejecutar la sincronización y actualizar la app:
    el nuevo PDF debe aparecer después del tramo personalizado sin alterar las
    posiciones guardadas. **RESTABLECER** debe reconstruir la secuencia
    cronológica de cada categoría seleccionada.

## 5. Variables de Vercel

Configurar para Preview y Production, sin prefijo `VITE_` salvo el Client ID
público:

| Variable | Valor |
|---|---|
| `VITE_GOOGLE_CLIENT_ID` | Client ID público |
| `GOOGLE_OAUTH_CLIENT_ID` | El mismo Client ID, validado en servidor |
| `ALLOWED_GOOGLE_EMAILS` | Lista explícita separada por comas |
| `APP_ALLOWED_ORIGINS` | Dominios HTTPS exactos, separados por comas |
| `APPS_SCRIPT_WEB_APP_URL` | URL `/exec`, solo servidor |
| `APPS_SCRIPT_HMAC_SECRET` | Secreto compartido, solo servidor |

Después de configurar, desplegar primero a Preview, añadir su origen al cliente
OAuth y a `APP_ALLOWED_ORIGINS`, repetir la matriz manual y recién entonces
promover a producción. Comprobar con una búsqueda en `dist/` que no aparecen la
URL de Apps Script, el secreto ni la lista de correos.

## 6. Corte y reversión

- Antes del corte real, repetir el preview y el respaldo, registrar el
  `backupId`, conservar la URL del despliegue anterior y limitar inicialmente
  `ALLOWED_GOOGLE_EMAILS` a una cuenta administradora.
- Para detener escrituras sin tocar datos, retirar o rotar
  `APPS_SCRIPT_HMAC_SECRET` en Vercel. La lectura del CSV, el proxy y la unión de
  PDF siguen funcionando.
- Las nuevas pestañas son aditivas. Como los orígenes no se reescriben, el
  rollback normal consiste en volver al despliegue anterior. La copia de Drive
  queda como recuperación de emergencia, no debe restaurarse automáticamente.
- Si `CV_FORM_SYNC_PENDING` queda en `true`, corregir la configuración y ejecutar
  manualmente `syncCategoriesWithForm()`; no recrear preguntas del formulario.
