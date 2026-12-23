import { ApiProperty } from "@nestjs/swagger";
import { Role } from "@prisma/client";
import { Transform } from "class-transformer";
import { IsByteLength, IsEmail, IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, MinLength } from "class-validator";

const trim = ({ value }: { value: unknown }) => (typeof value === "string" ? value.trim() : value);
const trimAndLower = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim().toLowerCase() : value;

export class NewAccountDto {
  @ApiProperty({ type: String, format: "email" })
  @Transform(trimAndLower)
  @IsEmail()
  email!: string;

  // bcrypt ignores everything after 72 bytes.
  @ApiProperty({ type: String, minLength: 8, description: "At most 72 bytes" })
  @IsString()
  @MinLength(8)
  @IsByteLength(0, 72, { message: "password must be at most 72 bytes" })
  password!: string;

  @ApiProperty({ type: String, maxLength: 100 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  @Matches(/^\P{Cc}*$/u, { message: "name must not contain control characters" })
  name!: string;
}

const SIGNUP_ROLES = [Role.CUSTOMER, Role.PROFESSIONAL] as const;

export class SignupDto extends NewAccountDto {
  @ApiProperty({ enum: SIGNUP_ROLES })
  @IsIn(SIGNUP_ROLES)
  role!: (typeof SIGNUP_ROLES)[number];
}

/** Does not check the email or password rules, because older accounts did not have to meet them. */
export class LoginDto {
  @ApiProperty({ type: String })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  @Matches(/^\P{Cc}*$/u, { message: "email must not contain control characters" })
  email!: string;

  @ApiProperty({ type: String })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  password!: string;
}

export class RefreshDto {
  @ApiProperty({ type: String })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  refreshToken!: string;
}

export class LogoutDto {
  @ApiProperty({ type: String, required: false, description: "Works after the access token has expired" })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  refreshToken?: string;
}

export class TokensResponse {
  @ApiProperty({ type: String })
  accessToken!: string;

  @ApiProperty({ type: String, description: "Replaced on every refresh. Store the new one each time" })
  refreshToken!: string;

  @ApiProperty({ type: Number, description: "Seconds until the access token expires" })
  expiresIn!: number;
}

/** The signed-in user's own account. Never use it for other users: it has their email and phone. */
export class AccountResponse {
  @ApiProperty({ type: String })
  id!: string;

  @ApiProperty({ type: String, nullable: true })
  name!: string | null;

  @ApiProperty({ type: String, nullable: true })
  email!: string | null;

  @ApiProperty({ enum: Role, enumName: "Role" })
  role!: Role;

  @ApiProperty({ type: String, nullable: true })
  image!: string | null;

  @ApiProperty({ type: String, nullable: true })
  phone!: string | null;
}

export class AuthResponse extends TokensResponse {
  @ApiProperty({ type: AccountResponse })
  user!: AccountResponse;
}
