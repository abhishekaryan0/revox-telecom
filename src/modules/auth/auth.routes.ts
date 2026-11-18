import { Router } from "express";
import rateLimit from "express-rate-limit";
import { authController } from "./auth.controller.js";
import { validate } from "../../middlewares/validate.js";
import { authenticate } from "../../middlewares/auth.js";
import {
  loginSchema,
  changePasswordSchema,
  refreshTokenSchema,
} from "./auth.schema.js";

const router = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many sign-in attempts from this IP. Please try again after 15 minutes.",
  },
});

router.post("/login", loginLimiter, validate({ body: loginSchema }), (req, res, next) => {
  authController.login(req, res).catch(next);
});

router.post("/logout", (req, res, next) => {
  authController.logout(req, res).catch(next);
});

router.post("/refresh", validate({ body: refreshTokenSchema }), (req, res, next) => {
  authController.refresh(req, res).catch(next);
});

router.get("/me", authenticate, (req, res, next) => {
  authController.me(req, res).catch(next);
});

router.post(
  "/change-password",
  authenticate,
  validate({ body: changePasswordSchema }),
  (req, res, next) => {
    authController.changePassword(req, res).catch(next);
  },
);

export default router;
