-- Sessões temporárias e isoladas para clientes que acessam seus álbuns.
CREATE TABLE IF NOT EXISTS mgcm_client_sessions (
  id_hash TEXT PRIMARY KEY,
  album_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (album_id) REFERENCES mgcm_albums(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_mgcm_client_sessions_album ON mgcm_client_sessions(album_id);
