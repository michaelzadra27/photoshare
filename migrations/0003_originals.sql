-- Full-quality copies, kept alongside the resized ones. 0 means the photo was shared before they were kept.
ALTER TABLE photos ADD COLUMN has_original INTEGER NOT NULL DEFAULT 0;
