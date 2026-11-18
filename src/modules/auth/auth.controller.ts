import type { Request, Response } from "express";
import { authService } from "./auth.service.js";
import { sendSuccess } from "../../utils/api-response.js";
import { isProd } from "../../config/env.js";
import type { LoginInput, ChangePasswordInput } from "./auth.schema.js";

const ACCESS_COOKIE_NAME = "access_token";
const REFRESH_COOKIE_NAME = "refresh_token";

export function setAuthCookies(
  res: Response,
  accessToken: string,
  refreshToken: string,
  remember = true,
) {
  // 15 minutes for access token
  res.cookie(ACCESS_COOKIE_NAME, accessToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge: 15 * 60 * 1000,
  });

  // 7 days (or session if remember is false) for refresh token
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge: remember ? 7 * 24 * 60 * 60 * 1000 : undefined,
  });
}

export function clearAuthCookies(res: Response) {
  res.clearCookie(ACCESS_COOKIE_NAME, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
  });
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
  });
}

export class AuthController {
  async login(req: Request, res: Response) {
    const input = req.body as LoginInput;
    const ipAddress = req.ip || req.socket.remoteAddress;
    const userAgent = req.headers["user-agent"];

    const result = await authService.login(input, { ipAddress, userAgent });

    setAuthCookies(res, result.accessToken, result.refreshToken, result.remember);

    return sendSuccess(
      res,
      {
        user: result.user,
      },
      "Sign-in successful",
      200,
    );
  }

  async logout(req: Request, res: Response) {
    const refreshToken =
      req.cookies?.[REFRESH_COOKIE_NAME] || req.body?.refreshToken;
    const ipAddress = req.ip || req.socket.remoteAddress;
    const userAgent = req.headers["user-agent"];
    const userId = req.user?.id;

    await authService.logout(refreshToken, { ipAddress, userAgent, userId });

    clearAuthCookies(res);

    return sendSuccess(res, { loggedOut: true }, "Logged out successfully", 200);
  }

  async refresh(req: Request, res: Response) {
    const refreshToken =
      req.cookies?.[REFRESH_COOKIE_NAME] || req.body?.refreshToken;
    const ipAddress = req.ip || req.socket.remoteAddress;
    const userAgent = req.headers["user-agent"];

    const result = await authService.refresh(refreshToken, {
      ipAddress,
      userAgent,
    });

    setAuthCookies(res, result.accessToken, result.refreshToken, true);

    return sendSuccess(
      res,
      {
        user: result.user,
      },
      "Session refreshed",
      200,
    );
  }

  async me(req: Request, res: Response) {
    const userId = req.user!.id;
    const profile = await authService.getProfile(userId);

    return sendSuccess(res, profile, "Profile retrieved", 200);
  }

  async changePassword(req: Request, res: Response) {
    const userId = req.user!.id;
    const input = req.body as ChangePasswordInput;
    const ipAddress = req.ip || req.socket.remoteAddress;
    const userAgent = req.headers["user-agent"];

    const result = await authService.changePassword(userId, input, {
      ipAddress,
      userAgent,
    });

    setAuthCookies(res, result.accessToken, result.refreshToken, true);

    return sendSuccess(
      res,
      {
        user: result.user,
      },
      result.message,
      200,
    );
  }
}

export const authController = new AuthController();
