-- Tabelas exclusivas do novo site MGCM.
-- As tabelas antigas (admins, albums, photos etc.) não são modificadas.
CREATE TABLE IF NOT EXISTS mgcm_admins (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS mgcm_sessions (
  id_hash TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (admin_id) REFERENCES mgcm_admins(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS mgcm_albums (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_published INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS mgcm_photos (
  id TEXT PRIMARY KEY,
  album_id TEXT NOT NULL,
  original_key TEXT NOT NULL,
  thumbnail_key TEXT,
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (album_id) REFERENCES mgcm_albums(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_mgcm_photos_album_id
  ON mgcm_photos(album_id);

-- O payload contém dados pessoais cifrados pela aplicação antes de gravar.
CREATE TABLE IF NOT EXISTS mgcm_photographer_applications (
  id TEXT PRIMARY KEY,
  encrypted_payload TEXT NOT NULL,
  encryption_key_version TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_mgcm_applications_created_at
  ON mgcm_photographer_applications(created_at);
