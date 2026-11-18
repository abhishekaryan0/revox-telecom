import { Request, Response } from "express";
import { prisma } from "../../lib/prisma.js";
import { sendSuccess } from "../../utils/api-response.js";
import { ApiError } from "../../utils/api-error.js";

export const customerAccountController = {
  /**
   * GET /api/v1/account/balance
   */
  async getBalance(req: Request, res: Response) {
    const customer = req.customer;
    if (!customer) throw ApiError.unauthorized("Authentication required");

    const wallet = await prisma.customerWallet.findUnique({
      where: { customerId: customer.id },
    });

    const balance = wallet ? Number(wallet.balance) : 0;
    const creditLimit = Number(customer.creditLimit || 0);
    const reservedBalance = wallet ? Number(wallet.reservedBalance) : 0;
    const availableCredit = balance + creditLimit - reservedBalance;

    sendSuccess(res, {
      customer_code: customer.customerCode,
      currency: wallet?.currency || customer.billingCurrency,
      balance,
      credit_limit: creditLimit,
      reserved_balance: reservedBalance,
      available_credit: availableCredit,
    });
  },

  /**
   * GET /api/v1/account/profile
   */
  async getProfile(req: Request, res: Response) {
    const customer = req.customer;
    if (!customer) throw ApiError.unauthorized("Authentication required");

    sendSuccess(res, {
      customer_code: customer.customerCode,
      name: customer.displayName,
      company: customer.companyName || customer.displayName,
      country: customer.country,
      connection_type: customer.connectionType,
      maximum_tps: customer.maximumTPS,
      status: customer.accountStatus,
      billing_currency: customer.billingCurrency,
      allowed_permissions: customer.apiConfiguration?.allowedPermissions || [
        "SEND_SMS",
        "QUERY_STATUS",
        "QUERY_BALANCE",
        "QUERY_PROFILE",
      ],
      created_at: customer.createdAt,
    });
  },
};
