# Supabase para Moments

La migración inicial crea los álbumes, los metadatos de fotos y el bucket privado `album-originals`. Las fechas de cierre se guardan en UTC y el plazo de descarga termina exactamente 30 días después del cierre a invitados.

El editor actual usa IndexedDB. El acceso de invitados, las cargas, la descarga ZIP y el borrado programado requieren el backend. La fecha de retención por sí sola no elimina archivos.

## Configuración

- `SUPABASE_URL`: URL HTTPS del proyecto.
- `SUPABASE_PUBLISHABLE_KEY`: clave pública para el cliente.
- El backend necesitará sus propias credenciales privadas en su gestor de secretos.

Aplica `migrations/202612030001_album_storage.sql` una sola vez desde SQL Editor en el proyecto de prueba o mediante Supabase CLI con acceso administrativo.

## Prueba de álbum compartido

1. Ejecuta `migrations/202612030002_shared_albums.sql` una vez en SQL Editor, después de la migración inicial.
2. En **Authentication → Sign In / Providers**, habilita **Anonymous Sign-Ins**. El navegador obtiene una sesión de invitado sin pedirle datos a la persona. Las cuentas anónimas no pueden crear álbumes de organizador.
3. En **Organizador**, abre un álbum vigente y usa **Generar enlace para invitados**. Abre el mismo enlace en dos celulares. Sube una foto desde el primero y pulsa **Ver álbum** en el segundo para actualizar. Comprueba que **Eliminar foto** aparece solo en el primero.

El permiso de eliminación pertenece a la sesión original del navegador. Si se borran sus datos o se usa otro navegador, ese dispositivo ya no reconoce al autor. Los binarios se sirven desde el bucket privado mediante solicitudes autenticadas. El plazo del organizador se conserva durante 30 días tras el cierre de invitados. La descarga ZIP y la purga automática se implementarán por separado.

Antes de un evento real, habilita protección contra abuso para Auth anónima y valida la capacidad de almacenamiento y transferencia con el tamaño previsto del evento.
