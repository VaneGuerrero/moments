# Moments

Frontend local para crear álbumes, editar sus datos, elegir la portada y organizar las fotos. Los datos se guardan en IndexedDB, vinculados a este navegador y a la URL de la aplicación.

## Desarrollo

Desde esta carpeta, ejecuta `python3 -m http.server 8000` y abre http://localhost:8000. La portada enlaza a la demo y al contacto. La prueba local está en `local.html#locales`. Mantén el mismo puerto para volver a acceder a los álbumes guardados. La aplicación no requiere dependencias ni compilación.

El servidor estático de Python es para desarrollo. Para distribuir la aplicación, sirve estos archivos en un alojamiento estático con HTTPS. Compartir la URL de la aplicación permite abrir la herramienta. Cada navegador conserva sus propios álbumes.

Admite JPG, PNG y WebP, hasta 20 por selección y 15 MB por archivo. El tamaño total disponible depende de la cuota de almacenamiento del navegador. Si borras los datos del sitio, pierdes sus álbumes locales. Conserva los archivos originales.

La fotografía de portada del inicio procede de [Unsplash](https://unsplash.com/photos/5V_D-r6o6_A).

## Organizador en Supabase

Abre `organizador.html` para iniciar sesión, crear un álbum y consultar el plazo de descarga. Para la primera prueba, crea un usuario de correo y contraseña en **Supabase → Authentication → Users → Add user → Create user** y confirma su correo desde ese formulario.

El proyecto de prueba está configurado con una URL y clave publicable. Para otro proyecto, cambia esos dos valores en `organizador.js` y aplica la [migración inicial](supabase/migrations/202612030001_album_storage.sql). Conserva las credenciales privadas en el backend.

La pantalla de organizador guarda los datos del álbum en Supabase. El editor local sigue almacenando sus propios álbumes en el navegador. El flujo de invitados y las descargas del organizador se habilitan con la [configuración de Supabase](supabase/README.md). El borrado automático sigue pendiente.
