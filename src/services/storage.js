// File storage abstraction. Uses Cloudinary when configured (creds in .env),
// otherwise falls back to local disk (served via the documents download route).

import fs from 'node:fs';
import { v2 as cloudinary } from 'cloudinary';
import { config } from '../config/env.js';

let configured = false;
function ensureCloudinary() {
  if (configured || !config.cloudinary.configured) return config.cloudinary.configured;
  cloudinary.config({
    cloud_name: config.cloudinary.cloudName,
    api_key: config.cloudinary.apiKey,
    api_secret: config.cloudinary.apiSecret,
  });
  configured = true;
  return true;
}

export const usingCloudinary = () => config.cloudinary.configured;

// Stores an uploaded multer file. Returns { url, publicId, provider }.
// `file` is a multer file (disk storage: has .path, .filename, .originalname, .mimetype).
export async function storeUpload(file, subfolder = 'documents') {
  if (ensureCloudinary()) {
    const res = await cloudinary.uploader.upload(file.path, {
      folder: `${config.cloudinary.folder}/${subfolder}`,
      resource_type: 'auto',
      use_filename: true,
      unique_filename: true,
    });
    // Remove the local temp copy after uploading to Cloudinary
    try { fs.unlinkSync(file.path); } catch { /* ignore */ }
    return { url: res.secure_url, publicId: res.public_id, provider: 'cloudinary' };
  }
  // Local fallback — file already saved on disk by multer
  return { url: null, publicId: null, provider: 'local' };
}

// Deletes a stored file (Cloudinary by publicId, or local by filename).
export async function deleteStored({ publicId, localPath }) {
  if (publicId && ensureCloudinary()) {
    try { await cloudinary.uploader.destroy(publicId, { resource_type: 'auto' }); } catch { /* ignore */ }
  }
  if (localPath) {
    try { fs.existsSync(localPath) && fs.unlinkSync(localPath); } catch { /* ignore */ }
  }
}
