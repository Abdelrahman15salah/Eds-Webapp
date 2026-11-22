import { config } from "../config/env.js";
import { getStorage } from "./storage/index.js";

const THUMB_URL_TTL = 60 * 60; // covers a browsing session; the image itself stays in a private bucket

export const thumbnailUrl = async (course) => {
  if (!course.thumbnail?.key) return null;
  return getStorage().createDownloadUrl({
    key: course.thumbnail.key,
    fileName: "thumbnail." + course.thumbnail.ext,
    contentType: course.thumbnail.mimeType,
    inline: true,
    expiresIn: THUMB_URL_TTL,
  });
};

export const uploadTtl = () => config.storage.uploadUrlTtlSeconds;
