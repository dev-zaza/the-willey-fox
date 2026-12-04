/**
 * One-time migration: copy Cloudinary-hosted avatars / report photos / tag photos to R2
 * and rewrite DB URLs.
 *
 * Local:
 *   pnpm --filter @safetag/backend migrate:r2
 *
 * Dokploy terminal (from /app):
 *   MIGRATE_R2_DRY_RUN=1 pnpm --filter @safetag/backend migrate:r2
 *   pnpm --filter @safetag/backend migrate:r2
 *
 * Requires DATABASE_URL + R2_* env vars. Dry-run with MIGRATE_R2_DRY_RUN=1.
 */
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import sharp from 'sharp';
import postgres from 'postgres';

const dryRun = process.env.MIGRATE_R2_DRY_RUN === '1';
const CLOUDINARY_HOST = 'res.cloudinary.com';

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function isCloudinaryUrl(url: string | null | undefined): url is string {
  return Boolean(url && url.includes(CLOUDINARY_HOST));
}

async function download(url: string): Promise<Buffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed ${res.status}: ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

async function main() {
  const databaseUrl = requireEnv('DATABASE_URL');
  const accountId = requireEnv('R2_ACCOUNT_ID');
  const accessKeyId = requireEnv('R2_ACCESS_KEY_ID');
  const secretAccessKey = requireEnv('R2_SECRET_ACCESS_KEY');
  const bucket = requireEnv('R2_BUCKET_NAME');
  const publicUrl = requireEnv('R2_PUBLIC_URL').replace(/\/$/, '');

  const client = new S3Client({
    region: 'auto',
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
  });

  const sql = postgres(databaseUrl, { max: 1 });

  async function put(key: string, body: Buffer): Promise<string> {
    if (!dryRun) {
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: body,
          ContentType: 'image/webp',
          CacheControl: 'public, max-age=31536000, immutable',
        }),
      );
    }
    return `${publicUrl}/${key}`;
  }

  let migrated = 0;
  let skipped = 0;
  let failed = 0;

  const avatarRows = await sql<{ id: string; avatar_url: string | null }[]>`
    SELECT id, avatar_url FROM users
    WHERE avatar_url LIKE ${'%' + CLOUDINARY_HOST + '%'}
  `;

  for (const row of avatarRows) {
    if (!isCloudinaryUrl(row.avatar_url)) {
      skipped += 1;
      continue;
    }
    try {
      const raw = await download(row.avatar_url);
      const body = await sharp(raw)
        .rotate()
        .resize(400, 400, { fit: 'cover', position: 'attention' })
        .webp({ quality: 85 })
        .toBuffer();
      const key = `avatars/user_${row.id}.webp`;
      const nextUrl = await put(key, body);
      if (!dryRun) {
        await sql`
          UPDATE users
          SET avatar_url = ${nextUrl}, updated_at = NOW()
          WHERE id = ${row.id}::uuid
        `;
      }
      migrated += 1;
      console.log(`avatar ${row.id} → ${nextUrl}`);
    } catch (error) {
      failed += 1;
      console.error(`avatar ${row.id} failed:`, error instanceof Error ? error.message : error);
    }
  }

  const reportRows = await sql<{ id: string; photo_url: string | null }[]>`
    SELECT id, photo_url FROM reports
    WHERE photo_url LIKE ${'%' + CLOUDINARY_HOST + '%'}
  `;

  for (const row of reportRows) {
    if (!isCloudinaryUrl(row.photo_url)) {
      skipped += 1;
      continue;
    }
    try {
      const raw = await download(row.photo_url);
      const body = await sharp(raw)
        .rotate()
        .resize(1200, 1200, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 85 })
        .toBuffer();
      const key = `report-photos/report_${row.id}.webp`;
      const nextUrl = await put(key, body);
      if (!dryRun) {
        await sql`
          UPDATE reports
          SET photo_url = ${nextUrl}, updated_at = NOW()
          WHERE id = ${row.id}::uuid
        `;
      }
      migrated += 1;
      console.log(`report ${row.id} → ${nextUrl}`);
    } catch (error) {
      failed += 1;
      console.error(`report ${row.id} failed:`, error instanceof Error ? error.message : error);
    }
  }

  const qrRows = await sql<{ id: string; photo_url: string | null }[]>`
    SELECT id, photo_url FROM qr_codes
    WHERE photo_url LIKE ${'%' + CLOUDINARY_HOST + '%'}
  `;

  for (const row of qrRows) {
    if (!isCloudinaryUrl(row.photo_url)) {
      skipped += 1;
      continue;
    }
    try {
      const raw = await download(row.photo_url);
      const body = await sharp(raw)
        .rotate()
        .resize(800, 800, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 85 })
        .toBuffer();
      const key = `qr-photos/qr_${row.id}.webp`;
      const nextUrl = await put(key, body);
      if (!dryRun) {
        await sql`
          UPDATE qr_codes
          SET photo_url = ${nextUrl}, updated_at = NOW()
          WHERE id = ${row.id}::uuid
        `;
      }
      migrated += 1;
      console.log(`qr photo ${row.id} → ${nextUrl}`);
    } catch (error) {
      failed += 1;
      console.error(`qr photo ${row.id} failed:`, error instanceof Error ? error.message : error);
    }
  }

  console.log(
    `\nDone${dryRun ? ' (dry-run)' : ''}. migrated=${migrated} skipped=${skipped} failed=${failed}`,
  );
  await sql.end({ timeout: 5 });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
