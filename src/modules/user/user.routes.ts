import { Router } from "express";
import { validate } from "../../middlewares/validate.js";
import { userController } from "./user.controller.js";
import { createUserSchema, listUsersQuerySchema, updateUserSchema, userIdParamSchema } from "./user.schema.js";

const router = Router();

router.get("/", validate({ query: listUsersQuerySchema }), userController.list);
router.get("/:id", validate({ params: userIdParamSchema }), userController.getById);
router.post("/", validate({ body: createUserSchema }), userController.create);
router.patch("/:id", validate({ params: userIdParamSchema, body: updateUserSchema }), userController.update);
router.delete("/:id", validate({ params: userIdParamSchema }), userController.remove);

export default router;
