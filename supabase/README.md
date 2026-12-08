# Supabase para Moments

La migración inicial crea los álbumes, los metadatos de fotos y el bucket privado `album-originals`. Las fechas de cierre se guardan en UTC y el plazo de descarga termina exactamente 30 días después del cierre a invitados.

La prueba local usa IndexedDB. El álbum compartido utiliza Supabase y requiere la segunda migración. La fecha de retención por sí sola no elimina archivos.

## Configuración

- `SUPABASE_URL`: URL HTTPS del proyecto.
- `SUPABASE_PUBLISHABLE_KEY`: clave pública para el cliente.
- El backend necesitará sus propias credenciales privadas en su gestor de secretos.

Aplica `migrations/202612030001_album_storage.sql` una sola vez desde SQL Editor en el proyecto de prueba o mediante Supabase CLI con acceso administrativo.

## Prueba de álbum compartido

1. Ejecuta `migrations/202612030002_shared_albums.sql` una vez en SQL Editor, después de la migración inicial.
2. En **Authentication → Sign In / Providers**, habilita **Anonymous Sign-Ins**. El navegador obtiene una sesión de invitado sin pedirle datos a la persona. Las cuentas anónimas no pueden crear álbumes de organizador.
3. En **Organizador**, abre un álbum vigente y usa **Generar enlace para invitados**. Abre el mismo enlace en dos celulares. Sube una foto desde el primero y pulsa **Ver álbum** en el segundo para actualizar. Comprueba que **Eliminar foto** aparece solo en el primero.

El permiso de eliminación pertenece a la sesión original del navegador. Si se borran sus datos o se usa otro navegador, ese dispositivo ya no reconoce al autor. Los binarios se sirven desde el bucket privado mediante solicitudes autenticadas. El plazo del organizador se conserva durante 30 días tras el cierre de invitados. Desde **Ver este álbum**, la persona organizadora puede abrir la página del álbum, descargar fotos individuales o preparar un ZIP con los originales. El ZIP se genera en el navegador y admite hasta 250 MiB. La purga automática sigue pendiente.

Antes de un evento real, habilita protección contra abuso para Auth anónima y valida la capacidad de almacenamiento y transferencia con el tamaño previsto del evento.

## Portada personalizada

Aplica `migrations/202612030003_album_covers.sql` después de la migración de invitados. Cada portada se guarda en el bucket privado como `<album-id>/cover.jpg`. El organizador puede subirla o reemplazarla durante su periodo de acceso. Los invitados autorizados la pueden ver mientras el álbum siga abierto. Las portadas se muestran en el evento y en la galería del organizador. El ZIP de la galería conserva las fotos aportadas al álbum.

## Eliminación manual de álbumes

Aplica `migrations/202612030004_delete_albums.sql` después de la migración de portadas. En **Organizador → Mis álbumes**, abre un álbum y elige **Eliminar álbum**. Tras confirmar, Moments revoca el enlace de invitados, elimina los objetos mediante Supabase Storage y borra los metadatos cuando se confirma que el álbum ya no tiene archivos. Si la operación se interrumpe, **Continuar eliminación** vuelve a buscar los archivos pendientes. El borrado manual es permanente.

## Invitación privada al cliente

1. Ejecuta `migrations/202612030005_client_invitations.sql` después de la migración de eliminación. Los usuarios verificados existentes quedan habilitados para organizar eventos. Cada nuevo cliente solo obtiene acceso a los álbumes asignados a su correo.
2. En **Authentication → URL Configuration → Redirect URLs**, añade `https://vaneguerrero.github.io/moments/cliente.html`.
3. Para enviar a clientes externos, configura un proveedor SMTP en **Authentication → Emails → SMTP Settings**. El servicio de correo predeterminado de Supabase solo entrega a direcciones autorizadas del equipo. Las credenciales SMTP quedan en Supabase.
4. En **Crear álbum**, puedes añadir un correo y pulsar **Guardar e invitar**. Para un álbum existente, abre su tarjeta y usa **Invitar al cliente**. Cada álbum tiene un solo correo asignado. El nuevo correo sustituye al anterior.
5. [Cliente](https://vaneguerrero.github.io/moments/cliente.html) recibe un enlace de acceso de Supabase. Con el correo verificado, puede ver y descargar fotos durante el evento y hasta 30 días después del cierre para invitados.

## Me gusta en las fotos

Aplica `migrations/202612030006_photo_likes.sql` y recarga el enlace de invitados. Cada sesión anónima puede dar o quitar un me gusta por foto. Moments guarda y suma las reacciones en Supabase. Pulsa **Ver álbum** o recarga la página para actualizar los totales compartidos.
