-- Лимит объекта в бакете: 80 МиБ, чтобы видео до 70 МБ проходили с запасом.
-- Глобальный FILE_SIZE_LIMIT в docker-compose хранилища должен быть не меньше.

UPDATE storage.buckets
SET file_size_limit = 83886080;
