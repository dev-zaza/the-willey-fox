import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AreaLayerController } from './area-layer.controller';
import { AreaLayerService, DEFAULT_AREA_LAYER_DIR } from './area-layer.service';

describe('AreaLayerController (HTTP)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AreaLayerController],
      providers: [{ provide: AreaLayerService, useValue: new AreaLayerService(DEFAULT_AREA_LAYER_DIR) }],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns layer data for a point inside a city (Tokyo centre)', async () => {
    const res = await request(app.getHttpServer())
      .get('/safety-engine/area-layers')
      .query({ lat: 35.6762, lng: 139.6503, radius: 1609 })
      .expect(200);

    expect(res.body.city).toBe('Tokyo');
    expect(res.body.available).toBe(true);
    expect(res.body.radiusMetres).toBe(1609);
  });

  it('defaults the radius when omitted', async () => {
    const res = await request(app.getHttpServer())
      .get('/safety-engine/area-layers')
      .query({ lat: 35.6762, lng: 139.6503 })
      .expect(200);

    expect(res.body.radiusMetres).toBe(1609);
  });

  it('returns an empty result outside every layer', async () => {
    const res = await request(app.getHttpServer())
      .get('/safety-engine/area-layers')
      .query({ lat: 0, lng: 0 })
      .expect(200);

    expect(res.body.city).toBeNull();
    expect(res.body.categories).toEqual([]);
  });

  it('rejects latitude outside -90..90', async () => {
    await request(app.getHttpServer())
      .get('/safety-engine/area-layers')
      .query({ lat: 91, lng: 0 })
      .expect(400);
  });

  it('rejects a radius outside 200..5000 metres', async () => {
    await request(app.getHttpServer())
      .get('/safety-engine/area-layers')
      .query({ lat: 35.6762, lng: 139.6503, radius: 50 })
      .expect(400);
  });

  it('rejects missing coordinates', async () => {
    await request(app.getHttpServer()).get('/safety-engine/area-layers').query({ lat: 35.6 }).expect(400);
  });
});
