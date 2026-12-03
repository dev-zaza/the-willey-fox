/**
 * One-time migration: copy Cloudinary-hosted avatars / report photos / tag photos to R2
 * and rewrite DB URLs.
 *
 * Run (from safetag/):
 *   pnpm --filter @safetag/backend migrate:r2
 *
 * Requires DATABASE_URL + R2_* env vars. Dry-run with MIGRATE_R2_DRY_RUN=1.
 */
import { resolve } from 'path';
import { config } from 'dotenv';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { eq, like } from 'drizzle-orm';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import sharp from 'sharp';
import { users } from '../database/schema/users.schema';
import { reports } from '../database/schema/reports.schema';
import { qrCodes } from '../database/schema/qr-codes.schema';

config({ path: resolve(__dirname, '../../../../.env') });
config({ path: resolve(__dirname, '../../.env') });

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
  const db = drizzle(sql, { schema: { users, reports, qrCodes } });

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

  const avatarRows = await db
    .select({ id: users.id, avatarUrl: users.avatarUrl })
    .from(users)
    .where(like(users.avatarUrl, `%${CLOUDINARY_HOST}%`));

  for (const row of avatarRows) {
    if (!isCloudinaryUrl(row.avatarUrl)) {
      skipped += 1;
      continue;
    }
    try {
      const raw = await download(row.avatarUrl);
      const body = await sharp(raw)
        .rotate()
        .resize(400, 400, { fit: 'cover', position: 'attention' })
        .webp({ quality: 85 })
        .toBuffer();
      const key = `avatars/user_${row.id}.webp`;
      const nextUrl = await put(key, body);
      if (!dryRun) {
        await db.update(users).set({ avatarUrl: nextUrl, updatedAt: new Date() }).where(eq(users.id, row.id));
      }
      migrated += 1;
      console.log(`avatar ${row.id} → ${nextUrl}`);
    } catch (error) {
      failed += 1;
      console.error(`avatar ${row.id} failed:`, error instanceof Error ? error.message : error);
    }
  }

  const reportRows = await db
    .select({ id: reports.id, photoUrl: reports.photoUrl })
    .from(reports)
    .where(like(reports.photoUrl, `%${CLOUDINARY_HOST}%`));

  for (const row of reportRows) {
    if (!isCloudinaryUrl(row.photoUrl)) {
      skipped += 1;
      continue;
    }
    try {
      const raw = await download(row.photoUrl);
      const body = await sharp(raw)
        .rotate()
        .resize(1200, 1200, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 85 })
        .toBuffer();
      const key = `report-photos/report_${row.id}.webp`;
      const nextUrl = await put(key, body);
      if (!dryRun) {
        await db
          .update(reports)
          .set({ photoUrl: nextUrl, updatedAt: new Date() })
          .where(eq(reports.id, row.id));
      }
      migrated += 1;
      console.log(`report ${row.id} → ${nextUrl}`);
    } catch (error) {
      failed += 1;
      console.error(`report ${row.id} failed:`, error instanceof Error ? error.message : error);
    }
  }

  const qrRows = await db
    .select({ id: qrCodes.id, photoUrl: qrCodes.photoUrl })
    .from(qrCodes)
    .where(like(qrCodes.photoUrl, `%${CLOUDINARY_HOST}%`));

  for (const row of qrRows) {
    if (!isCloudinaryUrl(row.photoUrl)) {
      skipped += 1;
      continue;
    }
    try {
      const raw = await download(row.photoUrl);
      const body = await sharp(raw)
        .rotate()
        .resize(800, 800, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 85 })
        .toBuffer();
      const key = `qr-photos/qr_${row.id}.webp`;
      const nextUrl = await put(key, body);
      if (!dryRun) {
        await db
          .update(qrCodes)
          .set({ photoUrl: nextUrl, updatedAt: new Date() })
          .where(eq(qrCodes.id, row.id));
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
