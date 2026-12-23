-- Configurações públicas editáveis pelo administrador do site.
CREATE TABLE IF NOT EXISTS mgcm_site_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  content_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
