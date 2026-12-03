import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '../../../common/decorators/public.decorator';
import { AreaLayerService } from './area-layer.service';
import { AreaLayerQueryDto } from './dto/area-layer-query.dto';
import type { AreaLayerLookupResult } from './area-layer.types';

@ApiTags('safety-engine')
@Controller('safety-engine')
export class AreaLayerController {
  constructor(private readonly areaLayers: AreaLayerService) {}

  /** Crime counts from the pre-built static layers for a point. Public, like area-summary. */
  @Public()
  @Get('area-layers')
  getAreaLayer(@Query() query: AreaLayerQueryDto): Promise<AreaLayerLookupResult> {
    return this.areaLayers.lookup(query.lat, query.lng, query.radius);
  }
}
