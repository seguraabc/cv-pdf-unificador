# Backend de persistencia (Google Apps Script)

Este directorio es la copia versionada del script vinculado a la planilla. No se
ejecuta durante el build y no contiene secretos. La configuración y el orden
seguro de migración están en `docs/CONFIGURACION_PERSISTENCIA.md`.

El Web App acepta únicamente sobres HMAC emitidos por `/api/cv`. La migración
crea `Identidades`, `Ediciones` y `Categorias`; no reescribe `Consolidado`,
`Respuestas`, `Base Manual`, su fórmula ni archivos de Drive. `Ediciones`
conserva también `entry_status` (`ACTIVO`/`ARCHIVADO`) como parte de la misma
instantánea versionada que el nombre, la categoría y la fecha.
