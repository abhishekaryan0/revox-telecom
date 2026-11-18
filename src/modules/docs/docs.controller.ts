import { Request, Response } from "express";

export const openApiSpec = {
  openapi: "3.1.0",
  info: {
    title: "RevoxTelecom Wholesale SMS Gateway API",
    version: "2.0.0",
    description: `## RevoxTelecom Developer Documentation

RevoxTelecom provides a high-throughput **Wholesale SMS Gateway**. This reference guide contains everything your technical team needs to submit SMS messages, track delivery receipts, and monitor your account balance.

---

### Gateway Base URL
All API requests must be directed to:
\`\`\`http
https://sms.revoxtelecom.com/api/v1
\`\`\`

---

### Authentication
Authenticate requests by providing your **API Secret** in the \`Authorization\` header as a Bearer token, or via the \`X-API-Key\` header:

\`\`\`http
Authorization: Bearer rev_sec_YOUR_API_SECRET
\`\`\`
*or*
\`\`\`http
X-API-Key: rev_sec_YOUR_API_SECRET
\`\`\`

> **Security Tip**: Always keep your API Secret confidential. Make all API calls from your secure backend servers—never from mobile apps or front-end browser scripts.

---

### Phone Number Format
- Provide recipient numbers (\`to\`) in **international E.164 format** (e.g. \`+9779841234567\` or \`9779841234567\` for Nepal, \`+8801712345678\` for Bangladesh).
- Leading \`+\` sign is optional.

---

### Message Encoding & Length
- **Standard GSM 7-bit Encoding** (English, standard Latin digits and punctuation):
  - 1 segment: up to **160 characters**.
  - Multi-part concatenated SMS: **153 characters** per segment.
- **Unicode / UTF-8 Encoding** (Nepali, Bengali, Arabic, emojis, etc.):
  - 1 segment: up to **70 characters**.
  - Multi-part concatenated SMS: **67 characters** per segment.
- The gateway automatically detects unicode characters and handles multi-part concatenation.

---

### Delivery Receipts (DLR) Webhook
If you configure a webhook URL with your account manager, RevoxTelecom automatically sends an HTTP \`POST\` request to your server when a message's delivery status updates:

\`\`\`json
{
  "event": "message.dlr_updated",
  "message_id": "REV-MSG-MWLYKL8N-B6E7F08C",
  "recipient": "9779841234567",
  "sender": "REVOX",
  "status": "delivered",
  "dlr_status": "DELIVRD",
  "segments": 1,
  "delivered_at": "2026-11-18T10:08:23.038Z"
}
\`\`\`

Your endpoint should acknowledge the receipt with an HTTP \`200 OK\` response.

---

### Rate Limits & Throughput
Your account is provisioned with a designated Transactions Per Second (TPS) limit. If you exceed this rate, the gateway returns HTTP \`429 Too Many Requests\` with a \`Retry-After: 1\` header.
`,
    contact: {
      name: "RevoxTelecom NOC & Support",
      email: "support@revoxtelecom.com",
      url: "https://sms.revoxtelecom.com",
    },
  },
  servers: [
    {
      url: "https://sms.revoxtelecom.com/api/v1",
      description: "Production Gateway (sms.revoxtelecom.com)",
    },
  ],
  tags: [
    {
      name: "SMS Messaging",
      description: "Submit SMS messages for immediate delivery and query real-time delivery status.",
    },
    {
      name: "Account & Balance",
      description: "Check your current available balance and credit line.",
    },
  ],
  components: {
    securitySchemes: {
      BearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "API_SECRET",
        description: "Pass your API Secret via Authorization header: `Bearer rev_sec_YOUR_KEY`",
      },
      ApiKeyAuth: {
        type: "apiKey",
        in: "header",
        name: "X-API-Key",
        description: "Pass your API Secret via X-API-Key header",
      },
    },
    schemas: {
      SendSmsRequest: {
        type: "object",
        required: ["to", "message"],
        properties: {
          to: {
            type: "string",
            description: "Destination mobile number in international E.164 format.",
            example: "+9779841234567",
          },
          message: {
            type: "string",
            description: "Message text. Supports plain text (GSM 7-bit) and Unicode.",
            example: "Your RevoxTelecom verification code is 849201. Valid for 5 minutes.",
          },
          sender: {
            type: "string",
            description: "Registered Sender ID / Alphanumeric mask. If omitted, your default account Sender ID is used.",
            example: "REVOX",
          },
        },
      },
      SendSmsResponse: {
        type: "object",
        properties: {
          success: {
            type: "boolean",
            example: true,
          },
          message_id: {
            type: "string",
            description: "Unique message identifier for delivery tracking and webhook correlation.",
            example: "REV-MSG-MWLYKL8N-B6E7F08C",
          },
          status: {
            type: "string",
            example: "accepted",
          },
          sms_count: {
            type: "integer",
            description: "Number of billable SMS segments for this message.",
            example: 1,
          },
          recipient: {
            type: "string",
            example: "9779841234567",
          },
        },
      },
      MessageStatusResponse: {
        type: "object",
        properties: {
          success: {
            type: "boolean",
            example: true,
          },
          data: {
            type: "object",
            properties: {
              message_id: {
                type: "string",
                example: "REV-MSG-MWLYKL8N-B6E7F08C",
              },
              recipient: {
                type: "string",
                example: "9779841234567",
              },
              sender: {
                type: "string",
                example: "REVOX",
              },
              status: {
                type: "string",
                enum: ["accepted", "submitted", "delivered", "failed", "rejected"],
                example: "delivered",
              },
              dlr_status: {
                type: "string",
                nullable: true,
                description: "Telecom DLR status code: DELIVRD, UNDELIV, EXPIRED, REJECTD.",
                example: "DELIVRD",
              },
              sms_count: {
                type: "integer",
                example: 1,
              },
              rate: {
                type: "number",
                description: "Cost billed for this message.",
                example: 0.0145,
              },
              created_at: {
                type: "string",
                format: "date-time",
                example: "2026-11-18T10:08:23.000Z",
              },
              delivered_at: {
                type: "string",
                format: "date-time",
                nullable: true,
                example: "2026-11-18T10:08:23.038Z",
              },
            },
          },
        },
      },
      AccountBalanceResponse: {
        type: "object",
        properties: {
          success: {
            type: "boolean",
            example: true,
          },
          data: {
            type: "object",
            properties: {
              customer_code: {
                type: "string",
                example: "CUST-ARYAN-01",
              },
              currency: {
                type: "string",
                example: "USD",
              },
              balance: {
                type: "number",
                description: "Current prepaid wallet balance.",
                example: 1250.5,
              },
              credit_limit: {
                type: "number",
                description: "Approved credit limit overdraft.",
                example: 500.0,
              },
              available_credit: {
                type: "number",
                description: "Total usable balance (Balance + Credit Limit).",
                example: 1750.5,
              },
            },
          },
        },
      },
      ErrorResponse: {
        type: "object",
        properties: {
          success: {
            type: "boolean",
            example: false,
          },
          error: {
            type: "string",
            example: "Fields 'to' and 'message' are required",
          },
          statusCode: {
            type: "integer",
            example: 400,
          },
        },
      },
    },
  },
  security: [
    { BearerAuth: [] },
    { ApiKeyAuth: [] },
  ],
  paths: {
    "/sms/send": {
      post: {
        tags: ["SMS Messaging"],
        summary: "Send SMS Message",
        description: "Submits an SMS message for immediate delivery. Pass the recipient's phone number in E.164 format, your approved Sender ID, and message text.",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/SendSmsRequest" },
              examples: {
                VerificationCode: {
                  summary: "OTP Verification Code",
                  value: {
                    to: "+9779841234567",
                    sender: "REVOX",
                    message: "Your verification code is 849201. Valid for 5 minutes.",
                  },
                },
                TransactionalAlert: {
                  summary: "Transactional Notification",
                  value: {
                    to: "+8801712345678",
                    sender: "NOTIFY",
                    message: "Your order #94821 has been processed successfully.",
                  },
                },
              },
            },
          },
        },
        responses: {
          "200": {
            description: "Message successfully accepted by the gateway.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/SendSmsResponse" },
              },
            },
          },
          "400": {
            description: "Bad Request: Missing fields, invalid number format, or insufficient balance.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
          "401": {
            description: "Unauthorized: Invalid or missing API secret.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
          "403": {
            description: "Forbidden: IP address not whitelisted or account inactive.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
          "429": {
            description: "Too Many Requests: TPS limit exceeded. Back off and retry.",
          },
        },
      },
    },

    "/sms/{messageId}": {
      get: {
        tags: ["SMS Messaging"],
        summary: "Check Message Delivery Status",
        description: "Returns the real-time delivery status and timestamps for a submitted message using its `message_id`.",
        parameters: [
          {
            name: "messageId",
            in: "path",
            required: true,
            description: "The unique message identifier returned from POST /sms/send.",
            schema: { type: "string" },
            example: "REV-MSG-MWLYKL8N-B6E7F08C",
          },
        ],
        responses: {
          "200": {
            description: "Message status details.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/MessageStatusResponse" },
              },
            },
          },
          "404": {
            description: "Message not found.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
        },
      },
    },

    "/account/balance": {
      get: {
        tags: ["Account & Balance"],
        summary: "Check Available Balance",
        description: "Returns your live account balance, credit limit, and available funds.",
        responses: {
          "200": {
            description: "Current balance details.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/AccountBalanceResponse" },
              },
            },
          },
        },
      },
    },
  },
};

export const docsController = {
  getOpenApiJson(_req: Request, res: Response) {
    res.setHeader("Content-Type", "application/json");
    res.status(200).send(JSON.stringify(openApiSpec, null, 2));
  },

  getSwaggerHtml(_req: Request, res: Response) {
    res.removeHeader("X-Frame-Options");
    res.setHeader("Content-Security-Policy", "frame-ancestors *");

    // 100% Native RevoxTelecom Developer Documentation Portal
    // Zero 3rd-party vendor badges, zero ads, zero waitlist modals, zero dependencies.
    const customPortalHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>RevoxTelecom API Documentation</title>
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%230284c7'><path d='M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5'/></svg>" />
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet">
  <style>
    :root {
      --bg-main: #0b1120;
      --bg-panel: #0f172a;
      --bg-card: #1e293b;
      --bg-code: #030712;
      --border: #1e293b;
      --border-light: #334155;
      --text-main: #f8fafc;
      --text-muted: #94a3b8;
      --text-dim: #64748b;
      --accent: #38bdf8;
      --accent-glow: rgba(56, 189, 248, 0.15);
      --green: #10b981;
      --green-bg: rgba(16, 185, 129, 0.1);
      --blue: #3b82f6;
      --blue-bg: rgba(59, 130, 246, 0.1);
      --font-sans: 'Inter', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      --font-mono: 'JetBrains Mono', monospace;
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background-color: var(--bg-main);
      color: var(--text-main);
      font-family: var(--font-sans);
      font-size: 14px;
      line-height: 1.6;
      -webkit-font-smoothing: antialiased;
      overflow-x: hidden;
    }

    /* Top Navigation Header */
    .header {
      position: sticky;
      top: 0;
      z-index: 100;
      height: 60px;
      background: rgba(15, 23, 42, 0.95);
      backdrop-filter: blur(12px);
      border-bottom: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 24px;
    }
    .header-left {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .brand-logo {
      display: flex;
      align-items: center;
      gap: 10px;
      text-decoration: none;
      color: var(--text-main);
      font-weight: 700;
      font-size: 16px;
      letter-spacing: -0.02em;
    }
    .brand-pill {
      background: var(--accent-glow);
      color: var(--accent);
      border: 1px solid rgba(56, 189, 248, 0.3);
      padding: 2px 8px;
      border-radius: 9999px;
      font-size: 11px;
      font-weight: 600;
    }
    .host-badge {
      font-family: var(--font-mono);
      font-size: 12px;
      color: var(--accent);
      background: rgba(3, 7, 18, 0.6);
      border: 1px solid var(--border-light);
      padding: 5px 12px;
      border-radius: 6px;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .host-badge button {
      background: transparent;
      border: none;
      color: var(--text-muted);
      cursor: pointer;
      display: flex;
      align-items: center;
      transition: color 0.15s;
    }
    .host-badge button:hover { color: #fff; }
    .header-right {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .btn-download {
      background: var(--bg-card);
      border: 1px solid var(--border-light);
      color: var(--text-main);
      padding: 6px 14px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 500;
      text-decoration: none;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      transition: all 0.15s;
    }
    .btn-download:hover {
      background: #334155;
      color: #fff;
    }

    /* Container Layout */
    .layout {
      display: flex;
      min-height: calc(100vh - 60px);
    }

    /* Left Sidebar */
    .sidebar {
      width: 280px;
      flex-shrink: 0;
      background: var(--bg-panel);
      border-right: 1px solid var(--border);
      position: sticky;
      top: 60px;
      height: calc(100vh - 60px);
      overflow-y: auto;
      padding: 20px 16px;
    }
    .search-box {
      margin-bottom: 20px;
      position: relative;
    }
    .search-input {
      width: 100%;
      background: var(--bg-main);
      border: 1px solid var(--border-light);
      border-radius: 6px;
      padding: 8px 12px 8px 32px;
      color: var(--text-main);
      font-size: 13px;
      outline: none;
      transition: border-color 0.15s;
    }
    .search-input:focus {
      border-color: var(--accent);
    }
    .search-icon {
      position: absolute;
      left: 10px;
      top: 50%;
      transform: translateY(-50%);
      color: var(--text-dim);
      pointer-events: none;
    }
    .sidebar-section {
      margin-bottom: 24px;
    }
    .sidebar-title {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-dim);
      margin-bottom: 8px;
      padding-left: 8px;
    }
    .nav-item {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 10px;
      border-radius: 6px;
      color: var(--text-muted);
      text-decoration: none;
      font-size: 13px;
      font-weight: 500;
      transition: all 0.15s;
      margin-bottom: 2px;
    }
    .nav-item:hover, .nav-item.active {
      background: var(--bg-card);
      color: var(--text-main);
    }
    .method-badge {
      font-family: var(--font-mono);
      font-size: 10px;
      font-weight: 700;
      padding: 2px 6px;
      border-radius: 4px;
      text-transform: uppercase;
    }
    .method-post {
      background: var(--green-bg);
      color: var(--green);
      border: 1px solid rgba(16, 185, 129, 0.2);
    }
    .method-get {
      background: var(--blue-bg);
      color: var(--blue);
      border: 1px solid rgba(59, 130, 246, 0.2);
    }

    /* Content Area */
    .content-area {
      flex: 1;
      display: flex;
      overflow: hidden;
    }
    .docs-main {
      flex: 1;
      padding: 40px 48px;
      max-width: 820px;
      overflow-y: auto;
    }
    .code-aside {
      width: 480px;
      flex-shrink: 0;
      background: var(--bg-panel);
      border-left: 1px solid var(--border);
      position: sticky;
      top: 60px;
      height: calc(100vh - 60px);
      overflow-y: auto;
      padding: 24px;
      display: flex;
      flex-direction: column;
      gap: 20px;
    }

    /* Typography & Sections */
    h1 { font-size: 28px; font-weight: 800; letter-spacing: -0.02em; margin-bottom: 12px; }
    h2 { font-size: 20px; font-weight: 700; letter-spacing: -0.01em; margin: 32px 0 16px; border-bottom: 1px solid var(--border); padding-bottom: 8px; }
    h3 { font-size: 16px; font-weight: 600; margin: 24px 0 12px; }
    p { margin-bottom: 14px; color: #cbd5e1; font-size: 14px; }
    ul { margin: 0 0 16px 20px; color: #cbd5e1; }
    li { margin-bottom: 6px; }

    .doc-section {
      margin-bottom: 48px;
      scroll-margin-top: 80px;
    }

    .callout {
      background: rgba(15, 23, 42, 0.7);
      border: 1px solid var(--border-light);
      border-left: 4px solid var(--accent);
      padding: 14px 18px;
      border-radius: 0 8px 8px 0;
      margin: 18px 0;
      font-size: 13px;
    }
    .callout strong { color: var(--accent); }

    /* Endpoint Card */
    .endpoint-card {
      background: var(--bg-panel);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 24px;
      margin-bottom: 32px;
      scroll-margin-top: 80px;
    }
    .endpoint-header {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 16px;
    }
    .endpoint-path {
      font-family: var(--font-mono);
      font-size: 15px;
      font-weight: 600;
      color: var(--text-main);
    }
    .endpoint-desc {
      color: var(--text-muted);
      margin-bottom: 20px;
      font-size: 13px;
    }

    /* Parameter Tables */
    .param-table {
      width: 100%;
      border-collapse: collapse;
      margin: 16px 0;
      font-size: 13px;
    }
    .param-table th {
      text-align: left;
      padding: 10px 12px;
      background: var(--bg-card);
      color: var(--text-muted);
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      border-bottom: 1px solid var(--border-light);
    }
    .param-table td {
      padding: 12px;
      border-bottom: 1px solid var(--border);
      vertical-align: top;
    }
    .param-name {
      font-family: var(--font-mono);
      font-weight: 600;
      color: var(--accent);
    }
    .param-type {
      font-family: var(--font-mono);
      color: var(--text-dim);
      font-size: 11px;
      margin-left: 6px;
    }
    .badge-req {
      color: #f43f5e;
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      margin-left: 6px;
    }
    .badge-opt {
      color: var(--text-dim);
      font-size: 10px;
      margin-left: 6px;
    }

    /* Code Panel & Tabs */
    .code-box {
      background: var(--bg-code);
      border: 1px solid var(--border-light);
      border-radius: 8px;
      overflow: hidden;
      margin-bottom: 18px;
    }
    .code-header {
      background: #0d1527;
      padding: 8px 12px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid var(--border);
    }
    .lang-tabs {
      display: flex;
      gap: 4px;
    }
    .lang-btn {
      background: transparent;
      border: none;
      color: var(--text-muted);
      font-size: 11px;
      font-weight: 600;
      padding: 4px 8px;
      border-radius: 4px;
      cursor: pointer;
      transition: all 0.15s;
    }
    .lang-btn:hover { color: #fff; }
    .lang-btn.active {
      background: var(--bg-card);
      color: var(--accent);
    }
    .btn-copy {
      background: transparent;
      border: none;
      color: var(--text-muted);
      cursor: pointer;
      padding: 4px 8px;
      border-radius: 4px;
      font-size: 11px;
      display: flex;
      align-items: center;
      gap: 4px;
      transition: all 0.15s;
    }
    .btn-copy:hover {
      background: var(--bg-card);
      color: #fff;
    }
    pre {
      padding: 14px;
      font-family: var(--font-mono);
      font-size: 12px;
      line-height: 1.5;
      color: #e2e8f0;
      overflow-x: auto;
    }
    code {
      font-family: var(--font-mono);
    }

    /* Live Tester Box */
    .tester-card {
      background: var(--bg-card);
      border: 1px solid var(--border-light);
      border-radius: 8px;
      padding: 14px;
    }
    .tester-title {
      font-size: 12px;
      font-weight: 700;
      color: var(--accent);
      text-transform: uppercase;
      letter-spacing: 0.05em;
      margin-bottom: 10px;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .tester-input {
      width: 100%;
      background: var(--bg-main);
      border: 1px solid var(--border-light);
      color: #fff;
      font-family: var(--font-mono);
      font-size: 11px;
      padding: 6px 10px;
      border-radius: 4px;
      margin-bottom: 8px;
      outline: none;
    }
    .tester-input:focus { border-color: var(--accent); }
    .btn-test {
      width: 100%;
      background: #0284c7;
      color: #fff;
      border: none;
      padding: 8px;
      border-radius: 4px;
      font-weight: 600;
      font-size: 12px;
      cursor: pointer;
      transition: background 0.15s;
    }
    .btn-test:hover { background: #0369a1; }
    .test-result {
      margin-top: 10px;
      padding: 10px;
      background: var(--bg-code);
      border-radius: 4px;
      font-family: var(--font-mono);
      font-size: 11px;
      max-height: 140px;
      overflow-y: auto;
      display: none;
    }

    @media (max-width: 1100px) {
      .code-aside { display: none; }
      .docs-main { max-width: 100%; }
    }
    @media (max-width: 768px) {
      .sidebar { display: none; }
      .docs-main { padding: 24px; }
      .header-right { display: none; }
    }
  </style>
</head>
<body>

  <!-- Top Bar -->
  <header class="header">
    <div class="header-left">
      <a href="/api/v1/docs" class="brand-logo">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
          <path d="M12 2L2 7L12 12L22 7L12 2Z" fill="#38bdf8"/>
          <path d="M2 17L12 22L22 17" stroke="#38bdf8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M2 12L12 17L22 12" stroke="#38bdf8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <span>RevoxTelecom</span>
        <span class="brand-pill">API Reference</span>
      </a>
      <div class="host-badge">
        <span>Host: <strong>https://sms.revoxtelecom.com/api/v1</strong></span>
        <button onclick="copyHost()" title="Copy API Base URL">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
          </svg>
        </button>
      </div>
    </div>
    <div class="header-right">
      <a href="/api/v1/docs/openapi.json" target="_blank" download="revox-openapi.json" class="btn-download">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
          <polyline points="7 10 12 15 17 10"></polyline>
          <line x1="12" y1="15" x2="12" y2="3"></line>
        </svg>
        Download OpenAPI Spec
      </a>
    </div>
  </header>

  <div class="layout">
    <!-- Left Navigation -->
    <aside class="sidebar">
      <div class="search-box">
        <svg class="search-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="11" cy="11" r="8"></circle>
          <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
        </svg>
        <input type="text" id="searchInput" class="search-input" placeholder="Search API docs..." oninput="filterNav()">
      </div>

      <div class="sidebar-section">
        <div class="sidebar-title">Getting Started</div>
        <a href="#overview" class="nav-item">Overview</a>
        <a href="#authentication" class="nav-item">Authentication</a>
        <a href="#phone-format" class="nav-item">Phone Format (E.164)</a>
        <a href="#encoding" class="nav-item">Character Encoding</a>
        <a href="#dlr-webhooks" class="nav-item">DLR Webhooks</a>
        <a href="#rate-limits" class="nav-item">Rate Limits & TPS</a>
      </div>

      <div class="sidebar-section">
        <div class="sidebar-title">SMS Messaging</div>
        <a href="#send-sms" class="nav-item endpoint-nav">
          <span class="method-badge method-post">POST</span>
          <span>Send SMS</span>
        </a>
        <a href="#get-status" class="nav-item endpoint-nav">
          <span class="method-badge method-get">GET</span>
          <span>Check Status</span>
        </a>
      </div>

      <div class="sidebar-section">
        <div class="sidebar-title">Account & Balance</div>
        <a href="#get-balance" class="nav-item endpoint-nav">
          <span class="method-badge method-get">GET</span>
          <span>Check Balance</span>
        </a>
      </div>
    </aside>

    <!-- Main Content -->
    <div class="content-area">
      <main class="docs-main">
        <!-- Overview -->
        <section id="overview" class="doc-section">
          <h1>RevoxTelecom Wholesale SMS Gateway API</h1>
          <p>Welcome to the RevoxTelecom Developer Documentation. Our high-throughput wholesale SMS gateway allows engineering teams, aggregators, and enterprise platforms to submit single and bulk SMS messages, track delivery receipts, and query account balances.</p>

          <div class="callout">
            <strong>Production Gateway Host:</strong> All API requests must be directed to:
            <br>
            <code style="color: #38bdf8; font-weight: 600; font-size: 13px;">https://sms.revoxtelecom.com/api/v1</code>
          </div>
        </section>

        <!-- Authentication -->
        <section id="authentication" class="doc-section">
          <h2>Authentication</h2>
          <p>Every request to the RevoxTelecom gateway requires an <strong>API Secret</strong> issued to your customer account. You can authenticate using either method:</p>

          <div class="code-box">
            <div class="code-header">
              <span style="font-size: 11px; color: var(--text-dim);">HTTP Header Authentication Format</span>
              <button class="btn-copy" onclick="copySnippet('auth-snippet')">Copy</button>
            </div>
            <pre id="auth-snippet"><code>Authorization: Bearer rev_sec_YOUR_API_SECRET
# OR
X-API-Key: rev_sec_YOUR_API_SECRET</code></pre>
          </div>

          <p style="font-size: 13px; color: #94a3b8;">Keep your API secret confidential. Make all API requests from your secure server infrastructure—never expose your key in client-side code.</p>
        </section>

        <!-- Phone Format -->
        <section id="phone-format" class="doc-section">
          <h2>Phone Number Format</h2>
          <p>Destination phone numbers (<code>to</code>) must be formatted in international E.164 format. The leading plus sign (<code>+</code>) is optional.</p>
          <ul>
            <li><strong>Nepal:</strong> <code>+9779841234567</code> or <code>9779841234567</code></li>
            <li><strong>Bangladesh:</strong> <code>+8801712345678</code> or <code>8801712345678</code></li>
            <li><strong>International:</strong> <code>+14155552671</code> (USA), <code>+447911123456</code> (UK)</li>
          </ul>
        </section>

        <!-- Encoding -->
        <section id="encoding" class="doc-section">
          <h2>Character Encoding & SMS Segments</h2>
          <table class="param-table">
            <thead>
              <tr>
                <th>Encoding Standard</th>
                <th>Single Segment Max</th>
                <th>Concatenated Multi-part</th>
                <th>Supported Languages</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>GSM 7-bit</strong></td>
                <td>160 characters</td>
                <td>153 characters / part</td>
                <td>English, standard Latin digits & punctuation</td>
              </tr>
              <tr>
                <td><strong>Unicode (UCS-2)</strong></td>
                <td>70 characters</td>
                <td>67 characters / part</td>
                <td>Nepali, Bengali, Arabic, Hindi, Emojis</td>
              </tr>
            </tbody>
          </table>
          <p style="font-size: 12px; color: #94a3b8;">The gateway automatically detects Unicode characters in your text and calculates billable segment counts accordingly.</p>
        </section>

        <!-- DLR Webhooks -->
        <section id="dlr-webhooks" class="doc-section">
          <h2>Delivery Receipts (DLR) Webhook</h2>
          <p>When an upstream carrier confirms the delivery status of a message, RevoxTelecom automatically sends an HTTP <code>POST</code> webhook to your registered callback URL.</p>

          <div class="code-box">
            <div class="code-header">
              <span style="font-size: 11px; color: var(--text-dim);">DLR Webhook JSON Payload Example</span>
              <button class="btn-copy" onclick="copySnippet('dlr-payload')">Copy</button>
            </div>
            <pre id="dlr-payload"><code>{
  "event": "message.dlr_updated",
  "message_id": "REV-MSG-MWLYKL8N-B6E7F08C",
  "recipient": "9779841234567",
  "sender": "REVOX",
  "status": "delivered",
  "dlr_status": "DELIVRD",
  "segments": 1,
  "delivered_at": "2026-11-18T10:08:23.038Z"
}</code></pre>
          </div>
          <p style="font-size: 13px;">Your webhook server must return an HTTP <code>200 OK</code> acknowledgment status.</p>
        </section>

        <!-- Rate Limits -->
        <section id="rate-limits" class="doc-section">
          <h2>Rate Limits & TPS Throughput</h2>
          <p>Your account is assigned a designated Transactions Per Second (TPS) ceiling (e.g. 50 TPS, 100 TPS). If your egress exceeds this rate, the API returns:</p>
          <div class="callout" style="border-left-color: #f59e0b;">
            <strong style="color: #f59e0b;">HTTP 429 Too Many Requests</strong>
            <br>
            Response includes header <code>Retry-After: 1</code>. Implement token bucket queueing on your egress servers for optimal throughput.
          </div>
        </section>

        <!-- Endpoint: POST /sms/send -->
        <section id="send-sms" class="endpoint-card">
          <div class="endpoint-header">
            <span class="method-badge method-post">POST</span>
            <span class="endpoint-path">/api/v1/sms/send</span>
          </div>
          <div class="endpoint-desc">
            Submit an SMS message for immediate termination across RevoxTelecom carrier routes.
          </div>

          <h3>Request Headers</h3>
          <table class="param-table">
            <thead>
              <tr><th>Header</th><th>Type</th><th>Description</th></tr>
            </thead>
            <tbody>
              <tr>
                <td><span class="param-name">Authorization</span></td>
                <td>string <span class="badge-req">required</span></td>
                <td><code>Bearer rev_sec_YOUR_API_SECRET</code></td>
              </tr>
              <tr>
                <td><span class="param-name">Content-Type</span></td>
                <td>string <span class="badge-req">required</span></td>
                <td><code>application/json</code></td>
              </tr>
            </tbody>
          </table>

          <h3>Request Body Parameters</h3>
          <table class="param-table">
            <thead>
              <tr><th>Field</th><th>Type</th><th>Description</th></tr>
            </thead>
            <tbody>
              <tr>
                <td><span class="param-name">to</span></td>
                <td>string <span class="badge-req">required</span></td>
                <td>Destination MSISDN in E.164 international format (e.g. <code>+9779841234567</code>).</td>
              </tr>
              <tr>
                <td><span class="param-name">message</span></td>
                <td>string <span class="badge-req">required</span></td>
                <td>Message text content. Supports plain text (GSM 7-bit) and Unicode.</td>
              </tr>
              <tr>
                <td><span class="param-name">sender</span></td>
                <td>string <span class="badge-opt">optional</span></td>
                <td>Approved alphanumeric or numeric Sender ID (e.g. <code>REVOX</code>). Uses account default if omitted.</td>
              </tr>
            </tbody>
          </table>

          <h3>Response (200 OK)</h3>
          <div class="code-box">
            <pre><code>{
  "success": true,
  "message_id": "REV-MSG-MWLYKL8N-B6E7F08C",
  "status": "accepted",
  "sms_count": 1,
  "recipient": "9779841234567"
}</code></pre>
          </div>
        </section>

        <!-- Endpoint: GET /sms/{messageId} -->
        <section id="get-status" class="endpoint-card">
          <div class="endpoint-header">
            <span class="method-badge method-get">GET</span>
            <span class="endpoint-path">/api/v1/sms/{messageId}</span>
          </div>
          <div class="endpoint-desc">
            Retrieve real-time delivery status, operator DLR code, and delivery timestamps for a message.
          </div>

          <h3>Path Parameters</h3>
          <table class="param-table">
            <thead>
              <tr><th>Parameter</th><th>Type</th><th>Description</th></tr>
            </thead>
            <tbody>
              <tr>
                <td><span class="param-name">messageId</span></td>
                <td>string <span class="badge-req">required</span></td>
                <td>The unique message identifier returned from <code>POST /sms/send</code>.</td>
              </tr>
            </tbody>
          </table>

          <h3>Response (200 OK)</h3>
          <div class="code-box">
            <pre><code>{
  "success": true,
  "data": {
    "message_id": "REV-MSG-MWLYKL8N-B6E7F08C",
    "recipient": "9779841234567",
    "sender": "REVOX",
    "status": "delivered",
    "dlr_status": "DELIVRD",
    "sms_count": 1,
    "rate": 0.0145,
    "created_at": "2026-11-18T10:08:23.000Z",
    "delivered_at": "2026-11-18T10:08:23.038Z"
  }
}</code></pre>
          </div>
        </section>

        <!-- Endpoint: GET /account/balance -->
        <section id="get-balance" class="endpoint-card">
          <div class="endpoint-header">
            <span class="method-badge method-get">GET</span>
            <span class="endpoint-path">/api/v1/account/balance</span>
          </div>
          <div class="endpoint-desc">
            Check your current available prepaid wallet balance, approved credit limit, and account currency.
          </div>

          <h3>Response (200 OK)</h3>
          <div class="code-box">
            <pre><code>{
  "success": true,
  "data": {
    "customer_code": "CUST-ARYAN-01",
    "currency": "USD",
    "balance": 1250.5,
    "credit_limit": 500.0,
    "available_credit": 1750.5
  }
}</code></pre>
          </div>
        </section>
      </main>

      <!-- Right Code Sidebar -->
      <aside class="code-aside">
        <div class="code-box">
          <div class="code-header">
            <div class="lang-tabs">
              <button class="lang-btn active" onclick="switchLang('curl')">cURL</button>
              <button class="lang-btn" onclick="switchLang('node')">Node.js</button>
              <button class="lang-btn" onclick="switchLang('python')">Python</button>
              <button class="lang-btn" onclick="switchLang('php')">PHP</button>
              <button class="lang-btn" onclick="switchLang('go')">Go</button>
            </div>
            <button class="btn-copy" onclick="copySnippet('code-preview')">Copy</button>
          </div>
          <pre id="code-preview"><code id="codeSnippet"></code></pre>
        </div>

        <!-- Live Sandbox Tester -->
        <div class="tester-card">
          <div class="tester-title">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polygon points="5 3 19 12 5 21 5 3"></polygon>
            </svg>
            Interactive Sandbox Tester
          </div>
          <input type="text" id="testSecret" class="tester-input" placeholder="API Secret (rev_sec_...)">
          <input type="text" id="testTo" class="tester-input" placeholder="Recipient (+9779841234567)" value="+9779841234567">
          <input type="text" id="testSender" class="tester-input" placeholder="Sender ID (REVOX)" value="REVOX">
          <input type="text" id="testMsg" class="tester-input" placeholder="Message text" value="Verification code 849201">
          <button class="btn-test" onclick="executeTestRequest()">Send Live Request</button>
          <pre id="testResult" class="test-result"></pre>
        </div>
      </aside>
    </div>
  </div>

  <script>
    const SNIPPETS = {
      curl: \`curl -X POST https://sms.revoxtelecom.com/api/v1/sms/send \\\\
  -H "Authorization: Bearer rev_sec_YOUR_API_SECRET" \\\\
  -H "Content-Type: application/json" \\\\
  -d '{
    "to": "+9779841234567",
    "sender": "REVOX",
    "message": "Your verification code is 849201"
  }'\`,
      node: \`const response = await fetch("https://sms.revoxtelecom.com/api/v1/sms/send", {
  method: "POST",
  headers: {
    "Authorization": "Bearer rev_sec_YOUR_API_SECRET",
    "Content-Type": "application/json"
  },
  body: JSON.stringify({
    to: "+9779841234567",
    sender: "REVOX",
    message: "Your verification code is 849201"
  })
});
const data = await response.json();
console.log(data);\`,
      python: \`import requests

url = "https://sms.revoxtelecom.com/api/v1/sms/send"
headers = {
    "Authorization": "Bearer rev_sec_YOUR_API_SECRET",
    "Content-Type": "application/json"
}
payload = {
    "to": "+9779841234567",
    "sender": "REVOX",
    "message": "Your verification code is 849201"
}

response = requests.post(url, json=payload, headers=headers)
print(response.json())\`,
      php: \`<?php
$curl = curl_init();
curl_setopt_array($curl, [
  CURLOPT_URL => "https://sms.revoxtelecom.com/api/v1/sms/send",
  CURLOPT_RETURNTRANSFER => true,
  CURLOPT_CUSTOMREQUEST => "POST",
  CURLOPT_POSTFIELDS => json_encode([
    "to" => "+9779841234567",
    "sender" => "REVOX",
    "message" => "Your verification code is 849201"
  ]),
  CURLOPT_HTTPHEADER => [
    "Authorization: Bearer rev_sec_YOUR_API_SECRET",
    "Content-Type: application/json"
  ],
]);
$response = curl_exec($curl);
curl_close($curl);
echo $response;\`,
      go: \`package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"io"
)

func main() {
	url := "https://sms.revoxtelecom.com/api/v1/sms/send"
	payload, _ := json.Marshal(map[string]string{
		"to":      "+9779841234567",
		"sender":  "REVOX",
		"message": "Your verification code is 849201",
	})

	req, _ := http.NewRequest("POST", url, bytes.NewBuffer(payload))
	req.Header.Set("Authorization", "Bearer rev_sec_YOUR_API_SECRET")
	req.Header.Set("Content-Type", "application/json")

	client := &http.Client{}
	resp, _ := client.Do(req)
	defer resp.Body.Close()

	body, _ := io.ReadAll(resp.Body)
	fmt.Println(string(body))
}\`
    };

    let currentLang = 'curl';
    document.getElementById('codeSnippet').textContent = SNIPPETS[currentLang];

    function switchLang(lang) {
      currentLang = lang;
      document.querySelectorAll('.lang-btn').forEach(btn => btn.classList.remove('active'));
      event.target.classList.add('active');
      document.getElementById('codeSnippet').textContent = SNIPPETS[lang];
    }

    function copySnippet(id) {
      const text = document.getElementById(id).textContent;
      navigator.clipboard.writeText(text);
      const btn = event.target;
      const original = btn.textContent;
      btn.textContent = 'Copied!';
      setTimeout(() => { btn.textContent = original; }, 1500);
    }

    function copyHost() {
      navigator.clipboard.writeText('https://sms.revoxtelecom.com/api/v1');
      alert('Copied host URL to clipboard');
    }

    function filterNav() {
      const q = document.getElementById('searchInput').value.toLowerCase();
      document.querySelectorAll('.sidebar-section a').forEach(el => {
        const text = el.textContent.toLowerCase();
        el.style.display = text.includes(q) ? 'flex' : 'none';
      });
    }

    async function executeTestRequest() {
      const secret = document.getElementById('testSecret').value.trim();
      const to = document.getElementById('testTo').value.trim();
      const sender = document.getElementById('testSender').value.trim();
      const message = document.getElementById('testMsg').value.trim();
      const resBox = document.getElementById('testResult');

      if (!secret) {
        alert('Please enter your API Secret (e.g. rev_sec_...)');
        return;
      }

      resBox.style.display = 'block';
      resBox.textContent = 'Sending request to gateway...';

      try {
        const res = await fetch('/api/v1/sms/send', {
          method: 'POST',
          headers: {
            'Authorization': 'Bearer ' + secret,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ to, sender, message })
        });
        const data = await res.json();
        resBox.textContent = 'HTTP ' + res.status + ' ' + res.statusText + '\\n' + JSON.stringify(data, null, 2);
      } catch (err) {
        resBox.textContent = 'Network Error: ' + err.message;
      }
    }
  </script>
</body>
</html>`;

    res.setHeader("Content-Type", "text/html");
    res.status(200).send(customPortalHtml);
  },
};
