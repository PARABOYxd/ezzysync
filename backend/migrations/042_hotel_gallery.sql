-- Native hotel-level photo gallery shared across Own & Vendor hotels (1 master copy in R2)
ALTER TABLE hotels
  ADD COLUMN IF NOT EXISTS gallery_images JSONB DEFAULT '[]'::jsonb;
