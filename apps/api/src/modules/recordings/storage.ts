/**
 * Object-storage abstraction for recordings.
 *
 * Phase 3 ships an S3-compatible driver (works against MinIO locally + AWS
 * / R2 / GCS-with-S3-mode in production). The interface is deliberately
 * tiny: producers push files via LiveKit's egress S3 sink — Aurora only
 * needs read-side operations (signed URLs, head, delete).
 *
 * The driver is constructed once in `app.ts` and decorated onto the
 * Fastify instance.
 */
import { GetObjectCommand, HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export interface SignedUrlOptions {
  /** Seconds the URL stays valid for. Default: 1 hour. */
  expiresIn?: number;
  /** Override Content-Disposition (e.g. attachment for downloads). */
  responseContentDisposition?: string;
}

export interface ObjectMetadata {
  contentLength?: number;
  contentType?: string;
  lastModified?: Date;
}

export interface StorageDriver {
  /**
   * Build a presigned GET URL for the given object key.
   * Returns a URL the customer / browser can fetch directly.
   */
  signedPlaybackUrl(key: string, opts?: SignedUrlOptions): Promise<string>;
  /** Read the object's metadata without downloading the body. */
  head(key: string): Promise<ObjectMetadata | null>;
  /** Bucket the driver is rooted at (informational). */
  bucket(): string;
}

export interface S3StorageOptions {
  endpoint: string;
  region: string;
  accessKey: string;
  secretKey: string;
  bucket: string;
  /** MinIO and most non-AWS S3 servers need path-style addressing. */
  forcePathStyle?: boolean;
}

export class S3StorageDriver implements StorageDriver {
  private readonly client: S3Client;

  constructor(private readonly opts: S3StorageOptions) {
    this.client = new S3Client({
      endpoint: opts.endpoint,
      region: opts.region,
      credentials: { accessKeyId: opts.accessKey, secretAccessKey: opts.secretKey },
      // MinIO + alt providers; safe to leave on for AWS too.
      forcePathStyle: opts.forcePathStyle ?? true,
    });
  }

  bucket(): string {
    return this.opts.bucket;
  }

  async signedPlaybackUrl(key: string, opts: SignedUrlOptions = {}): Promise<string> {
    const cmd = new GetObjectCommand({
      Bucket: this.opts.bucket,
      Key: key,
      ResponseContentDisposition: opts.responseContentDisposition,
    });
    return getSignedUrl(this.client, cmd, { expiresIn: opts.expiresIn ?? 3600 });
  }

  async head(key: string): Promise<ObjectMetadata | null> {
    try {
      const out = await this.client.send(
        new HeadObjectCommand({ Bucket: this.opts.bucket, Key: key }),
      );
      return {
        contentLength: out.ContentLength,
        contentType: out.ContentType,
        lastModified: out.LastModified,
      };
    } catch (err) {
      const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (e.$metadata?.httpStatusCode === 404 || e.name === 'NotFound') return null;
      throw err;
    }
  }
}

/** Parse a `s3://bucket/key` URL OR a full http(s) URL into a key. */
export function objectKeyFromUrl(url: string, bucket: string): string {
  if (url.startsWith('s3://')) {
    const stripped = url.slice('s3://'.length);
    const slash = stripped.indexOf('/');
    return slash > 0 ? stripped.slice(slash + 1) : stripped;
  }
  // Best-effort: take the path after the bucket segment.
  try {
    const u = new URL(url);
    const parts = u.pathname.split('/').filter(Boolean);
    const idx = parts.indexOf(bucket);
    if (idx >= 0) return parts.slice(idx + 1).join('/');
    return parts.join('/');
  } catch {
    return url;
  }
}
