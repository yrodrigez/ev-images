# ev-images: image management and delivery service

## Context

We need our own service to upload, organise and serve images, with permissions, without duplicating files and usable from `next/image`. The `everlasting-vendetta*` websites run Next 16 and currently load images from Supabase and external hosts.

**Location:** everything is created at the root of this repository. `package.json`, `src/`, `migrations/`, `docker-compose.yml`, etc. go directly in its root, with no intermediate subfolder. This plan is copied there as `docs/plan.md`. No other repository is modified.

## 1. Uploading an image (signed upload URL)

```
Client ── POST /uploads + token ─────────► ev-images   checks image.create, folder and size
Client ◄─ { uploadUrl, expiresAt } ─────── ev-images   signed URL, 10 min, single use
Client ── PUT uploadUrl + file ──────────► ev-images   no token; the file does not go through Next
Client ◄─ 201 { id, name, visibility… } ── ev-images   validates, computes sha256, deduplicates, creates image
```

`POST /uploads` receives `name`, `byteSize`, `folderId?`, `visibility?`, `allowedUserIds?`, `allowedRoles?`.

During the `PUT`:
1. The file is streamed to `tmp/`, computing its sha256 and aborting if it exceeds the declared size.
2. sharp checks that it is a real image. The type is detected from the content, not from the header.
3. If that sha256 already exists on disk, it is reused; otherwise the file is moved with an atomic `rename`.
4. The image is created. If anything fails, `tmp/` is cleaned up and the URL can be retried until it expires.

## 2. Folders and the `public` folder

**`public`** is unique across the service. The migration creates it and it cannot be deleted, moved or renamed.
- Everything in it or in its subfolders is always public. Visibility cannot be changed there.
- `image.create` allows uploading images to it; only `image.management` manages its subfolders.
- Each image keeps its owner.

**Personal folders:** each user has their own tree and nobody else uploads to it.
- Each folder has a default visibility. On upload: requested visibility → the folder's → `private`.
- A personal image can also be marked as public.
- Changing the folder's defaults does not alter the images it already contains.

**Moving:**

| Move | Result |
|---|---|
| Personal → `public` | Becomes public |
| `public` → personal | Takes the default visibility of the destination |
| Personal → personal | Keeps its own |
| Folder between `public` and personal, or into itself | Rejected |

A folder may contain images with the same name, because they are identified by id. Sibling subfolders cannot share a name.

## 3. Who can see an image

| Visibility | Who can see it |
|---|---|
| `public` | Anyone, without a token |
| `restricted` | Owner and whoever matches by user id (`sub`) or by role (`custom_roles`) |
| `private` | Only the owner |

### Signed view URL (replaces "public for a while")
An expiring link to see a non-public image without a token. It is used to share the image and to show it in an `<img>`, which cannot send `Authorization`.
- Anyone who can see the image may create one. 5 min by default, 7 days at most.
- The owner can revoke all the links of an image.
- They are also invalidated when the visibility or the lists change, and when the image is moved to the trash.

## 4. Permissions

Auth is asymmetric: the ES256 JWTs of `everlasting-vendetta-api` are verified with its JWKS (`/api/auth/.well-known/jwks.json`). Permissions already travel in the `permissions` claim.

| Who | Can |
|---|---|
| Owner | Do everything with their own images and folders, without extra permissions |
| `image.create` | Upload and create personal folders |
| `image.management` | Organise `public`; list, rename, make private, move to the trash, restore or permanently delete other people's images |
| `isAdmin` or the `admin` role | Both of the above |

- `image.management` sees the metadata of someone else's private image, not its content. That is why it **cannot publish it or widen who sees it either**: that would be a way around the restriction.
- `isBanned` is always rejected; `isTemporal` cannot upload.

**Manual step:** assign both permissions to roles in `ev_role_permissions` from the website's admin (`PermissionManagement.tsx`).

## 5. Trash

- Deleting moves to the trash: the image stops being served immediately and is kept for 30 days.
- The owner or `image.management` can restore it or delete it permanently before then.
- Deleting a folder with content returns 409; with `?recursive=true` everything goes to the trash.
- Restoring an image also brings back its folder and the ones above it, and the image keeps its visibility. If another folder with that name already exists in the same place, that one is used.
- Only `image.management` can bring back a deleted subfolder of `public`; otherwise the image returns to the root of `public`.
- An hourly job removes whatever has expired. The file disappears from disk once no image, including those in the trash, uses that content.

## API (`/api/v1`)

| Route | Use |
|---|---|
| `POST /uploads` | Request a signed upload URL |
| `PUT /uploads/:id?exp=&sig=` | Send the file |
| `GET /images?folderId=&cursor=` | List |
| `GET`, `PATCH`, `DELETE /images/:id` | Metadata, edit or move, move to the trash |
| `GET /images/:id/content?w=&q=` | Content with a token. Without `w`, the original |
| `POST`, `DELETE /images/:id/view-urls` | Create a signed view URL; revoke all of them |
| `GET /public/images/:id?w=&q=` | Public image, without a token. **For Next** |
| `GET /signed/images/:id?exp=&v=&sig=&w=&q=` | Target of the signed view URL |
| `GET /folders?parentId=`, `POST /folders`, `PATCH`, `DELETE /folders/:id` | Folders |
| `GET /trash`, `POST /trash/:id/restore`, `DELETE /trash/:id` | Trash |
| `GET /health` | Postgres and volume |

Errors use the format of `everlasting-vendetta-api`: `{ error, message, code, request_id }`. Without access to an image the response is 404, so as not to reveal that it exists.

## Data

- **`blobs`**: `sha256` PK, type, size, dimensions, `is_animated`
- **`folders`**: `id`, `scope` (`public | personal`), `owner_id` (null in `public`), `parent_id`, `name`, default values, `deleted_at`
- **`images`**: `id`, `owner_id`, `folder_id` (null = personal root), `blob_sha256` FK, `name`, `visibility`, `allowed_user_ids[]`, `allowed_roles[]`, `link_version`, `deleted_at`
- **`uploads`**: `id`, `owner_id`, requested data, `expires_at`, `status`, `image_id`

`/data` volume: `blobs/ab/cd/<sha256>`, `variants/ab/cd/<sha256>/<w>-<q>.<fmt>`, `tmp/`.

The sha256 is used on disk and the image id in the URL: two people can upload the same thing with different permissions and there is still a single file.

## Clean Architecture

Same stack as `everlasting-vendetta-api`: Node, pnpm, Hono, zod 4, jose, pg. sharp and vitest are added. The `PUT` receives the raw file, so no multipart parser is needed.

```
src/
  domain/          entities (Image, Folder, Blob, Upload), value-objects,
                   policies/image-access.policy.ts, repositories (interfaces), errors
  application/     use-cases/{uploads,images,folders,view-urls,delivery,trash},
                   ports (BlobStorage, ImageProcessor, TokenVerifier, UrlSigner, UnitOfWork, Clock)
  infrastructure/  database, storage (disk), imaging (sharp), security (JWKS, HMAC),
                   jobs (cleanup), http, config (zod)
  main.ts          manual dependency composition
migrations/        node-pg-migrate
```

`domain` and `application` import nothing from `infrastructure`. The access rules live in `image-access.policy.ts` as pure functions.

Patterns to reuse:
- `ev_projects/everlasting-vendetta-api/src/infrastructure/http/middleware/auth.middleware.ts`: `mapUser`, `UserPayload`
- `ev_projects/everlasting-vendetta-api/src/utils/map-error.ts`: error format
- `ev_projects/everlasting-vendetta-api/Dockerfile`: multi-stage, non-root, healthcheck
- `ev-storage/src/infrastructure/storage/LocalFileStorage.ts`: streaming hash and size limit

## Delicate points

1. **Simultaneous upload and deletion of the same content:** both take a session-level Postgres advisory lock per sha256, held until after the commit and the disk operation.
2. **JWT:** only `ES256`, with `issuer`, `audience=authenticated`, `type=access`, `role=authenticated` and `sub`.
3. **Signatures:** HMAC-SHA256 including the purpose (`upload` or `view`), so that a signature for one cannot be used for the other.
4. **Variants:** `w` only accepts Next's default sizes (32–3840) and `q` a list (75 by default); anything else, 400. This prevents filling up the disk. No upscaling, and limited concurrency.
5. **Privacy:** endpoints without a token always return a version without EXIF/GPS. Animated images are served untransformed.
6. **Cache:** public images with `max-age=3600`, `ETag` and `Vary: Accept`. Non-public ones, `private, no-store`. "Cache Everything" is not advisable in Cloudflare, because it would mix up AVIF and WebP.

## Next

A global `loaderFile` would affect **all** the images of the websites, including those from `wow.zamimg.com`. The README will include an `EvImage` component that applies the `loader` to these images only:

```tsx
"use client";
const loader = ({ src, width, quality }: ImageLoaderProps) =>
    `${process.env.NEXT_PUBLIC_EV_IMAGES_URL}/api/v1/public/images/${src}?w=${width}&q=${quality ?? 75}`;
```

`remotePatterns` also works with the URL without parameters.

## Docker

`docker-compose.yml` with `postgres:17-alpine`, `migrate` (runs once) and `api`, which waits for both. Volumes `postgres_data` and `images_data`; `/data` belongs to the `node` user and Postgres publishes no port. Complete `.env.example`, validated at startup.

## Chosen defaults (configurable)

| Value | Default |
|---|---|
| Maximum size and pixels | 10 MB, 50 MP |
| Formats | JPEG, PNG, WebP, AVIF, GIF. No SVG, because of the XSS risk |
| Signed upload URL | 10 min |
| Public cache | 1 h: a retired image may remain in caches for that long |
| Quota per user | None in this version |

## Glossary (will go to `GLOSSARY.md`)

- **Image**: a picture with a name, owner, folder and visibility. _Avoid_: file
- **Blob**: unique content shared by one or more Images. _Avoid_: duplicate
- **Public Folder**: global folder whose content is always public. _Avoid_: bucket
- **Personal Folder**: folder of a single user
- **Visibility**: who can see an Image: public, restricted or private
- **Signed Upload URL**: temporary permission to send a file
- **Signed View URL**: temporary permission to see an Image. _Avoid_: share link
- **Trash**: deleted Images that can still be restored

ADRs: `0001` sha256 on disk and id in the URL; `0002` signed view URL instead of temporary visibility.

## Implementation order (TDD)

1. Foundations: `git init`, TypeScript, lint, vitest, config, Docker, migrations, `/health`, glossary and ADRs
2. Domain and access policy
3. JWKS authentication
4. Folders and `public`
5. Upload with signed upload URL and deduplication
6. Reading, editing and moving
7. Variants and public endpoint
8. Signed view URLs
9. Trash and cleanup
10. README with API, variables and Next

No commits unless requested.

## Verification

- **Unit:** full policy (anonymous, owner, listed user or role, stranger, manager, admin, banned × visibility), table of moves, signatures that are expired, tampered with or used for another purpose.
- **Integration** (Postgres with testcontainers, temporary disk, local test JWKS):
  - complete upload; URL reused, expired or with a file larger than declared → rejected
  - same file from two users → 2 images and 1 file, which only disappears when both are deleted
  - concurrent upload and deletion of the same hash
  - upload to `public` → visible without a token; move it out → 404 without a token
  - manager trying to publish someone else's private image → rejected
  - restoring an image whose folder was deleted
  - HS256, expired, refresh or other-issuer token → 401; SVG and fake PNG → rejected
- **End to end:** `docker compose up --build`, walkthrough with `curl`, restart to check persistence, format and absence of EXIF with `Accept: image/avif`.
- **Next:** minimal temporary page outside the project with `EvImage`, checked in the browser.
- **Real token:** requires a reachable API; the `kid` of the token will be checked against the one in the JWKS. If it cannot be tested, this will be stated.
