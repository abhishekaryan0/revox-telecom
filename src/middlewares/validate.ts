import type { RequestHandler } from "express";
import { z, type ZodType } from "zod";
import { ApiError } from "../utils/api-error.js";

type Schemas = {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
};

/**
 * Validates req.body / req.query / req.params against Zod schemas.
 * Parsed (coerced) values are stored on res.locals.validated and body is replaced.
 */
export const validate =
  (schemas: Schemas): RequestHandler =>
  (req, res, next) => {
    const validated: Record<string, unknown> = {};

    for (const key of ["body", "query", "params"] as const) {
      const schema = schemas[key];
      if (!schema) continue;
      const result = schema.safeParse(req[key]);
      if (!result.success) {
        return next(ApiError.badRequest("Validation failed", z.flattenError(result.error)));
      }
      validated[key] = result.data;
    }

    if (validated.body !== undefined) req.body = validated.body;
    res.locals.validated = validated;
    next();
  };
