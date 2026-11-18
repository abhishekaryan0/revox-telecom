import { Request, Response, NextFunction } from "express";
import { networkOverviewService } from "./network-overview.service.js";

export const networkOverviewController = {
  async getTopology(_req: Request, res: Response, next: NextFunction) {
    try {
      const data = await networkOverviewService.getTopology();
      res.json({
        success: true,
        message: "Network overview topology loaded successfully",
        data,
      });
    } catch (err) {
      next(err);
    }
  },
};
