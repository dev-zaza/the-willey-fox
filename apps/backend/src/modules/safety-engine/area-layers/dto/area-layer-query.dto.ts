import { IsInt, IsNumber, IsOptional, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class AreaLayerQueryDto {
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng!: number;

  /** Search radius in metres around the point. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(200)
  @Max(5000)
  radius?: number;
}
