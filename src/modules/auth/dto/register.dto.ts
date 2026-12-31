import { PickType } from '@nestjs/mapped-types';
import { CreateUserDto } from '../../user/dto/create.dto';

/** Sign-up is public, so the role and approval fields are left out: only an admin can set them. */
export class RegisterDto extends PickType(CreateUserDto, ['username', 'name', 'email', 'password', 'phone'] as const) {}
