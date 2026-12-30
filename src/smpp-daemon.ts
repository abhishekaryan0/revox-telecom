import smpp from "smpp";
import { env } from "./config/env.js";
import { logger } from "./utils/logger.js";
import { attachSessionHandlers } from "./modules/smpp/smpp-pdu.handler.js";
import { smppSessionManager } from "./modules/smpp/smpp-session.manager.js";
import { closeAllSmppSupplierSessions } from "./modules/supplier/adapters/smpp-supplier.adapter.js";
import { dlrRetryEngine } from "./modules/dlr-retry/dlr-retry.engine.js";

const port = env.SMPP_PORT || 2775;
const host = env.SMPP_HOST || "0.0.0.0";

const server = smpp.createServer((session) => {
  const socket = (session as any).socket;
  const rawIp = session.remoteAddress || socket?.remoteAddress || "127.0.0.1";
  const remoteIp = rawIp.startsWith("::ffff:") ? rawIp.replace("::ffff:", "") : rawIp;
  logger.debug("SMPP", `Inbound TCP connection received from ${remoteIp}`);
  attachSessionHandlers(session);
});

let smppDlrTimer: NodeJS.Timeout | null = null;
let isSmppDlrTickRunning = false;

server.listen(port, host, () => {
  smppSessionManager.setListening(true);
  logger.info("SMPP", `RevoxTelecom SMPP v3.4 server listening on ${host}:${port}`);

  // Process SMPP DLR outbox inside revox-smpp where active customer SMPP sessions live
  smppDlrTimer = setInterval(() => {
    if (isSmppDlrTickRunning) return;
    isSmppDlrTickRunning = true;
    dlrRetryEngine
      .processNotificationOutbox(25, { protocol: "SMPP" })
      .catch((err: any) => {
        logger.error("SMPP", "SMPP DLR outbox tick error", { error: err?.message || String(err) });
      })
      .finally(() => {
        isSmppDlrTickRunning = false;
      });
  }, 2000);
  smppDlrTimer.unref();
});

server.on("error", (err: Error) => {
  logger.error("SMPP", `Server socket error: ${err.message}`);
});

// Graceful shutdown handling
const handleShutdown = async (signal: string) => {
  logger.info("SMPP", `Received ${signal}. Initiating graceful shutdown`);
  smppSessionManager.setListening(false);
  if (smppDlrTimer) {
    clearInterval(smppDlrTimer);
    smppDlrTimer = null;
  }

  try {
    await smppSessionManager.closeAllSessions(`DAEMON_${signal}`);
    await closeAllSmppSupplierSessions();
    logger.info("SMPP", "All active sessions unbound and closed");
  } catch (err: any) {
    logger.error("SMPP", "Error closing sessions", { error: err.message });
  }

  server.close(() => {
    logger.info("SMPP", "TCP server closed. Exiting process");
    process.exit(0);
  });

  // Force exit if sockets do not terminate within 5s
  setTimeout(() => {
    logger.warn("SMPP", "Forcefully terminating process after 5s timeout");
    process.exit(1);
  }, 5000).unref();
};

process.on("SIGTERM", () => void handleShutdown("SIGTERM"));
process.on("SIGINT", () => void handleShutdown("SIGINT"));
