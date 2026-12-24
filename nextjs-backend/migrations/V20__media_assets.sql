-- Persistent product media storage fallback for ephemeral container filesystems
CREATE TABLE IF NOT EXISTS media_assets (
  filename VARCHAR(255) NOT NULL PRIMARY KEY,
  mime_type VARCHAR(100) NOT NULL,
  size_bytes INT NOT NULL,
  data LONGBLOB NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
