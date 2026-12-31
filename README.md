# ev-images

Service to upload, organise and serve images with permissions. TypeScript, Hono, PostgreSQL and sharp, following Clean Architecture.

- [Glossary](GLOSSARY.md)
- [Architecture decisions](docs/adr)

## Getting started

```bash
cp .env.example .env   # fill in POSTGRES_PASSWORD and URL_SIGNING_SECRET
docker compose up --build -d
curl http://localhost:3000/api/v1/health
```

Migrations are applied automatically before the API starts. Data lives in the `postgres_data` and `images_data` volumes: back up both at the same time.

`JWT_ISSUER` must be identical to the `iss` written by `everlasting-vendetta-api`, including the trailing slash.

## Permissions

The API accepts the ES256 access tokens of `everlasting-vendetta-api` and verifies them with its JWKS. Assign these permissions to roles in `ev_role_permissions`:

| Permission         | Allows                                                                                               |
| ------------------ | ---------------------------------------------------------------------------------------------------- |
| `image.create`     | Uploading images and creating personal folders                                                       |
| `image.management` | Organising `public`; renaming, moving, making private, deleting and restoring images of other people |

Everyone manages their own content without extra permissions. Administrators have both.

`image.management` does not allow seeing someone else's private image, so it does not allow publishing it either.

## Uploading an image

```ts
// 1. With the user's token
const { uploadUrl } = await fetch(`${API}/uploads`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({
        name: file.name,
        byteSize: file.size,
        folderId: "public", // or a folder id; without it, the personal root
    }),
}).then((response) => response.json());

// 2. Straight from the browser, without a token
const image = await fetch(uploadUrl, { method: "PUT", body: file }).then(
    (response) => response.json()
);
```

The URL expires after 10 minutes and is valid for a single image. If the transfer fails, it can be retried with the same URL. The origin of the website must be listed in `CORS_ORIGINS`.

## Who can see each image

| `visibility` | Who                                        |
| ------------ | ------------------------------------------ |
| `public`     | Anyone                                     |
| `restricted` | Owner, `allowedUserIds` and `allowedRoles` |
| `private`    | Owner                                      |

- Everything in the `public` folder is public.
- In a personal folder, the image copies the folder's `defaultAccess` unless you set `visibility`.
- When it leaves `public`, it takes the one of the destination folder. Between personal folders it keeps its own.

To show or share a non-public image without a token, request a signed view URL with `POST /images/:id/view-urls`. It lasts 5 minutes, or up to 7 days with `expiresInSeconds`. Anyone holding the URL can see the image.

## API

All routes start with `/api/v1`.

| Route                                           | Auth      | Use                                                                                |
| ----------------------------------------------- | --------- | ---------------------------------------------------------------------------------- |
| `POST /uploads`                                 | Token     | `name`, `byteSize`, `folderId?`, `visibility?`, `allowedUserIds?`, `allowedRoles?` |
| `PUT /uploads/:id`                              | Signature | Image content                                                                      |
| `GET /images?folderId=&ownerId=&cursor=&limit=` | Token     | `folderId=root` is the root; without it, all folders                               |
| `GET /images/:id`                               | Token     | Metadata                                                                           |
| `PATCH /images/:id`                             | Token     | `name`, `folderId`, `visibility`, `allowedUserIds`, `allowedRoles`                 |
| `DELETE /images/:id`                            | Token     | Move to the trash                                                                  |
| `GET /images/:id/content?w=&q=`                 | Token     | Without `w`, the original file                                                     |
| `POST /images/:id/view-urls`                    | Token     | Create a signed view URL                                                           |
| `DELETE /images/:id/view-urls`                  | Token     | Revoke all signed view URLs of the image                                           |
| `GET /public/images/:id?w=&q=`                  | No        | Public image                                                                       |
| `GET /signed/images/:id`                        | Signature | Target of the signed view URL; accepts `&w=` and `&q=`                             |
| `GET /folders?parentId=&ownerId=`               | Token     | Without `parentId`, the personal root and `public`                                 |
| `POST /folders`                                 | Token     | `name`, `parentId?`, `defaultAccess?`                                              |
| `PATCH /folders/:id`                            | Token     | `name`, `parentId`, `defaultAccess`                                                |
| `DELETE /folders/:id?recursive=true`            | Token     | Without `recursive`, only if it is empty                                           |
| `GET /trash?ownerId=&cursor=&limit=`            | Token     | Deleted images                                                                     |
| `POST /trash/:id/restore`                       | Token     | Restore, together with its folder if that was deleted                              |
| `DELETE /trash/:id`                             | Token     | Delete permanently                                                                 |
| `GET /health`                                   | No        | Status of Postgres and the volume                                                  |

In any `folderId` or `parentId` you can write `public` instead of its id. `ownerId` is only for `image.management`.

Errors have the shape `{ error, message, code, request_id }`. An image you have no access to responds with 404.

> The original file keeps its metadata, GPS included, and any user with access to the image can download it through `/images/:id/content`. The public and signed routes strip it, except for animations, which are served as they are.

## Next.js

Apply the `loader` to these images only. A global `loaderFile` would also change images from other domains.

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

`w` accepts Next's default sizes and `q` those in `IMAGE_QUALITIES`. If the website changes `deviceSizes` or `imageSizes`, update `VARIANT_WIDTHS` in `src/application/services/image-delivery.ts`.

If you prefer Next to do the optimisation, use `publicUrl` as `src` and add the domain to `remotePatterns`.

## Production

- **Cache:** public images are cached for 1 hour (`PUBLIC_CACHE_SECONDS`), so a retired one may remain visible for that long.
- **Cloudflare:** do not enable "Cache Everything" for this domain. The format depends on `Accept`, so AVIF and WebP would get mixed up.
- **Raspberry Pi:** encoding AVIF uses a lot of CPU the first time each size is requested. `IMAGE_FORMATS=webp` avoids it.
- **`URL_SIGNING_SECRET`:** changing it invalidates every signed URL.

The remaining options are in [.env.example](.env.example).

## Development

```bash
pnpm install
pnpm test               # integration tests need Docker running
pnpm typecheck && pnpm lint
```

```
src/
  domain/          entities, access rules and repository interfaces
  application/     use cases and ports
  infrastructure/  Postgres, disk, sharp, JWKS, signatures and HTTP
  container.ts     binds each port to its implementation
```

ESLint prevents `domain` and `application` from importing outer layers.

To run it outside Docker you need your own Postgres, plus `DATABASE_URL` and `DATA_DIR` in `.env`. Export `DATABASE_URL` when running `pnpm migrate` too, and then use `pnpm dev`.
