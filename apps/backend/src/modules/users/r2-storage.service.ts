import { Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import sharp from 'sharp';

@Injectable()
export class R2StorageService {
  private readonly logger = new Logger(R2StorageService.name);
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly publicUrl: string;

  constructor(configService: ConfigService) {
    const accountId = configService.getOrThrow<string>('R2_ACCOUNT_ID');
    const accessKeyId = configService.getOrThrow<string>('R2_ACCESS_KEY_ID');
    const secretAccessKey = configService.getOrThrow<string>('R2_SECRET_ACCESS_KEY');
    this.bucket = configService.getOrThrow<string>('R2_BUCKET_NAME');
    this.publicUrl = configService.getOrThrow<string>('R2_PUBLIC_URL').replace(/\/$/, '');

    this.client = new S3Client({
      region: 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId, secretAccessKey },
    });
  }

  async uploadAvatar(buffer: Buffer, userId: string): Promise<string> {
    const key = `avatars/user_${userId}.webp`;
    const body = await sharp(buffer)
      .rotate()
      .resize(400, 400, { fit: 'cover', position: 'attention' })
      .webp({ quality: 85 })
      .toBuffer();
    return this.putObject(key, body, 'image/webp');
  }

  async uploadReportPhoto(buffer: Buffer, reportId: string): Promise<string> {
    const key = `report-photos/report_${reportId}.webp`;
    const body = await this.resizePhoto(buffer, 1200);
    return this.putObject(key, body, 'image/webp');
  }

  /** Person/item photo attached to a tag (not the QR sticker PNG). */
  async uploadQrPhoto(buffer: Buffer, qrCodeId: string): Promise<string> {
    const key = `qr-photos/qr_${qrCodeId}.webp`;
    const body = await this.resizePhoto(buffer, 800);
    return this.putObject(key, body, 'image/webp');
  }

  /** Upload pre-processed bytes (used by Cloudinary → R2 migration). */
  async uploadRaw(
    key: string,
    buffer: Buffer,
    contentType = 'application/octet-stream',
  ): Promise<string> {
    return this.putObject(key, buffer, contentType);
  }

  private async resizePhoto(buffer: Buffer, maxEdge: number): Promise<Buffer> {
    return sharp(buffer)
      .rotate()
      .resize(maxEdge, maxEdge, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 85 })
      .toBuffer();
  }

  private async putObject(key: string, body: Buffer, contentType: string): Promise<string> {
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
          CacheControl: 'public, max-age=31536000, immutable',
        }),
      );
      return `${this.publicUrl}/${key}`;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`R2 upload failed for ${key}: ${message}`);
      if (key.startsWith('avatars/')) {
        throw new InternalServerErrorException('AVATAR_UPLOAD_FAILED');
      }
      throw new InternalServerErrorException('PHOTO_UPLOAD_FAILED');
    }
  }
}
