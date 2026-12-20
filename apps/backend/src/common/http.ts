import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';

export const IS_PUBLIC = 'isPublic';
/** Every route needs a session unless it is marked with this. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export interface Principal {
  userId: string;
  sessionId: string;
}

/** The ID the request was logged under. */
export const RequestId = createParamDecorator(
  (_data: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<{ requestId?: string }>().requestId,
);

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<{ principal: Principal }>().principal,
);
