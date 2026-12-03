import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NotificationsModule } from '../notifications/notifications.module';
import { UsersService } from './users.service';
import { UsersController } from './users.controller';
import { R2StorageService } from './r2-storage.service';

@Module({
  imports: [ConfigModule, NotificationsModule],
  controllers: [UsersController],
  providers: [UsersService, R2StorageService],
  exports: [UsersService, R2StorageService],
})
export class UsersModule {}
