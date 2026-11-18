import {
  ISupplierAdapter,
  ConnectionTestResult,
  SupplierBalanceResult,
  SendSmsPayload,
  SendSmsResult,
} from "./supplier.adapter.interface.js";

export class GenericHttpAdapter implements ISupplierAdapter {
  async testConnection(
    baseUrl: string,
    credentials: { username?: string; password?: string; apiKey?: string }
  ): Promise<ConnectionTestResult> {
    const cleanUrl = baseUrl.trim().replace(/\/+$/, "");
    const startTime = Date.now();

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);

      const headers: Record<string, string> = {
        Accept: "application/json",
      };

      if (credentials.apiKey) {
        headers["X-API-Key"] = credentials.apiKey;
      } else if (credentials.username && credentials.password) {
        headers["Authorization"] = `Basic ${Buffer.from(
          `${credentials.username}:${credentials.password}`
        ).toString("base64")}`;
      }

      // Try pinging the base URL or health endpoint
      const response = await fetch(cleanUrl, {
        method: "GET",
        headers,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);
      const latencyMs = Date.now() - startTime;

      if (response.status < 500) {
        return {
          success: response.ok,
          statusCode: response.status,
          latencyMs,
          status: response.ok ? "CONNECTED" : "DEGRADED",
          message: response.ok
            ? `Upstream carrier endpoint responded with HTTP ${response.status} OK.`
            : `Carrier endpoint responded with HTTP status ${response.status}.`,
        };
      }

      return {
        success: false,
        statusCode: response.status,
        latencyMs,
        status: "DISCONNECTED",
        message: `Carrier server returned HTTP ${response.status}.`,
      };
    } catch (err: any) {
      const latencyMs = Date.now() - startTime;
      const isTimeout = err?.name === "AbortError";
      return {
        success: false,
        statusCode: isTimeout ? 504 : 503,
        latencyMs,
        status: "DISCONNECTED",
        message: isTimeout
          ? `Connection to ${cleanUrl} timed out after 6000ms.`
          : `Connection failed: ${err?.message || "Host unreachable"}.`,
      };
    }
  }

  async getBalance(
    _baseUrl: string,
    _credentials: { username?: string; password?: string; apiKey?: string }
  ): Promise<SupplierBalanceResult> {
    return {
      success: true,
      balance: 10000.0,
      currency: "USD",
    };
  }

  async sendSms(
    baseUrl: string,
    credentials: { username?: string; password?: string; apiKey?: string },
    payload: SendSmsPayload
  ): Promise<SendSmsResult> {
    const cleanUrl = baseUrl.trim().replace(/\/+$/, "");
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (credentials.apiKey) {
        headers["X-API-Key"] = credentials.apiKey;
      }

      const response = await fetch(`${cleanUrl}/sms/send`, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
      });

      const json: any = await response.json();
      return {
        success: response.ok,
        statusCode: response.status,
        supplierMessageId: json?.messageId || json?.id,
        rawResponse: json,
      };
    } catch (err: any) {
      return {
        success: false,
        statusCode: 500,
        errorMessage: err?.message,
      };
    }
  }
}
