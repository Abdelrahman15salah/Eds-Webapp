import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { config } from "../../config/env.js";

// Cloudflare R2 through its S3-compatible API. The bucket must stay PRIVATE:
// browsers upload and download only through short-lived signed URLs.
let client;
const s3 = () =>
  (client ??= new S3Client({
    region: "auto",
    endpoint: `https://${config.storage.accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: config.storage.accessKeyId, secretAccessKey: config.storage.secretAccessKey },
  }));

const notFound = (e) => e?.name === "NotFound" || e?.name === "NoSuchKey" || e?.$metadata?.httpStatusCode === 404;

export const r2Storage = {
  name: "r2",

  async createUploadUrl({ key, contentType, size, expiresIn }) {
    // Content-Type and Content-Length are signed, so the upload must match what was validated.
    const url = await getSignedUrl(
      s3(),
      new PutObjectCommand({ Bucket: config.storage.bucket, Key: key, ContentType: contentType, ContentLength: size }),
      { expiresIn, signableHeaders: new Set(["content-type", "content-length"]) },
    );
    return { method: "PUT", url, headers: { "Content-Type": contentType } };
  },

  async head(key, sniffBytes = 16) {
    try {
      const h = await s3().send(new HeadObjectCommand({ Bucket: config.storage.bucket, Key: key }));
      const part = await s3().send(
        new GetObjectCommand({ Bucket: config.storage.bucket, Key: key, Range: `bytes=0-${sniffBytes - 1}` }),
      );
      const firstBytes = Buffer.from(await part.Body.transformToByteArray());
      return { size: h.ContentLength, contentType: h.ContentType, firstBytes };
    } catch (e) {
      if (notFound(e)) return null;
      throw e;
    }
  },

  async createDownloadUrl({ key, fileName, contentType, inline, expiresIn }) {
    const disp = `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(fileName ?? "file")}`;
    return getSignedUrl(
      s3(),
      new GetObjectCommand({
        Bucket: config.storage.bucket,
        Key: key,
        ResponseContentDisposition: disp,
        ...(contentType ? { ResponseContentType: contentType } : {}),
      }),
      { expiresIn },
    );
  },

  // Server-side read/write (used to build view-only page images).
  async get(key) {
    try {
      const r = await s3().send(new GetObjectCommand({ Bucket: config.storage.bucket, Key: key }));
      return Buffer.from(await r.Body.transformToByteArray());
    } catch (e) {
      if (notFound(e)) return null;
      throw e;
    }
  },

  async put(key, buffer, contentType) {
    await s3().send(new PutObjectCommand({ Bucket: config.storage.bucket, Key: key, Body: buffer, ContentType: contentType }));
  },

  async remove(key) {
    await s3().send(new DeleteObjectCommand({ Bucket: config.storage.bucket, Key: key }));
  },
};
