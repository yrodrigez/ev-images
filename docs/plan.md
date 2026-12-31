# ev-images: servicio de gestión y entrega de imágenes

## Context

Hace falta un servicio propio para subir, organizar y servir imágenes, con permisos, sin duplicar ficheros y utilizable desde `next/image`. Las webs `everlasting-vendetta*` son Next 16 y hoy cargan imágenes de Supabase y hosts externos.

**Ubicación:** todo se crea en la raíz de este repositorio. `package.json`, `src/`, `migrations/`, `docker-compose.yml`, etc. van directamente en su raíz, sin subcarpeta intermedia. Este plan se copia ahí como `docs/plan.md`. No se modifica ningún otro repositorio.

## 1. Subir una imagen (signed upload URL)

```
Cliente ── POST /uploads + token ─────────► ev-images   comprueba image.create, folder y tamaño
Cliente ◄─ { uploadUrl, expiresAt } ─────── ev-images   URL firmada, 10 min, un solo uso
Cliente ── PUT uploadUrl + fichero ───────► ev-images   sin token; el fichero no pasa por Next
Cliente ◄─ 201 { id, name, visibility… } ── ev-images   valida, calcula sha256, deduplica, crea imagen
```

`POST /uploads` recibe `name`, `byteSize`, `folderId?`, `visibility?`, `allowedUserIds?`, `allowedRoles?`.

Durante el `PUT`:
1. Se guarda en `tmp/` en streaming, calculando sha256 y cortando si supera el tamaño declarado.
2. sharp comprueba que es una imagen real. El tipo se detecta por contenido, no por la cabecera.
3. Si ese sha256 ya existe en disco, se reutiliza; si no, se mueve con `rename` atómico.
4. Se crea la imagen. Si algo falla, se limpia `tmp/` y la URL se puede reintentar hasta que caduque.

## 2. Folders y carpeta `public`

**`public`** es única para todo el servicio. La crea la migración y no se puede borrar, mover ni renombrar.
- Todo lo que hay en ella o en sus subcarpetas es público, siempre. Ahí no se puede cambiar la visibilidad.
- Con `image.create` se suben imágenes; sus subcarpetas solo las gestiona `image.management`.
- Cada imagen conserva su propietario.

**Folders personales:** cada usuario tiene su árbol y nadie más sube ahí.
- Cada folder tiene una visibilidad por defecto. Al subir: visibilidad indicada → la del folder → `private`.
- Una imagen personal también puede marcarse como pública.
- Cambiar los valores del folder no altera las imágenes que ya contiene.

**Mover:**

| Movimiento | Resultado |
|---|---|
| Personal → `public` | Pasa a ser pública |
| `public` → personal | Toma la visibilidad por defecto del destino |
| Personal → personal | Conserva la suya |
| Folder entre `public` y personal, o dentro de sí mismo | Rechazado |

Puede haber imágenes con el mismo nombre en un folder, porque se identifican por id. Los subfolders hermanos no pueden repetir nombre.

## 3. Quién ve una imagen

| Visibilidad | Quién la ve |
|---|---|
| `public` | Cualquiera, sin token |
| `restricted` | Propietario y quien coincida por user id (`sub`) o por rol (`custom_roles`) |
| `private` | Solo el propietario |

### Signed view URL (sustituye a "pública por un tiempo")
Es un enlace que caduca para ver una imagen no pública sin token. Sirve para compartirla y para mostrarla en un `<img>`, que no puede enviar `Authorization`.
- Lo crea cualquiera que pueda ver la imagen. 5 min por defecto, máximo 7 días.
- El propietario puede revocar todos los enlaces de una imagen.
- También se invalidan al cambiar visibilidad o listas, y al enviar la imagen a la papelera.

## 4. Permisos

La auth es asimétrica: se verifican los JWT ES256 de `everlasting-vendetta-api` con su JWKS (`/api/auth/.well-known/jwks.json`). Los permisos ya viajan en el claim `permissions`.

| Quién | Puede |
|---|---|
| Propietario | Todo sobre sus imágenes y folders, sin permiso adicional |
| `image.create` | Subir y crear folders personales |
| `image.management` | Organizar `public`; listar, renombrar, hacer privadas, enviar a la papelera, restaurar o eliminar imágenes ajenas |
| `isAdmin` o rol `admin` | Los dos anteriores |

- `image.management` ve los metadatos de una imagen privada ajena, no su contenido. Por eso **tampoco puede publicarla ni ampliar quién la ve**: sería una forma de saltarse la restricción.
- `isBanned` se rechaza siempre; `isTemporal` no puede subir.

**Paso tuyo:** asignar los dos permisos a los roles en `ev_role_permissions` desde el admin de tu web (`PermissionManagement.tsx`).

## 5. Papelera

- Borrar envía a la papelera: la imagen deja de servirse al momento y se conserva 30 días.
- El propietario o `image.management` puede restaurarla o eliminarla definitivamente antes.
- Borrar un folder con contenido devuelve 409; con `?recursive=true` va todo a la papelera.
- Restaurar una imagen recupera también su folder y los superiores, y la imagen conserva su visibilidad. Si ya existe otro folder con ese nombre en el mismo sitio, se usa ese.
- Una subcarpeta borrada de `public` solo la recupera `image.management`; en otro caso la imagen vuelve a la raíz de `public`.
- Una tarea cada hora elimina lo caducado. El fichero desaparece del disco cuando ninguna imagen, incluidas las de la papelera, usa ese contenido.

## API (`/api/v1`)

| Ruta | Uso |
|---|---|
| `POST /uploads` | Pedir signed upload URL |
| `PUT /uploads/:id?exp=&sig=` | Enviar el fichero |
| `GET /images?folderId=&cursor=` | Listar |
| `GET`, `PATCH`, `DELETE /images/:id` | Metadatos, editar o mover, enviar a papelera |
| `GET /images/:id/content?w=&q=` | Contenido con token. Sin `w`, el original |
| `POST`, `DELETE /images/:id/view-urls` | Crear signed view URL; revocar todas |
| `GET /public/images/:id?w=&q=` | Imagen pública, sin token. **Para Next** |
| `GET /signed/images/:id?exp=&v=&sig=&w=&q=` | Destino de la signed view URL |
| `GET /folders?parentId=`, `POST /folders`, `PATCH`, `DELETE /folders/:id` | Folders |
| `GET /trash`, `POST /trash/:id/restore`, `DELETE /trash/:id` | Papelera |
| `GET /health` | Postgres y volumen |

Errores con el formato de tu API: `{ error, message, code, request_id }`. Sin acceso a una imagen se responde 404, para no revelar que existe.

## Datos

- **`blobs`**: `sha256` PK, tipo, tamaño, dimensiones, `is_animated`
- **`folders`**: `id`, `scope` (`public | personal`), `owner_id` (null en `public`), `parent_id`, `name`, valores por defecto, `deleted_at`
- **`images`**: `id`, `owner_id`, `folder_id` (null = raíz personal), `blob_sha256` FK, `name`, `visibility`, `allowed_user_ids[]`, `allowed_roles[]`, `link_version`, `deleted_at`
- **`uploads`**: `id`, `owner_id`, datos pedidos, `expires_at`, `status`, `image_id`

Volumen `/data`: `blobs/ab/cd/<sha256>`, `variants/ab/cd/<sha256>/<w>-<q>.<fmt>`, `tmp/`.

En disco se usa el sha256 y en la URL el id de la imagen: dos personas pueden subir lo mismo con permisos distintos y sigue habiendo un solo fichero.

## Clean Architecture

Stack de tu API: Node, pnpm, Hono, zod 4, jose, pg. Se añaden sharp y vitest. El `PUT` recibe el fichero en bruto, así que no hace falta parser multipart.

```
src/
  domain/          entities (Image, Folder, Blob, Upload), value-objects,
                   policies/image-access.policy.ts, repositories (interfaces), errors
  application/     use-cases/{uploads,images,folders,view-urls,delivery,trash},
                   ports (BlobStorage, ImageProcessor, TokenVerifier, UrlSigner, UnitOfWork, Clock)
  infrastructure/  database, storage (disco), imaging (sharp), security (JWKS, HMAC),
                   jobs (limpieza), http, config (zod)
  main.ts          composición manual de dependencias
migrations/        node-pg-migrate
```

`domain` y `application` no importan nada de `infrastructure`. Las reglas de acceso viven en `image-access.policy.ts` como funciones puras.

Patrones a reutilizar:
- `ev_projects/everlasting-vendetta-api/src/infrastructure/http/middleware/auth.middleware.ts`: `mapUser`, `UserPayload`
- `ev_projects/everlasting-vendetta-api/src/utils/map-error.ts`: formato de errores
- `ev_projects/everlasting-vendetta-api/Dockerfile`: multi-stage, no root, healthcheck
- `ev-storage/src/infrastructure/storage/LocalFileStorage.ts`: hash y límite en streaming

## Puntos delicados

1. **Subida y eliminación simultáneas del mismo contenido:** ambas toman un advisory lock de Postgres por sha256, de sesión, hasta después del commit y de tocar el disco.
2. **JWT:** solo `ES256`, con `issuer`, `audience=authenticated`, `type=access`, `role=authenticated` y `sub`.
3. **Firmas:** HMAC-SHA256 con propósito incluido (`upload` o `view`), para que una firma no sirva para lo otro.
4. **Variantes:** `w` solo admite los tamaños por defecto de Next (32–3840) y `q` una lista (75 por defecto); el resto, 400. Evita llenar el disco. Sin ampliar y con concurrencia limitada.
5. **Privacidad:** los endpoints sin token devuelven siempre una versión sin EXIF/GPS. Las animadas se sirven sin transformar.
6. **Caché:** públicas con `max-age=3600`, `ETag` y `Vary: Accept`. No públicas, `private, no-store`. En Cloudflare no conviene "Cache Everything", porque mezclaría AVIF y WebP.

## Next

Un `loaderFile` global afectaría a **todas** las imágenes de tus webs, incluidas las de `wow.zamimg.com`. El README traerá un componente `EvImage` que aplica el `loader` solo a estas:

```tsx
"use client";
const loader = ({ src, width, quality }: ImageLoaderProps) =>
    `${process.env.NEXT_PUBLIC_EV_IMAGES_URL}/api/v1/public/images/${src}?w=${width}&q=${quality ?? 75}`;
```

`remotePatterns` también funciona con la URL sin parámetros.

## Docker

`docker-compose.yml` con `postgres:17-alpine`, `migrate` (se ejecuta una vez) y `api`, que espera a ambos. Volúmenes `postgres_data` e `images_data`; `/data` pertenece al usuario `node` y Postgres no publica puerto. `.env.example` completo, validado al arrancar.

## Valores elegidos por mí (configurables)

| Valor | Por defecto |
|---|---|
| Tamaño y píxeles máximos | 10 MB, 50 MP |
| Formatos | JPEG, PNG, WebP, AVIF, GIF. SVG no, por riesgo de XSS |
| Signed upload URL | 10 min |
| Caché pública | 1 h: una imagen retirada puede seguir en cachés ese tiempo |
| Cuota por usuario | Ninguna en esta versión |

## Glosario (irá a `GLOSSARY.md`)

- **Image**: imagen con nombre, propietario, folder y visibilidad. _Evitar_: file
- **Blob**: contenido único compartido por una o más Images. _Evitar_: duplicado
- **Public Folder**: carpeta global cuyo contenido siempre es público. _Evitar_: bucket
- **Personal Folder**: folder de un solo usuario
- **Visibility**: quién puede ver una Image: public, restricted o private
- **Signed Upload URL**: permiso temporal para enviar un fichero
- **Signed View URL**: permiso temporal para ver una Image. _Evitar_: share link
- **Trash**: Images borradas que aún se pueden restaurar

ADRs: `0001` sha256 en disco e id en la URL; `0002` signed view URL en lugar de visibilidad temporal.

## Orden de implementación (TDD)

1. Base: `git init`, TypeScript, lint, vitest, config, Docker, migraciones, `/health`, glosario y ADRs
2. Dominio y política de acceso
3. Autenticación JWKS
4. Folders y `public`
5. Subida con signed upload URL y deduplicación
6. Lectura, edición y movimientos
7. Variantes y endpoint público
8. Signed view URLs
9. Papelera y limpieza
10. README con API, variables y Next

Sin commits salvo que los pidas.

## Verificación

- **Unitarios:** política completa (anónimo, propietario, usuario o rol listado, ajeno, gestor, admin, baneado × visibilidad), tabla de movimientos, firmas caducadas, manipuladas o usadas con otro propósito.
- **Integración** (Postgres con testcontainers, disco temporal, JWKS local de prueba):
  - subida completa; URL reutilizada, caducada o con fichero mayor de lo declarado → rechazada
  - mismo fichero de dos usuarios → 2 imágenes y 1 fichero, que solo desaparece al eliminar ambas
  - subida y eliminación concurrentes del mismo hash
  - subir a `public` → visible sin token; sacarla → 404 sin token
  - gestor que intenta publicar una imagen privada ajena → rechazado
  - restaurar una imagen cuyo folder se borró
  - token HS256, caducado, refresh o de otro issuer → 401; SVG y PNG falso → rechazados
- **Extremo a extremo:** `docker compose up --build`, recorrido con `curl`, reinicio para comprobar persistencia, formato y ausencia de EXIF con `Accept: image/avif`.
- **Next:** página mínima temporal fuera del proyecto con `EvImage`, revisada en el navegador.
- **Token real:** requiere tu API accesible; se comprobará que el `kid` del token coincide con el del JWKS. Si no se puede probar, lo indicaré.
