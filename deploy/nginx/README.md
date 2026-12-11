# Configuraciones Nginx de Producción — Ecosistema La Guía Linux

Este directorio contiene las plantillas de Virtual Host para **Nginx** de los dos despliegues estáticos independientes del frontend:

1. **`laguialinux.com.conf`**: Portal principal de guías técnicas, manuales, herramientas sysadmin y blog (`/var/www/public/www.laguialinux.com`).
2. **`news.laguialinux.com.conf`**: Portal de noticias, lanzamientos del kernel y alertas CVE (`/var/www/public/www.news.laguialinux.com`).

> **Arquitectura estricta de producción**:
> - **Cero servidores Node.js en producción**: Nuxt se compila exclusivamente a estático (`pnpm generate`) y Nginx sirve los ficheros directamente desde disco.
> - **Cero Apache2 / `.htaccess`**: Todo el enrutamiento estático, cabeceras de seguridad (repetidas explícitamente en cada bloque `location` con `add_header` para evitar pérdida de herencia en Nginx), control de caché y fallback SPA (`try_files $uri $uri/ $uri/index.html /200.html;`) residen en Nginx.
> - **Actualización periódica vía Cron**: `scripts/cron_sync.sh` mantiene `sitemap.xml`, `feed.xml`, `atom.xml`, `{categoria}/feed.xml`, `kernel-releases.json` y las vistas prerenderizadas sincronizadas con `https://api.raupulus.dev/api/v2`.
