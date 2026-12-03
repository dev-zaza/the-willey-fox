import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  UseGuards,
  ParseUUIDPipe,
  BadRequestException,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { FamiliesService } from './families.service';
import { CreateFamilyDto } from './dto/create-family.dto';
import { UpdateFamilyDto } from './dto/update-family.dto';
import { AddMemberDto } from './dto/add-member.dto';
import { AddQrToFamilyDto } from './dto/add-qr-to-family.dto';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

class AcceptFamilyInviteDto {
  @IsString()
  @MinLength(16)
  token: string;
}

@ApiBearerAuth('JWT')
@ApiTags('families')
@Controller('families')
@UseGuards(AuthGuard('jwt'))
export class FamiliesController {
  constructor(private readonly familiesService: FamiliesService) {}

  @Post()
  async create(@CurrentUser() user: { id: string; tier?: string }, @Body() dto: CreateFamilyDto) {
    return this.familiesService.create(user.id, dto.name, user.tier ?? 'free');
  }

  @Get()
  async list(@CurrentUser('id') userId: string) {
    return this.familiesService.listForUser(userId);
  }

  @Post('invite/accept')
  async acceptInvite(
    @CurrentUser('id') userId: string,
    @Body() dto: AcceptFamilyInviteDto,
  ) {
    return this.familiesService.acceptInvite(dto.token, userId);
  }

  @Get(':id')
  async getById(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) familyId: string,
  ) {
    return this.familiesService.getById(familyId, userId);
  }

  @Patch(':id')
  async rename(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) familyId: string,
    @Body() dto: UpdateFamilyDto,
  ) {
    return this.familiesService.rename(familyId, userId, dto.name);
  }

  @Post(':id/members')
  async addMember(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) familyId: string,
    @Body() dto: AddMemberDto,
  ) {
    if (dto.email) {
      return this.familiesService.addMemberByEmail(familyId, userId, dto.email);
    }
    if (dto.userId) {
      return this.familiesService.addMember(familyId, userId, dto.userId);
    }
    throw new BadRequestException('Provide either userId or email');
  }

  @Delete(':id/members/:userId')
  async removeMember(
    @CurrentUser('id') requesterId: string,
    @Param('id', ParseUUIDPipe) familyId: string,
    @Param('userId', ParseUUIDPipe) targetUserId: string,
  ) {
    await this.familiesService.removeMember(familyId, requesterId, targetUserId);
    return { success: true };
  }

  @Delete(':id/invites/:inviteId')
  async cancelInvite(
    @CurrentUser('id') requesterId: string,
    @Param('id', ParseUUIDPipe) familyId: string,
    @Param('inviteId', ParseUUIDPipe) inviteId: string,
  ) {
    await this.familiesService.cancelInvite(familyId, requesterId, inviteId);
    return { success: true };
  }

  @Post(':id/qr-codes')
  async addQrToFamily(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) familyId: string,
    @Body() dto: AddQrToFamilyDto,
  ) {
    await this.familiesService.addQrToFamily(familyId, userId, dto.qrCodeId);
    return { success: true };
  }

  @Delete(':id/qr-codes/:qrCodeId')
  async removeQrFromFamily(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) familyId: string,
    @Param('qrCodeId', ParseUUIDPipe) qrCodeId: string,
  ) {
    await this.familiesService.removeQrFromFamily(familyId, userId, qrCodeId);
    return { success: true };
  }

  @Delete(':id')
  async deleteFamily(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) familyId: string,
  ) {
    await this.familiesService.deleteFamily(familyId, userId);
    return { success: true };
  }
}
