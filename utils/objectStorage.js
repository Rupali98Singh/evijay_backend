import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

let client;

export const isS3Configured = () =>
  Boolean(process.env.AWS_S3_BUCKET && process.env.AWS_REGION);

const getS3Client = () => {
  if (!isS3Configured()) {
    throw new Error("Cloud file storage is not configured. Set AWS_S3_BUCKET and AWS_REGION.");
  }
  if (!client) {
    client = new S3Client({
      region: process.env.AWS_REGION,
      ...(process.env.AWS_S3_ENDPOINT ? { endpoint: process.env.AWS_S3_ENDPOINT } : {}),
      forcePathStyle: process.env.AWS_S3_FORCE_PATH_STYLE === "true",
    });
  }
  return client;
};

export const uploadToS3 = async ({ key, file }) =>
  getS3Client().send(
    new PutObjectCommand({
      Bucket: process.env.AWS_S3_BUCKET,
      Key: key,
      Body: file.buffer,
      ContentType: file.mimetype,
    })
  );

export const removeFromS3 = async (key) =>
  getS3Client().send(
    new DeleteObjectCommand({ Bucket: process.env.AWS_S3_BUCKET, Key: key })
  );

export const getS3DownloadUrl = async ({ key, fileName, contentType }) => {
  const safeName = encodeURIComponent(fileName).replace(/['()*]/g, (character) =>
    `%${character.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return getSignedUrl(
    getS3Client(),
    new GetObjectCommand({
      Bucket: process.env.AWS_S3_BUCKET,
      Key: key,
      ResponseContentType: contentType,
      ResponseContentDisposition: `inline; filename*=UTF-8''${safeName}`,
    }),
    { expiresIn: 300 }
  );
};
