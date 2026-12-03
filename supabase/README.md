# Supabase para Moments

La migración inicial crea los álbumes, los metadatos de fotos y el bucket privado `album-originals`. Las fechas de cierre se guardan en UTC y el plazo de descarga termina exactamente 30 días después del cierre a invitados.

El editor actual usa IndexedDB. El acceso de invitados, las cargas, la descarga ZIP y el borrado programado requieren el backend. La fecha de retención por sí sola no elimina archivos.

## Configuración

- `SUPABASE_URL`: URL HTTPS del proyecto.
- `SUPABASE_PUBLISHABLE_KEY`: clave pública para el cliente.
- El backend necesitará sus propias credenciales privadas en su gestor de secretos.

Aplica `migrations/202612030001_album_storage.sql` una sola vez desde SQL Editor en el proyecto de prueba o mediante Supabase CLI con acceso administrativo.
