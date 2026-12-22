import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppConfig, AuthConfig, EmailConfig, SmsConfig } from '@config/configuration';
import { StorageModule } from '@common/storage/storage.module';
import { AuditLogModule } from '@common/audit/audit-log.module';

import { User } from './entities/user.entity';
import { ProviderProfile } from './entities/provider-profile.entity';
import { VerificationDocument } from './entities/verification-document.entity';
import { RefreshToken } from './entities/refresh-token.entity';
import { PasswordResetToken } from './entities/password-reset-token.entity';
import { AdminInvite } from './entities/admin-invite.entity';
import { Permission } from './entities/permission.entity';
import { AdminRole } from './entities/admin-role.entity';
import { AdminRolePermission } from './entities/admin-role-permission.entity';
import { UserAdminRole } from './entities/user-admin-role.entity';

import { UserRepository } from './repositories/user.repository';
import { ProviderProfileRepository } from './repositories/provider-profile.repository';
import { VerificationDocumentRepository } from './repositories/verification-document.repository';
import { PasswordResetTokenRepository } from './repositories/password-reset-token.repository';
import { AdminInviteRepository } from './repositories/admin-invite.repository';
import { PermissionRepository } from './repositories/permission.repository';
import { AdminRoleRepository } from './repositories/admin-role.repository';
import { AdminRolePermissionRepository } from './repositories/admin-role-permission.repository';
import { UserAdminRoleRepository } from './repositories/user-admin-role.repository';

import { AuthService } from './services/auth.service';
import { TokenService } from './services/token.service';
import { OtpService } from './services/otp.service';
import { UsersService } from './services/users.service';
import { ProviderProfileService } from './services/provider-profile.service';
import { VerificationDocumentsService } from './services/verification-documents.service';
import { PermissionsService } from './services/permissions.service';
import { ConsoleSmsSender, SMS_SENDER } from './services/sms-sender.port';
import { ConsoleEmailSender, EMAIL_SENDER } from './services/email-sender.port';
import { ResendEmailSender } from './services/resend-email-sender';
import { TwilioSmsSender } from './services/twilio-sms-sender';

import { AuthController } from './controllers/auth.controller';
import { UsersController } from './controllers/users.controller';
import { ProvidersController } from './controllers/providers.controller';
import { AdminProvidersController } from './controllers/admin-providers.controller';
import { AdminUsersController } from './controllers/admin-users.controller';
import { AdminTeamController } from './controllers/admin-team.controller';
import { AdminPermissionsController } from './controllers/admin-permissions.controller';

import { JwtStrategy } from './strategies/jwt.strategy';
import { IsSelfOrAdminPolicy } from './policies/is-self-or-admin.policy';

/**
 * Everything Identity owns — auth, users, provider verification — is
 * exported only as services (AuthService, UsersService...), never as
 * repositories or entities. Other modules (Catalog needs `providerId`,
 * Booking needs `renterId`) hold a foreign key, not an import of Identity's
 * internals. This is the module-boundary rule from docs/ARCHITECTURE.md §1
 * enforced in code, not just prose.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      User,
      ProviderProfile,
      VerificationDocument,
      RefreshToken,
      PasswordResetToken,
      AdminInvite,
      Permission,
      AdminRole,
      AdminRolePermission,
      UserAdminRole,
    ]),
    StorageModule,
    AuditLogModule,
    PassportModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const auth = configService.get<AuthConfig>('auth')!; // guaranteed by validation.schema.ts
        return { secret: auth.accessSecret, signOptions: { expiresIn: auth.accessExpiresIn } };
      },
    }),
  ],
  controllers: [
    AuthController,
    UsersController,
    ProvidersController,
    AdminProvidersController,
    AdminUsersController,
    AdminTeamController,
    AdminPermissionsController,
  ],
  providers: [
    UserRepository,
    ProviderProfileRepository,
    VerificationDocumentRepository,
    PasswordResetTokenRepository,
    AdminInviteRepository,
    PermissionRepository,
    AdminRoleRepository,
    AdminRolePermissionRepository,
    UserAdminRoleRepository,
    AuthService,
    TokenService,
    OtpService,
    UsersService,
    ProviderProfileService,
    VerificationDocumentsService,
    PermissionsService,
    JwtStrategy,
    IsSelfOrAdminPolicy,
    {
      provide: SMS_SENDER,
      useFactory: (configService: ConfigService) => {
        const sms = configService.get<SmsConfig>('sms')!;
        return sms.twilioAccountSid && sms.twilioAuthToken && sms.twilioFromNumber
          ? new TwilioSmsSender(sms)
          : new ConsoleSmsSender();
      },
      inject: [ConfigService],
    },
    {
      provide: EMAIL_SENDER,
      useFactory: (configService: ConfigService) => {
        const email = configService.get<EmailConfig>('email')!;
        const frontendUrl = configService.get<AppConfig>('app')!.frontendUrl;
        return email.resendApiKey
          ? new ResendEmailSender(email, frontendUrl)
          : new ConsoleEmailSender();
      },
      inject: [ConfigService],
    },
  ],
  exports: [AuthService, UsersService, ProviderProfileService, PermissionsService, EMAIL_SENDER],
})
export class IdentityModule {}
