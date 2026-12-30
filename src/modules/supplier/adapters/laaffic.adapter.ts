import crypto from "node:crypto";
import {
  ISupplierAdapter,
  ConnectionTestResult,
  SupplierBalanceResult,
  SendSmsPayload,
  SendSmsResult,
} from "./supplier.adapter.interface.js";

export class LaafficAdapter implements ISupplierAdapter {
  private formatUrl(baseUrl: string, path: string): string {
    const cleanBase = (baseUrl || "https://api.laaffic.com")
      .trim()
      .replace(/\/+$/, "")
      .replace(/\/v3$/i, "");
    const cleanPath = path.startsWith("/") ? path : `/${path}`;
    return `${cleanBase}${cleanPath}`;
  }

  private buildHeaders(apiKey: string, apiSecret: string): Record<string, string> {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const sign = crypto
      .createHash("md5")
      .update(`${apiKey}${apiSecret}${timestamp}`)
      .digest("hex");

    return {
      "Content-Type": "application/json;charset=UTF-8",
      Accept: "application/json",
      "Api-Key": apiKey,
      Timestamp: timestamp,
      Sign: sign,
    };
  }

  async testConnection(
    baseUrl: string,
    credentials: { username?: string; password?: string; apiKey?: string }
  ): Promise<ConnectionTestResult> {
    const startTime = Date.now();
    const apiKey = credentials.apiKey || credentials.username || "";
    const apiSecret = credentials.password || "";

    if (!apiKey || !apiSecret) {
      return {
        success: false,
        statusCode: 400,
        latencyMs: 0,
        status: "DISCONNECTED",
        message: "Laaffic HTTP API requires both API Key and API Secret.",
      };
    }

    try {
      const endpoint = this.formatUrl(baseUrl, "/v3/getBalance");
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000);

      const response = await fetch(endpoint, {
        method: "GET",
        headers: this.buildHeaders(apiKey, apiSecret),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);
      const latencyMs = Date.now() - startTime;
      const data: any = await response.json().catch(() => ({}));

      if (response.ok && String(data?.status) === "0") {
        return {
          success: true,
          statusCode: 200,
          latencyMs,
          status: "CONNECTED",
          message: `Laaffic HTTP API connected. Balance: ${data.balance ?? 0} (Gift: ${data.gift ?? 0}, Credit: ${data.credit ?? 0})`,
          details: data,
        };
      }

      return {
        success: false,
        statusCode: response.status,
        latencyMs,
        status: "DISCONNECTED",
        message: data?.reason || `Laaffic returned status=${data?.status ?? response.status}`,
        details: data,
      };
    } catch (err: any) {
      const latencyMs = Date.now() - startTime;
      const isTimeout = err?.name === "AbortError";
      return {
        success: false,
        statusCode: isTimeout ? 504 : 500,
        latencyMs,
        status: "DISCONNECTED",
        message: isTimeout ? "Laaffic connection timed out after 8s" : `Connection failed: ${err.message}`,
      };
    }
  }

  async getBalance(
    baseUrl: string,
    credentials: { username?: string; password?: string; apiKey?: string }
  ): Promise<SupplierBalanceResult> {
    const apiKey = credentials.apiKey || credentials.username || "";
    const apiSecret = credentials.password || "";

    if (!apiKey || !apiSecret) {
      return {
        success: false,
        balance: 0,
        currency: "USD",
        error: "Missing Laaffic API Key or API Secret",
      };
    }

    try {
      const endpoint = this.formatUrl(baseUrl, "/v3/getBalance");
      const response = await fetch(endpoint, {
        method: "GET",
        headers: this.buildHeaders(apiKey, apiSecret),
      });

      const data: any = await response.json().catch(() => ({}));

      if (response.ok && String(data?.status) === "0") {
        return {
          success: true,
          balance: parseFloat(data.balance) || 0,
          currency: "USD",
          rawResponse: data,
        };
      }

      return {
        success: false,
        balance: 0,
        currency: "USD",
        error: data?.reason || `Laaffic error status ${data?.status ?? response.status}`,
        rawResponse: data,
      };
    } catch (err: any) {
      return {
        success: false,
        balance: 0,
        currency: "USD",
        error: err.message,
      };
    }
  }

  async sendSms(
    baseUrl: string,
    credentials: { username?: string; password?: string; apiKey?: string; metadata?: any },
    payload: SendSmsPayload
  ): Promise<SendSmsResult> {
    const apiKey = credentials.apiKey || credentials.username || "";
    const apiSecret = credentials.password || "";

    if (!apiKey || !apiSecret) {
      return {
        success: false,
        statusCode: 400,
        errorMessage: "Missing Laaffic API Key or API Secret",
      };
    }

    try {
      const endpoint = this.formatUrl(baseUrl, "/v3/sendSms");
      const numbers = (Array.isArray(payload.to) ? payload.to : [payload.to])
        .map((n) => String(n).replace(/^\+/, "").trim())
        .filter(Boolean)
        .join(",");

      const appId =
        credentials.metadata?.appId ||
        (credentials.apiKey && credentials.username && credentials.username !== apiKey
          ? credentials.username
          : "");

      const body: Record<string, any> = {
        numbers,
        content: payload.content,
        trackClicks: 0,
      };

      if (appId) {
        body.appId = String(appId).trim();
      }
      if (payload.senderId) {
        body.senderId = payload.senderId;
      }

      const response = await fetch(endpoint, {
        method: "POST",
        headers: this.buildHeaders(apiKey, apiSecret),
        body: JSON.stringify(body),
      });

      const text = await response.text();
      let data: any;
      try {
        data = JSON.parse(text);
      } catch {
        data = { raw: text };
      }

      const isSuccess = response.ok && String(data?.status) === "0" && Number(data?.success ?? 1) > 0;
      const supplierMessageId = data?.array?.[0]?.msgId || undefined;

      return {
        success: isSuccess,
        statusCode: response.status,
        supplierMessageId,
        rawResponse: data,
        errorMessage: isSuccess
          ? undefined
          : data?.reason || `Laaffic error status=${data?.status ?? response.status}`,
      };
    } catch (err: any) {
      return {
        success: false,
        statusCode: 500,
        errorMessage: err.message,
      };
    }
  }
}
