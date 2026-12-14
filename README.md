# Moments

Frontend local para crear álbumes, editar sus datos, elegir la portada y organizar las fotos. Los datos se guardan en IndexedDB, vinculados a este navegador y a la URL de la aplicación.

## Desarrollo

Desde esta carpeta, ejecuta `python3 -m http.server 8000` y abre http://localhost:8000. La portada enlaza a la demo y al contacto. La prueba local está en `local.html#locales`. Mantén el mismo puerto para volver a acceder a los álbumes guardados. La aplicación no requiere dependencias ni compilación.

El servidor estático de Python es para desarrollo. Para distribuir la aplicación, sirve estos archivos en un alojamiento estático con HTTPS. Compartir la URL de la aplicación permite abrir la herramienta. Cada navegador conserva sus propios álbumes.

Admite fotos JPG, PNG y WebP de hasta 15 MB y videos MP4, MOV y WebM de hasta 50 MB. El editor local admite 20 archivos por selección. El tamaño total disponible depende de la cuota de almacenamiento del navegador. Si borras los datos del sitio, pierdes sus álbumes locales. Conserva los archivos originales.

La fotografía de portada del inicio procede de [Unsplash](https://unsplash.com/photos/5V_D-r6o6_A).

## Organizador en Supabase

Abre `organizador.html` para iniciar sesión, crear un álbum y consultar el plazo de descarga. Para la primera prueba, crea un usuario de correo y contraseña en **Supabase → Authentication → Users → Add user → Create user** y confirma su correo desde ese formulario.

El proyecto de prueba está configurado con una URL y clave publicable. Para otro proyecto, cambia esos dos valores en `organizador.js` y aplica la [migración inicial](supabase/migrations/202612030001_album_storage.sql). Conserva las credenciales privadas en el backend.

La pantalla de organizador guarda los datos del álbum en Supabase. El editor local sigue almacenando sus propios álbumes en el navegador. El flujo de invitados y las descargas del organizador se habilitan con la [configuración de Supabase](supabase/README.md). El borrado automático sigue pendiente.

## Videos en álbumes compartidos

Después de las migraciones anteriores, ejecuta [la migración de videos](supabase/migrations/202612140001_album_videos.sql) en Supabase SQL Editor. Verifica que el límite global de Storage permita 50 MB. La migración conserva el bucket privado y los originales existentes.

En un evento abierto, pulsa **Elegir fotos y videos del dispositivo**. Prueba con una foto y un video juntos, vuelve a abrir el álbum y descarga ambos desde la galería del organizador. El límite es de 10 archivos por selección y 200 archivos o 250 MB por álbum compartido. La reproducción depende de los códecs del navegador. Se recomienda MP4 con H.264 y AAC. Las portadas siguen siendo imágenes.
