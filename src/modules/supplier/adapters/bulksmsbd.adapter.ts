import {
  ISupplierAdapter,
  ConnectionTestResult,
  SupplierBalanceResult,
  SendSmsPayload,
  SendSmsResult,
} from "./supplier.adapter.interface.js";

export class BulkSmsBdAdapter implements ISupplierAdapter {
  private formatUrl(baseUrl: string, path: string): string {
    const cleanBase = baseUrl.trim().replace(/\/+$/, "");
    const cleanPath = path.startsWith("/") ? path : `/${path}`;
    return `${cleanBase}${cleanPath}`;
  }

  async testConnection(
    baseUrl: string,
    credentials: { username?: string; password?: string; apiKey?: string }
  ): Promise<ConnectionTestResult> {
    const startTime = Date.now();
    const apiKey = credentials.apiKey || credentials.password || "";

    if (!apiKey) {
      return {
        success: false,
        statusCode: 400,
        latencyMs: 0,
        status: "DISCONNECTED",
        message: "BulkSMSBD requires a valid API key.",
      };
    }

    try {
      const endpoint = this.formatUrl(baseUrl || "https://isms.bulksmsbd.info", "/api/checkbalance");
      const url = new URL(endpoint);
      url.searchParams.set("api_key", apiKey);

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000);

      const response = await fetch(url.toString(), {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });

      clearTimeout(timeoutId);
      const latencyMs = Date.now() - startTime;
      const data: any = await response.json();

      if (response.ok && (data?.status === "Success" || Number(data?.status_code) === 200)) {
        return {
          success: true,
          statusCode: 200,
          latencyMs,
          status: "CONNECTED",
          message: `BulkSMSBD connection active. Live Balance: ${data.balance} BDT (Phone: ${data.phone})`,
          details: data,
        };
      }

      return {
        success: false,
        statusCode: Number(data?.status_code) || response.status,
        latencyMs,
        status: "DISCONNECTED",
        message: data?.error_message || data?.status || `BulkSMSBD returned HTTP ${response.status}`,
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
        message: isTimeout ? "BulkSMSBD connection timed out after 8s" : `Connection failed: ${err.message}`,
      };
    }
  }

  async getBalance(
    baseUrl: string,
    credentials: { username?: string; password?: string; apiKey?: string }
  ): Promise<SupplierBalanceResult> {
    const apiKey = credentials.apiKey || credentials.password || "";
    if (!apiKey) {
      return {
        success: false,
        balance: 0,
        currency: "BDT",
        error: "Missing BulkSMSBD API key",
      };
    }

    try {
      const endpoint = this.formatUrl(baseUrl || "https://isms.bulksmsbd.info", "/api/checkbalance");
      const url = new URL(endpoint);
      url.searchParams.set("api_key", apiKey);

      const response = await fetch(url.toString(), {
        method: "GET",
        headers: { Accept: "application/json" },
      });

      const data: any = await response.json();

      if (response.ok && (data?.status === "Success" || Number(data?.status_code) === 200)) {
        return {
          success: true,
          balance: parseFloat(data.balance) || 0,
          currency: "BDT",
          rawResponse: data,
        };
      }

      return {
        success: false,
        balance: 0,
        currency: "BDT",
        error: data?.error_message || data?.status || `Error status ${response.status}`,
        rawResponse: data,
      };
    } catch (err: any) {
      return {
        success: false,
        balance: 0,
        currency: "BDT",
        error: err.message,
      };
    }
  }

  async sendSms(
    baseUrl: string,
    credentials: { username?: string; password?: string; apiKey?: string },
    payload: SendSmsPayload
  ): Promise<SendSmsResult> {
    const apiKey = credentials.apiKey || credentials.password || "";
    if (!apiKey) {
      return {
        success: false,
        statusCode: 400,
        errorMessage: "Missing BulkSMSBD API key",
      };
    }

    try {
      const endpoint = this.formatUrl(baseUrl || "https://isms.bulksmsbd.info", "/api/sendsms");
      const phone = Array.isArray(payload.to) ? payload.to.join("+") : payload.to;
      const isUnicode = /[^\u0000-\u007F]/.test(payload.content);

      const formData = new URLSearchParams();
      formData.set("api_key", apiKey);
      formData.set("type", isUnicode ? "unicode" : "text");
      formData.set("phone", phone);
      formData.set("senderid", payload.senderId || "8809604903051");
      formData.set("message", payload.content);

      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: formData.toString(),
      });

      const text = await response.text();
      let data: any;
      try {
        data = JSON.parse(text);
      } catch {
        data = { raw: text };
      }

      const isSuccess = response.ok && (data?.status === "Success" || Number(data?.status_code) === 200);

      return {
        success: isSuccess,
        statusCode: response.status,
        supplierMessageId: data?.message_id || data?.id || undefined,
        rawResponse: data,
        errorMessage: isSuccess ? undefined : (data?.error_message || data?.message || text),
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
