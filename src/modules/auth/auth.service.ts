import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { prisma } from "../../lib/prisma.js";
import { env } from "../../config/env.js";
import { ApiError } from "../../utils/api-error.js";
import type { AuthUser } from "../../types/express.d.js";
import type { LoginInput, ChangePasswordInput } from "./auth.schema.js";

interface AccessTokenPayload {
  sub: string;
  email: string;
  name: string;
  role: AuthUser["role"];
  status: AuthUser["status"];
}

interface RefreshTokenPayload {
  sub: string;
  sessionId: string;
}

export class AuthService {
  private generateAccessToken(user: AuthUser): string {
    const payload: AccessTokenPayload = {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      status: user.status,
    };
    return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
      expiresIn: env.ACCESS_TOKEN_EXPIRES_IN as jwt.SignOptions["expiresIn"],
    });
  }

  private generateRefreshToken(userId: string, sessionId: string): string {
    const payload: RefreshTokenPayload = {
      sub: userId,
      sessionId,
    };
    return jwt.sign(payload, env.JWT_REFRESH_SECRET, {
      expiresIn: env.REFRESH_TOKEN_EXPIRES_IN as jwt.SignOptions["expiresIn"],
    });
  }

  private parseDurationMs(duration: string): number {
    const match = duration.match(/^(\d+)([smhd])$/);
    if (!match || !match[1] || !match[2]) return 7 * 24 * 60 * 60 * 1000;
    const value = parseInt(match[1], 10);
    const unit = match[2];
    switch (unit) {
      case "s":
        return value * 1000;
      case "m":
        return value * 60 * 1000;
      case "h":
        return value * 60 * 60 * 1000;
      case "d":
        return value * 24 * 60 * 60 * 1000;
      default:
        return 7 * 24 * 60 * 60 * 1000;
    }
  }

  async login(
    input: LoginInput,
    meta: { ipAddress?: string; userAgent?: string },
  ) {
    const email = input.email.toLowerCase();

    const user = await prisma.user.findUnique({
      where: { email },
    });

    if (!user) {
      await prisma.auditLog.create({
        data: {
          action: "AUTH_LOGIN_FAILED",
          details: `Failed login attempt for unknown email: ${email}`,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
      throw ApiError.unauthorized("Invalid email or password");
    }

    if (user.status !== "ACTIVE") {
      await prisma.auditLog.create({
        data: {
          userId: user.id,
          action: "AUTH_LOGIN_BLOCKED",
          details: `Attempted login on non-active account (status: ${user.status})`,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
      throw ApiError.forbidden("Account is suspended or inactive. Contact Super Admin.");
    }

    const isMatch = await bcrypt.compare(input.password, user.passwordHash);
    if (!isMatch) {
      await prisma.auditLog.create({
        data: {
          userId: user.id,
          action: "AUTH_LOGIN_FAILED",
          details: "Invalid password supplied",
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
      throw ApiError.unauthorized("Invalid email or password");
    }

    const authUser: AuthUser = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
      avatar: user.avatar,
      phone: user.phone,
    };

    // Create session record
    const refreshExpiresAt = new Date(Date.now() + this.parseDurationMs(env.REFRESH_TOKEN_EXPIRES_IN));
    const session = await prisma.session.create({
      data: {
        userId: user.id,
        token: `tmp-${Date.now()}-${Math.random()}`,
        userAgent: meta.userAgent,
        ipAddress: meta.ipAddress,
        expiresAt: refreshExpiresAt,
      },
    });

    const accessToken = this.generateAccessToken(authUser);
    const refreshToken = this.generateRefreshToken(user.id, session.id);

    // Save actual refresh token to session
    await prisma.session.update({
      where: { id: session.id },
      data: { token: refreshToken },
    });

    // Update last login timestamp
    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    await prisma.auditLog.create({
      data: {
        userId: user.id,
        action: "AUTH_LOGIN",
        details: `Successful sign-in by ${user.name} (${user.role})`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });

    return {
      user: authUser,
      accessToken,
      refreshToken,
      remember: input.remember,
    };
  }

  async logout(
    refreshToken?: string,
    meta?: { ipAddress?: string; userAgent?: string; userId?: string },
  ) {
    if (refreshToken) {
      try {
        const decoded = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET) as RefreshTokenPayload;
        await prisma.session.deleteMany({
          where: {
            OR: [
              { id: decoded.sessionId },
              { token: refreshToken },
            ],
          },
        });
      } catch {
        // Token verification failed or already expired, still proceed
      }
    }

    if (meta?.userId) {
      await prisma.auditLog.create({
        data: {
          userId: meta.userId,
          action: "AUTH_LOGOUT",
          details: "User logged out",
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    }

    return { message: "Logged out successfully" };
  }

  async refresh(
    refreshToken: string,
    meta: { ipAddress?: string; userAgent?: string },
  ) {
    if (!refreshToken) {
      throw ApiError.unauthorized("Refresh token is required");
    }

    let decoded: RefreshTokenPayload;
    try {
      decoded = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET) as RefreshTokenPayload;
    } catch {
      throw ApiError.unauthorized("Refresh token is expired or invalid");
    }

    const session = await prisma.session.findUnique({
      where: { id: decoded.sessionId },
      include: { user: true },
    });

    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      throw ApiError.unauthorized("Session has expired or was revoked. Please sign in again.");
    }

    const user = session.user;
    if (user.status !== "ACTIVE") {
      throw ApiError.forbidden("Account is no longer active");
    }

    const authUser: AuthUser = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
      avatar: user.avatar,
      phone: user.phone,
    };

    // Issue new access token
    const newAccessToken = this.generateAccessToken(authUser);

    // Optionally rotate refresh token
    const newRefreshToken = this.generateRefreshToken(user.id, session.id);
    await prisma.session.update({
      where: { id: session.id },
      data: {
        token: newRefreshToken,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });

    return {
      user: authUser,
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
    };
  }

  async getProfile(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user || user.status !== "ACTIVE") {
      throw ApiError.unauthorized("User not found or account inactive");
    }

    const authUser: AuthUser = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
      avatar: user.avatar,
      phone: user.phone,
    };

    return {
      user: authUser,
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt,
    };
  }

  async changePassword(
    userId: string,
    input: ChangePasswordInput,
    meta: { ipAddress?: string; userAgent?: string },
  ) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw ApiError.notFound("User not found");
    }

    const isMatch = await bcrypt.compare(input.currentPassword, user.passwordHash);
    if (!isMatch) {
      throw ApiError.badRequest("Current password is incorrect");
    }

    const newPasswordHash = await bcrypt.hash(input.newPassword, 12);

    await prisma.user.update({
      where: { id: userId },
      data: { passwordHash: newPasswordHash },
    });

    // Revoke all existing sessions to enforce security across devices
    await prisma.session.deleteMany({
      where: { userId },
    });

    // Create a new session for the current client
    const refreshExpiresAt = new Date(Date.now() + this.parseDurationMs(env.REFRESH_TOKEN_EXPIRES_IN));
    const newSession = await prisma.session.create({
      data: {
        userId: user.id,
        token: `tmp-${Date.now()}`,
        userAgent: meta.userAgent,
        ipAddress: meta.ipAddress,
        expiresAt: refreshExpiresAt,
      },
    });

    const authUser: AuthUser = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
      avatar: user.avatar,
      phone: user.phone,
    };

    const newAccessToken = this.generateAccessToken(authUser);
    const newRefreshToken = this.generateRefreshToken(user.id, newSession.id);

    await prisma.session.update({
      where: { id: newSession.id },
      data: { token: newRefreshToken },
    });

    await prisma.auditLog.create({
      data: {
        userId,
        action: "AUTH_PASSWORD_CHANGE",
        details: "Password was changed successfully. All previous sessions revoked.",
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });

    return {
      message: "Password changed successfully",
      user: authUser,
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
    };
  }
}

export const authService = new AuthService();
