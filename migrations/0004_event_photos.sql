-- Galeria pública de eventos: fotos apenas para visualização no site.
CREATE TABLE IF NOT EXISTS mgcm_event_photos (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  object_key TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_mgcm_event_photos_created ON mgcm_event_photos(created_at);
