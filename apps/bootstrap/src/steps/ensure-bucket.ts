/**
 * Create the recordings bucket on first boot. Replaces the old `minio-init`
 * shell-script container, which depended on the `mc` CLI being available
 * and on shell quoting that broke under different docker configs.
 *
 * Idempotent: HeadBucket → if 404, CreateBucket. Safe across re-runs.
 *
 * Region defaults to `us-east-1` because MinIO doesn't validate the value
 * but the AWS SDK requires *something*.
 */
import {
  CreateBucketCommand,
  HeadBucketCommand,
  PutBucketPolicyCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { log } from '../log.js';

export interface BucketConfig {
  endpoint: string;
  region: string;
  accessKey: string;
  secretKey: string;
  bucket: string;
}

export async function ensureBucket(cfg: BucketConfig): Promise<void> {
  const s3 = new S3Client({
    endpoint: cfg.endpoint,
    region: cfg.region,
    credentials: { accessKeyId: cfg.accessKey, secretAccessKey: cfg.secretKey },
    forcePathStyle: true,
  });

  let exists = false;
  try {
    await s3.send(new HeadBucketCommand({ Bucket: cfg.bucket }));
    exists = true;
  } catch (err) {
    const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    if (status !== 404 && status !== undefined && status !== 400) {
      // 400 from MinIO means "bucket name not found in this account" → still treat as missing.
      throw err;
    }
  }

  if (!exists) {
    await s3.send(new CreateBucketCommand({ Bucket: cfg.bucket }));
    log.ok(`bucket "${cfg.bucket}" created`);
  } else {
    log.ok(`bucket "${cfg.bucket}" already present`);
  }

  // Default policy: deny anonymous, allow only presigned reads (Aurora's playback flow).
  // We DON'T set anonymous-read here. Recordings should always be served via signed URLs.
  // Keeping this commented as documentation; uncomment if a deployment needs public links.
  //
  // await s3.send(new PutBucketPolicyCommand({
  //   Bucket: cfg.bucket,
  //   Policy: JSON.stringify({ Version: '2012-10-17', Statement: [...] }),
  // }));
  void PutBucketPolicyCommand; // keep import stable
}
