import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { ApiError } from "../utils/api-error.js";
import { authService } from "../modules/auth/auth.service.js";
import { setAuthCookies } from "../modules/auth/auth.controller.js";
import type { AuthUser } from "../types/express.d.js";
import type { Role } from "../generated/prisma/enums.js";

export const authenticate = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const authHeader = req.headers.authorization;
  const headerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7)
    : undefined;
  const cookieAccessToken = req.cookies?.access_token;
  const accessToken = headerToken || cookieAccessToken;

  // 1. Try validating existing access token
  if (accessToken) {
    try {
      const decoded = jwt.verify(accessToken, env.JWT_ACCESS_SECRET) as {
        sub: string;
        email: string;
        name: string;
        role: Role;
        status: AuthUser["status"];
      };

      req.user = {
        id: decoded.sub,
        email: decoded.email,
        name: decoded.name,
        role: decoded.role,
        status: decoded.status,
      };

      return next();
    } catch {
      // Access token invalid or expired, fall through to refresh check
    }
  }

  // 2. If access token failed/missing, attempt transparent refresh using refresh_token cookie
  const refreshToken = req.cookies?.refresh_token;
  if (refreshToken) {
    try {
      const ipAddress = req.ip || req.socket.remoteAddress;
      const userAgent = req.headers["user-agent"];

      const refreshed = await authService.refresh(refreshToken, {
        ipAddress,
        userAgent,
      });

      setAuthCookies(res, refreshed.accessToken, refreshed.refreshToken, true);
      req.user = refreshed.user;

      return next();
    } catch {
      // Refresh token also failed
    }
  }

  return next(
    ApiError.unauthorized("Authentication required. Please sign in to access this resource."),
  );
};

export const requireRole = (...allowedRoles: Role[]) => {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(ApiError.unauthorized("Authentication required"));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        ApiError.forbidden(
          `Access denied. Role '${req.user.role}' is not authorized to perform this action.`,
        ),
      );
    }

    next();
  };
};
