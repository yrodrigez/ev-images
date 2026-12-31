-- Up Migration
CREATE TYPE visibility AS ENUM ('public', 'restricted', 'private');
CREATE TYPE folder_scope AS ENUM ('public', 'personal');
CREATE TYPE upload_status AS ENUM ('pending', 'processing', 'completed');

CREATE TABLE blobs (
    sha256 char(64) PRIMARY KEY CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    mime_type text NOT NULL,
    byte_size bigint NOT NULL CHECK (byte_size > 0),
    width integer NOT NULL CHECK (width > 0),
    height integer NOT NULL CHECK (height > 0),
    is_animated boolean NOT NULL,
    created_at timestamptz(3) NOT NULL
);

CREATE TABLE folders (
    id uuid PRIMARY KEY,
    scope folder_scope NOT NULL,
    owner_id text,
    parent_id uuid REFERENCES folders (id),
    name text NOT NULL,
    default_visibility visibility NOT NULL,
    default_user_ids text[] NOT NULL DEFAULT '{}',
    default_roles text[] NOT NULL DEFAULT '{}',
    created_at timestamptz(3) NOT NULL,
    updated_at timestamptz(3) NOT NULL,
    deleted_at timestamptz(3),
    CHECK ((scope = 'public') = (owner_id IS NULL)),
    CHECK (scope = 'personal' OR default_visibility = 'public'),
    CHECK (parent_id <> id)
);

-- Siblings cannot repeat a name. Deleted folders do not count.
CREATE UNIQUE INDEX folders_sibling_name ON folders (owner_id, parent_id, name)
    NULLS NOT DISTINCT WHERE deleted_at IS NULL;
CREATE INDEX folders_parent ON folders (parent_id);
CREATE INDEX folders_deleted ON folders (deleted_at) WHERE deleted_at IS NOT NULL;

CREATE TABLE images (
    id uuid PRIMARY KEY,
    owner_id text NOT NULL,
    folder_id uuid REFERENCES folders (id),
    blob_sha256 char(64) NOT NULL REFERENCES blobs (sha256),
    name text NOT NULL,
    visibility visibility NOT NULL,
    allowed_user_ids text[] NOT NULL DEFAULT '{}',
    allowed_roles text[] NOT NULL DEFAULT '{}',
    link_version integer NOT NULL DEFAULT 1,
    created_at timestamptz(3) NOT NULL,
    updated_at timestamptz(3) NOT NULL,
    deleted_at timestamptz(3)
);

CREATE INDEX images_owner ON images (owner_id, created_at DESC, id DESC);
CREATE INDEX images_folder ON images (folder_id, created_at DESC, id DESC);
CREATE INDEX images_blob ON images (blob_sha256);
CREATE INDEX images_deleted ON images (deleted_at) WHERE deleted_at IS NOT NULL;

CREATE TABLE uploads (
    id uuid PRIMARY KEY,
    owner_id text NOT NULL,
    folder_id uuid REFERENCES folders (id) ON DELETE CASCADE,
    name text NOT NULL,
    byte_size bigint NOT NULL CHECK (byte_size > 0),
    -- Null when the default of the folder applies.
    visibility visibility,
    allowed_user_ids text[] NOT NULL DEFAULT '{}',
    allowed_roles text[] NOT NULL DEFAULT '{}',
    status upload_status NOT NULL DEFAULT 'pending',
    image_id uuid REFERENCES images (id) ON DELETE SET NULL,
    expires_at timestamptz(3) NOT NULL,
    created_at timestamptz(3) NOT NULL
);

CREATE INDEX uploads_expires ON uploads (expires_at);
CREATE INDEX uploads_folder ON uploads (folder_id);
CREATE INDEX uploads_image ON uploads (image_id);

INSERT INTO folders (id, scope, name, default_visibility, created_at, updated_at)
VALUES ('00000000-0000-4000-8000-000000000001', 'public', 'public', 'public', now(), now());

-- Down Migration
DROP TABLE uploads, images, folders, blobs;
DROP TYPE upload_status, folder_scope, visibility;
