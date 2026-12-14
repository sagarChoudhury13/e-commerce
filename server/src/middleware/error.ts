import type { Request, Response, NextFunction } from 'express';
import { HttpException, ErrorCode } from '../exception/root.ts';

const isProduction = process.env.NODE_ENV === "production";

export const errorMiddleware = (
  err: Error,
  req: Request,
  res: Response,
  next: NextFunction
) => {
  if (res.headersSent) {
    return next(err);
  }

  if (err instanceof HttpException) {
    if (err.statusCode >= 500) {
      console.error(err);
    }
    // Include the detail payload only for validation errors (safe Zod
    // issues) or outside production; never leak internals in production.
    const includeErrors = !isProduction || err.statusCode === 422;
    return res.status(err.statusCode).json({
      success: false,
      message: err.message,
      errorCode: err.errorCode,
      ...(includeErrors ? { error: err.errors } : {}),
    });
  }

  // Non-HTTP errors: map known client-caused failures, hide the rest.
  const code = (err as { code?: string }).code;
  let status = 500;
  let message = "An unexpected error occurred";
  let errorCode: ErrorCode = ErrorCode.INTERNAL_EXCEPTION;
  let errorDetail: unknown = err.message;

  if (code === "P2002") {
    status = 409;
    message = "Resource already exists";
    errorCode = ErrorCode.CONFLICT;
  } else if (code === "P2025") {
    status = 404;
    message = "Resource not found";
    errorCode = ErrorCode.RESOURCE_NOT_FOUND;
  } else if (code === "P2003") {
    status = 409;
    message = "Resource is referenced by other records";
    errorCode = ErrorCode.CONFLICT;
  } else if (err.name === "ZodError") {
    status = 422;
    message = "Validation failed";
    errorCode = ErrorCode.UNPROCESSABLE_ENTITY;
    errorDetail = (err as { issues?: unknown }).issues;
  } else if (err.name === "JsonWebTokenError" || err.name === "TokenExpiredError") {
    status = 401;
    message = "Unauthorized";
    errorCode = ErrorCode.UNAUTHORIZED;
  } else if ((err as { type?: string }).type === "entity.parse.failed") {
    status = 400;
    message = "Malformed JSON in request body";
    errorCode = ErrorCode.UNPROCESSABLE_ENTITY;
  }

  if (status >= 500) {
    console.error(err);
  }

  const includeErrors = !isProduction || status === 422;
  return res.status(status).json({
    success: false,
    message,
    errorCode,
    ...(includeErrors ? { error: errorDetail } : {}),
  });
};
