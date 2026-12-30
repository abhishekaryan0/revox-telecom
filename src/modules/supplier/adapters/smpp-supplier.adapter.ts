import smpp from "smpp";
import { prisma } from "../../../lib/prisma.js";
import { logger } from "../../../utils/logger.js";
import { dlrRetryEngine } from "../../dlr-retry/dlr-retry.engine.js";
import {
  ISupplierAdapter,
  ConnectionTestResult,
  SupplierBalanceResult,
  SendSmsPayload,
  SendSmsResult,
} from "./supplier.adapter.interface.js";

interface PooledSmppSession {
  key: string;
  host: string;
  port: number;
  systemId: string;
  session: any;
  bound: boolean;
  connectingPromise: Promise<any> | null;
}

const sessionPool = new Map<string, PooledSmppSession>();

function parseSmppEndpoint(baseUrl: string, fallbackPort = 2775): { host: string; port: number } {
  const raw = (baseUrl || "").trim();
  if (!raw) return { host: "localhost", port: fallbackPort };
  try {
    const parsed = new URL(raw.includes("://") ? raw : `smpp://${raw}`);
    return {
      host: parsed.hostname || "localhost",
      port: parsed.port ? parseInt(parsed.port, 10) : fallbackPort,
    };
  } catch {
    const [h, p] = raw.split(":");
    return {
      host: h || "localhost",
      port: p && !Number.isNaN(Number(p)) ? parseInt(p, 10) : fallbackPort,
    };
  }
}

function parseDlrShortMessage(text: string): {
  supplierMessageId?: string;
  rawStatus?: string;
  errCode?: string;
} {
  const idMatch = text.match(/id:([^\s]+)/i);
  const statMatch = text.match(/stat:([^\s]+)/i);
  const errMatch = text.match(/err:([^\s]+)/i);
  return {
    supplierMessageId: idMatch?.[1],
    rawStatus: statMatch?.[1],
    errCode: errMatch?.[1],
  };
}

async function handleInboundUpstreamDlr(pdu: any, poolKey: string) {
  try {
    const rawShortMsg =
      Buffer.isBuffer(pdu.short_message)
        ? pdu.short_message.toString("utf8")
        : typeof pdu.short_message?.message === "string"
        ? pdu.short_message.message
        : Buffer.isBuffer(pdu.short_message?.message)
        ? pdu.short_message.message.toString("utf8")
        : String(pdu.short_message || "");

    const parsed = parseDlrShortMessage(rawShortMsg);
    const receiptedId =
      typeof pdu.receipted_message_id === "string"
        ? pdu.receipted_message_id
        : Buffer.isBuffer(pdu.receipted_message_id)
        ? pdu.receipted_message_id.toString("utf8").replace(/\0/g, "")
        : undefined;

    const supplierMessageId = parsed.supplierMessageId || receiptedId;
    const rawStatus = parsed.rawStatus || (pdu.message_state === 2 ? "DELIVRD" : pdu.message_state === 5 ? "UNDELIV" : "UNKNOWN");

    if (!supplierMessageId) return;

    const msg = await prisma.customerMessage.findFirst({
      where: { supplierMessageId },
      select: { id: true, messageId: true, supplierId: true },
    });

    if (!msg || !msg.supplierId) return;

    await dlrRetryEngine.ingestSupplierDlr({
      supplierId: msg.supplierId,
      messageId: msg.messageId,
      supplierMessageId,
      rawStatus,
      rawErrorCode: parsed.errCode || null,
      rawPayload: {
        source: "SMPP_DELIVER_SM",
        poolKey,
        short_message: rawShortMsg,
      },
    });
  } catch (err: any) {
    logger.warn("SmppSupplierAdapter", "Failed to process upstream deliver_sm DLR", {
      poolKey,
      error: err?.message || String(err),
    });
  }
}

async function getOrBindSession(
  host: string,
  port: number,
  systemId: string,
  password: string,
  timeoutMs = 8000
): Promise<any> {
  const key = `${host}:${port}:${systemId}`;
  let entry = sessionPool.get(key);

  if (entry?.bound && entry.session) {
    return entry.session;
  }

  if (entry?.connectingPromise) {
    return entry.connectingPromise;
  }

  const connectingPromise = new Promise<any>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      sessionPool.delete(key);
      reject(new Error(`SMPP bind timed out after ${timeoutMs}ms (${host}:${port})`));
    }, timeoutMs);

    try {
      const session: any = smpp.connect(
        {
          url: `smpp://${host}:${port}`,
          auto_enquire_link_period: 30000,
        },
        () => {
          session.bind_transceiver(
            {
              system_id: systemId,
              password,
              interface_version: 0x34,
            },
            (pdu: any) => {
              if (settled) return;
              clearTimeout(timer);
              if (pdu.command_status === 0) {
                settled = true;
                const boundEntry: PooledSmppSession = {
                  key,
                  host,
                  port,
                  systemId,
                  session,
                  bound: true,
                  connectingPromise: null,
                };
                sessionPool.set(key, boundEntry);
                logger.info("SmppSupplierAdapter", `Bound transceiver to ${host}:${port} (${systemId})`);
                resolve(session);
              } else {
                settled = true;
                sessionPool.delete(key);
                try {
                  session.close();
                } catch {
                  // ignore
                }
                reject(
                  new Error(
                    `SMPP bind_transceiver rejected with command_status=0x${Number(pdu.command_status).toString(16)} (${host}:${port})`
                  )
                );
              }
            }
          );
        }
      );

      session.on("deliver_sm", (pdu: any) => {
        try {
          session.send(pdu.response({ command_status: 0 }));
        } catch {
          // ignore
        }
        void handleInboundUpstreamDlr(pdu, key);
      });

      session.on("enquire_link", (pdu: any) => {
        try {
          session.send(pdu.response({ command_status: 0 }));
        } catch {
          // ignore
        }
      });

      session.on("close", () => {
        const cur = sessionPool.get(key);
        if (cur?.session === session) {
          sessionPool.delete(key);
        }
      });

      session.on("error", (err: any) => {
        const cur = sessionPool.get(key);
        if (cur?.session === session) {
          sessionPool.delete(key);
        }
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error(`SMPP TCP error (${host}:${port}): ${err?.message || "Connection failed"}`));
        } else {
          logger.warn("SmppSupplierAdapter", `Session error on ${key}`, {
            error: err?.message || String(err),
          });
        }
      });
    } catch (err: any) {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        sessionPool.delete(key);
        reject(err);
      }
    }
  });

  sessionPool.set(key, {
    key,
    host,
    port,
    systemId,
    session: null,
    bound: false,
    connectingPromise,
  });

  return connectingPromise;
}

export async function closeAllSmppSupplierSessions(): Promise<void> {
  for (const entry of sessionPool.values()) {
    try {
      entry.session?.unbind?.(() => {});
      entry.session?.close?.();
    } catch {
      // ignore
    }
  }
  sessionPool.clear();
}

export class SmppSupplierAdapter implements ISupplierAdapter {
  async testConnection(
    baseUrl: string,
    credentials: { username?: string; password?: string; apiKey?: string }
  ): Promise<ConnectionTestResult> {
    const { host, port } = parseSmppEndpoint(baseUrl, 2775);
    const startTime = Date.now();
    try {
      await getOrBindSession(host, port, credentials.username || "", credentials.password || "", 6000);
      return {
        success: true,
        statusCode: 200,
        latencyMs: Date.now() - startTime,
        status: "CONNECTED",
        message: `SMPP v3.4 bind_transceiver succeeded (${host}:${port}, system_id=${credentials.username || ""}).`,
      };
    } catch (err: any) {
      return {
        success: false,
        statusCode: 503,
        latencyMs: Date.now() - startTime,
        status: "DISCONNECTED",
        message: err?.message || `SMPP connection failed (${host}:${port})`,
      };
    }
  }

  async getBalance(): Promise<SupplierBalanceResult> {
    return {
      success: true,
      balance: 0,
      currency: "USD",
    };
  }

  async sendSms(
    baseUrl: string,
    credentials: { username?: string; password?: string; apiKey?: string },
    payload: SendSmsPayload
  ): Promise<SendSmsResult> {
    const { host, port } = parseSmppEndpoint(baseUrl, 2775);
    const dest = Array.isArray(payload.to) ? payload.to[0] || "" : payload.to;
    const sender = (payload.senderId || "REVOX").trim().slice(0, 16);
    const isNumericSender = /^\d{3,16}$/.test(sender);

    const isUnicode = /[^\u0000-\u007F]/.test(payload.content);
    const dataCoding = isUnicode ? 0x08 : 0x00;
    const shortMessage = isUnicode
      ? Buffer.from(payload.content, "utf16le").swap16()
      : payload.content;

    try {
      const session = await getOrBindSession(
        host,
        port,
        credentials.username || "",
        credentials.password || "",
        8000
      );

      return await new Promise<SendSmsResult>((resolve) => {
        let settled = false;
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          resolve({
            success: false,
            statusCode: 504,
            errorMessage: `SMPP submit_sm timed out (${host}:${port})`,
          });
        }, 8000);

        session.submit_sm(
          {
            source_addr_ton: isNumericSender ? 1 : 5,
            source_addr_npi: isNumericSender ? 1 : 0,
            source_addr: sender,
            dest_addr_ton: 1,
            dest_addr_npi: 1,
            destination_addr: dest,
            esm_class: 0,
            protocol_id: 0,
            priority_flag: 0,
            registered_delivery: 1,
            data_coding: dataCoding,
            short_message: shortMessage,
          },
          (pdu: any) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);

            if (pdu.command_status === 0) {
              resolve({
                success: true,
                statusCode: 200,
                supplierMessageId: pdu.message_id || `SMPP-${Date.now()}`,
                rawResponse: {
                  protocol: "SMPP",
                  host: `${host}:${port}`,
                  command_status: 0,
                  message_id: pdu.message_id,
                  data_coding: dataCoding,
                },
              });
            } else {
              const hex = Number(pdu.command_status).toString(16);
              resolve({
                success: false,
                statusCode: 502,
                errorMessage: `SMPP submit_sm rejected (command_status=0x${hex})`,
                rawResponse: {
                  protocol: "SMPP",
                  host: `${host}:${port}`,
                  command_status: pdu.command_status,
                },
              });
            }
          }
        );
      });
    } catch (err: any) {
      return {
        success: false,
        statusCode: 502,
        errorMessage: err?.message || `SMPP dispatch error (${host}:${port})`,
      };
    }
  }
}
