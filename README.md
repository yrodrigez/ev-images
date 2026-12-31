# ev-images

Servicio para subir, organizar y servir imágenes con permisos. TypeScript, Hono, PostgreSQL y sharp, con Clean Architecture.

- [Glosario](GLOSSARY.md)
- [Decisiones de arquitectura](docs/adr)

## Arrancar

```bash
cp .env.example .env   # rellena POSTGRES_PASSWORD y URL_SIGNING_SECRET
docker compose up --build -d
curl http://localhost:3000/api/v1/health
```

Las migraciones se aplican solas antes de arrancar la API. Los datos viven en los volúmenes `postgres_data` e `images_data`: haz copia de los dos a la vez.

`JWT_ISSUER` debe ser idéntico al `iss` que escribe `everlasting-vendetta-api`, incluida la barra final.

## Permisos

La API acepta los access tokens ES256 de `everlasting-vendetta-api` y los verifica con su JWKS. Asigna estos permisos a los roles en `ev_role_permissions`:

| Permiso            | Permite                                                                                             |
| ------------------ | --------------------------------------------------------------------------------------------------- |
| `image.create`     | Subir imágenes y crear folders personales                                                           |
| `image.management` | Organizar `public`; renombrar, mover, hacer privadas, borrar y restaurar imágenes de otras personas |

Cada persona gestiona lo suyo sin permisos adicionales. Los administradores tienen ambos.

`image.management` no permite ver una imagen privada ajena, así que tampoco permite publicarla.

## Subir una imagen

```ts
// 1. Con el token del usuario
const { uploadUrl } = await fetch(`${API}/uploads`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({
        name: file.name,
        byteSize: file.size,
        folderId: "public", // o el id de un folder; sin él, la raíz personal
    }),
}).then((response) => response.json());

// 2. Directamente desde el navegador, sin token
const image = await fetch(uploadUrl, { method: "PUT", body: file }).then(
    (response) => response.json()
);
```

La URL caduca a los 10 minutos y sirve para una sola imagen. Si el envío falla, se puede reintentar con la misma. El origen de la web debe estar en `CORS_ORIGINS`.

## Quién ve cada imagen

| `visibility` | Quién                                          |
| ------------ | ---------------------------------------------- |
| `public`     | Cualquiera                                     |
| `restricted` | Propietario, `allowedUserIds` y `allowedRoles` |
| `private`    | Propietario                                    |

- Todo lo que está en la carpeta `public` es público.
- En un folder personal, la imagen copia el `defaultAccess` del folder si no indicas `visibility`.
- Al salir de `public`, toma el del folder de destino. Entre folders personales conserva el suyo.

Para mostrar o compartir una imagen no pública sin token, pide una signed view URL con `POST /images/:id/view-urls`. Dura 5 minutos, o hasta 7 días con `expiresInSeconds`. Cualquiera que tenga la URL ve la imagen.

## API

Todas las rutas empiezan por `/api/v1`.

| Ruta                                            | Auth  | Uso                                                                                |
| ----------------------------------------------- | ----- | ---------------------------------------------------------------------------------- |
| `POST /uploads`                                 | Token | `name`, `byteSize`, `folderId?`, `visibility?`, `allowedUserIds?`, `allowedRoles?` |
| `PUT /uploads/:id`                              | Firma | Contenido de la imagen                                                             |
| `GET /images?folderId=&ownerId=&cursor=&limit=` | Token | `folderId=root` es la raíz; sin él, todos los folders                              |
| `GET /images/:id`                               | Token | Metadatos                                                                          |
| `PATCH /images/:id`                             | Token | `name`, `folderId`, `visibility`, `allowedUserIds`, `allowedRoles`                 |
| `DELETE /images/:id`                            | Token | Enviar a la papelera                                                               |
| `GET /images/:id/content?w=&q=`                 | Token | Sin `w`, el fichero original                                                       |
| `POST /images/:id/view-urls`                    | Token | Crear una signed view URL                                                          |
| `DELETE /images/:id/view-urls`                  | Token | Revocar todas las de la imagen                                                     |
| `GET /public/images/:id?w=&q=`                  | No    | Imagen pública                                                                     |
| `GET /signed/images/:id`                        | Firma | Destino de la signed view URL; admite `&w=` y `&q=`                                |
| `GET /folders?parentId=&ownerId=`               | Token | Sin `parentId`, la raíz personal y `public`                                        |
| `POST /folders`                                 | Token | `name`, `parentId?`, `defaultAccess?`                                              |
| `PATCH /folders/:id`                            | Token | `name`, `parentId`, `defaultAccess`                                                |
| `DELETE /folders/:id?recursive=true`            | Token | Sin `recursive`, solo si está vacío                                                |
| `GET /trash?ownerId=&cursor=&limit=`            | Token | Imágenes borradas                                                                  |
| `POST /trash/:id/restore`                       | Token | Restaurar, junto con su folder si se borró                                         |
| `DELETE /trash/:id`                             | Token | Eliminar definitivamente                                                           |
| `GET /health`                                   | No    | Estado de Postgres y del volumen                                                   |

En cualquier `folderId` o `parentId` puedes escribir `public` en lugar de su id. `ownerId` es solo para `image.management`.

Los errores tienen la forma `{ error, message, code, request_id }`. Una imagen a la que no tienes acceso responde 404.

> El fichero original conserva sus metadatos, GPS incluido, y puede descargarlo cualquier usuario con acceso a la imagen a través de `/images/:id/content`. Las rutas públicas y firmadas los eliminan, salvo en las animaciones, que se sirven tal cual.

## Next.js

Aplica el `loader` solo a estas imágenes. Un `loaderFile` global cambiaría también las de otros dominios.

```tsx
"use client";
import Image, { type ImageLoaderProps, type ImageProps } from "next/image";

const API = `${process.env.NEXT_PUBLIC_EV_IMAGES_URL}/api/v1`;

const loader = ({ src, width, quality }: ImageLoaderProps) =>
    `${API}/public/images/${src}?w=${width}&q=${quality ?? 75}`;

type Props = Omit<ImageProps, "src" | "loader"> & { id: string };

export function EvImage({ id, ...props }: Props) {
    return <Image {...props} src={id} loader={loader} />;
}
```

`w` admite los tamaños por defecto de Next y `q` los de `IMAGE_QUALITIES`. Si la web cambia `deviceSizes` o `imageSizes`, hay que actualizar `VARIANT_WIDTHS` en `src/application/services/image-delivery.ts`.

Si prefieres que optimice Next, usa `publicUrl` como `src` y añade el dominio a `remotePatterns`.

## Producción

- **Caché:** las imágenes públicas se guardan 1 hora (`PUBLIC_CACHE_SECONDS`), así que una retirada puede seguir viéndose ese tiempo.
- **Cloudflare:** no actives "Cache Everything" para este dominio. El formato depende de `Accept` y se mezclarían AVIF y WebP.
- **Raspberry Pi:** codificar AVIF consume mucha CPU la primera vez que se pide cada tamaño. `IMAGE_FORMATS=webp` lo evita.
- **`URL_SIGNING_SECRET`:** cambiarlo invalida todas las URLs firmadas.

El resto de opciones está en [.env.example](.env.example).

## Desarrollo

```bash
pnpm install
pnpm test               # los de integración necesitan Docker en marcha
pnpm typecheck && pnpm lint
```

```
src/
  domain/          entidades, reglas de acceso e interfaces de repositorios
  application/     casos de uso y puertos
  infrastructure/  Postgres, disco, sharp, JWKS, firmas y HTTP
  container.ts     une cada puerto con su implementación
```

ESLint impide que `domain` y `application` importen de capas externas.

Para ejecutarla fuera de Docker necesitas un Postgres propio y `DATABASE_URL` y `DATA_DIR` en `.env`. Exporta `DATABASE_URL` también al lanzar `pnpm migrate`, y después usa `pnpm dev`.
