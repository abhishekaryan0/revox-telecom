import smpp from "smpp";
import type { Session, PDU } from "smpp";
import { smppService } from "./smpp.service.js";
import { smppSessionManager, ActiveSmppSession } from "./smpp-session.manager.js";

function extractClientIp(session: Session): string {
  const socket = (session as any).socket;
  const ip = session.remoteAddress || socket?.remoteAddress || "127.0.0.1";
  return ip.replace(/^.*:/, ""); // strip IPv6 prefix if mapped IPv4
}

function decodeBuffer(buf: Buffer, dataCoding?: number): string {
  if (dataCoding === 8) {
    const copy = Buffer.from(buf);
    if (copy.length % 2 === 0) {
      copy.swap16();
    }
    return copy.toString("utf16le");
  }
  return buf.toString("utf8");
}

function extractMessageText(pdu: PDU): string {
  // 1. Try message_payload optional TLV
  if (pdu.message_payload !== undefined && pdu.message_payload !== null) {
    if (Buffer.isBuffer(pdu.message_payload)) {
      return decodeBuffer(pdu.message_payload, pdu.data_coding);
    }
    if (typeof pdu.message_payload === "object" && "message" in pdu.message_payload) {
      return String((pdu.message_payload as any).message || "");
    }
    return String(pdu.message_payload);
  }

  // 2. Try short_message
  if (pdu.short_message !== undefined && pdu.short_message !== null) {
    if (Buffer.isBuffer(pdu.short_message)) {
      return decodeBuffer(pdu.short_message, pdu.data_coding);
    }
    if (typeof pdu.short_message === "object") {
      if ("message" in pdu.short_message) {
        return String((pdu.short_message as any).message || "");
      }
      return "";
    }
    return String(pdu.short_message);
  }

  return "";
}

function mapErrorCodeToSmppStatus(errorCodeStr?: string): number {
  switch (errorCodeStr) {
    case "ESME_RINVSYSID":
      return smpp.ESME_RINVSYSID;
    case "ESME_RINVPASWD":
      return smpp.ESME_RINVPASWD;
    case "ESME_RALYBND":
      return smpp.ESME_RALYBND;
    case "ESME_RINVBNDSTS":
      return smpp.ESME_RINVBNDSTS;
    default:
      return smpp.ESME_RBINDFAIL;
  }
}

export function attachSessionHandlers(session: Session): void {
  const clientIp = extractClientIp(session);
  let boundSession: ActiveSmppSession | null = null;

  // 1. Bind Handlers (Transceiver, Transmitter, Receiver)
  const handleBind = async (
    pdu: PDU,
    bindType: "TRANSMITTER" | "RECEIVER" | "TRANSCEIVER"
  ) => {
    const systemId = (pdu.system_id || "").trim();
    const password = pdu.password || "";

    // Security: never log raw password
    const authResult = await smppService.verifyBind(
      systemId,
      password,
      clientIp,
      bindType
    );

    if (!authResult.success || !authResult.account || !authResult.customer) {
      const status = mapErrorCodeToSmppStatus(authResult.errorCode);
      session.send(pdu.response({ command_status: status }));
      setTimeout(() => session.close(), 100);
      return;
    }

    try {
      boundSession = await smppSessionManager.registerSession({
        session,
        smppAccountId: authResult.account.id,
        customerId: authResult.customer.id,
        systemId: authResult.account.systemId,
        remoteIp: clientIp,
        bindType,
        tpsLimit: authResult.account.tpsLimit || 50,
      });

      session.send(
        pdu.response({
          command_status: smpp.ESME_ROK,
          system_id: "REVOX",
        })
      );
    } catch (err: any) {
      session.send(pdu.response({ command_status: smpp.ESME_RSYSERR }));
      session.close();
    }
  };

  session.on("bind_transceiver", (pdu) => void handleBind(pdu, "TRANSCEIVER"));
  session.on("bind_transmitter", (pdu) => void handleBind(pdu, "TRANSMITTER"));
  session.on("bind_receiver", (pdu) => void handleBind(pdu, "RECEIVER"));

  // 2. Submit SM (Outbound SMS Ingress)
  session.on("submit_sm", async (pdu: PDU) => {
    if (!boundSession) {
      session.send(pdu.response({ command_status: smpp.ESME_RINVBNDSTS }));
      return;
    }

    if (boundSession.bindType === "RECEIVER") {
      session.send(pdu.response({ command_status: smpp.ESME_RINVBNDSTS }));
      return;
    }

    // TPS Throttle Check
    if (!smppSessionManager.consumeTps(boundSession.sessionIdentifier)) {
      session.send(pdu.response({ command_status: smpp.ESME_RTHROTTLED }));
      return;
    }

    const messageText = extractMessageText(pdu);
    const sourceAddr = (pdu.source_addr || "").trim();
    const destinationAddr = (pdu.destination_addr || "").trim();

    try {
      const result = await smppService.processSmppSubmit({
        smppAccountId: boundSession.smppAccountId,
        customerId: boundSession.customerId,
        sourceAddr,
        destinationAddr,
        messageText,
        registeredDelivery: pdu.registered_delivery || 0,
        esmClass: pdu.esm_class || 0,
        dataCoding: pdu.data_coding || 0,
        clientIp,
      });

      if (result.success && result.messageId) {
        session.send(
          pdu.response({
            command_status: smpp.ESME_ROK,
            message_id: result.messageId,
          })
        );
      } else {
        const statusCode = result.errorCode || smpp.ESME_RSUBMITFAIL;
        session.send(pdu.response({ command_status: statusCode }));
      }
    } catch (err: any) {
      session.send(pdu.response({ command_status: smpp.ESME_RSYSERR }));
    }
  });

  // 3. Heartbeat / Keep-alive
  session.on("enquire_link", (pdu: PDU) => {
    session.send(pdu.response({ command_status: smpp.ESME_ROK }));
  });

  // 4. Unbind
  session.on("unbind", (pdu: PDU) => {
    session.send(pdu.response({ command_status: smpp.ESME_ROK }));
    if (boundSession) {
      smppSessionManager.unregisterSession(boundSession.sessionIdentifier, "CLIENT_UNBIND");
      boundSession = null;
    }
    session.close();
  });

  // 5. Cleanup on Close or Error
  session.on("close", () => {
    if (boundSession) {
      smppSessionManager.unregisterSession(boundSession.sessionIdentifier, "SOCKET_CLOSED");
      boundSession = null;
    }
  });

  session.on("error", (err: Error) => {
    if (boundSession) {
      smppSessionManager.unregisterSession(boundSession.sessionIdentifier, `SOCKET_ERROR: ${err.message}`);
      boundSession = null;
    }
  });
}
