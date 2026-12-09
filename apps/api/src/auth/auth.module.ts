import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { OtpService } from './otp.service';
import { TokenService } from './token.service';
import { AuthGuard } from './auth.guard';
import { BusinessMemberGuard } from './business-member.guard';
import { NotificationModule } from '../notification/notification.module';

@Global()
@Module({
  imports: [JwtModule.register({}), NotificationModule],
  controllers: [AuthController],
  providers: [AuthService, OtpService, TokenService, AuthGuard, BusinessMemberGuard],
  exports: [TokenService, OtpService, AuthGuard, BusinessMemberGuard],
})
export class AuthModule {}
