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

    // Modern Developer Portal powered by Scalar
    const scalarHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>RevoxTelecom API Documentation</title>
    <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%230284c7'><path d='M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5'/></svg>" />
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
    <style>
      body {
        margin: 0;
        padding: 0;
        background-color: #0b1120;
        font-family: 'Inter', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      .revox-top-banner {
        position: sticky;
        top: 0;
        z-index: 1000;
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 28px;
        background: #0f172a;
        border-bottom: 1px solid #1e293b;
        color: #f8fafc;
        font-size: 13px;
      }
      .revox-brand {
        display: flex;
        align-items: center;
        gap: 10px;
        font-weight: 700;
        color: #f8fafc;
      }
      .revox-brand-pill {
        background: rgba(14, 165, 233, 0.15);
        color: #38bdf8;
        padding: 2px 8px;
        border-radius: 9999px;
        font-size: 11px;
        font-weight: 600;
        border: 1px solid rgba(56, 189, 248, 0.3);
      }
      .revox-host-tag {
        font-family: 'JetBrains Mono', monospace;
        color: #38bdf8;
        background: rgba(15, 23, 42, 0.8);
        padding: 4px 12px;
        border-radius: 6px;
        border: 1px solid rgba(56, 189, 248, 0.25);
        font-size: 12px;
      }
      .revox-links a {
        color: #cbd5e1;
        text-decoration: none;
        transition: color 0.15s;
        font-size: 12px;
        padding: 5px 12px;
        border-radius: 6px;
        background: rgba(255, 255, 255, 0.05);
        border: 1px solid rgba(255, 255, 255, 0.1);
      }
      .revox-links a:hover {
        color: #38bdf8;
        border-color: rgba(56, 189, 248, 0.3);
      }
    </style>
  </head>
  <body>
    <div class="revox-top-banner">
      <div class="revox-brand">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M12 2L2 7L12 12L22 7L12 2Z" fill="#38bdf8"/>
          <path d="M2 17L12 22L22 17" stroke="#38bdf8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M2 12L12 17L22 12" stroke="#38bdf8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <span>RevoxTelecom</span>
        <span class="revox-brand-pill">API Reference</span>
      </div>
      <div class="revox-host-tag">
        Host: https://sms.revoxtelecom.com/api/v1
      </div>
      <div class="revox-links">
        <a href="/api/v1/docs/openapi.json" target="_blank" download="revox-openapi.json">&#x2913; Download OpenAPI Spec</a>
      </div>
    </div>

    <script
      id="api-reference"
      data-url="/api/v1/docs/openapi.json"
      data-configuration='{
        "theme": "purple",
        "layout": "modern",
        "showSidebar": true,
        "darkMode": true,
        "defaultHttpClient": {
          "targetKey": "shell",
          "clientKey": "curl"
        },
        "searchHotKey": "k",
        "hiddenClients": [],
        "servers": [
          {
            "url": "https://sms.revoxtelecom.com/api/v1",
            "description": "Production Gateway (sms.revoxtelecom.com)"
          }
        ],
        "metaData": {
          "title": "RevoxTelecom API Documentation",
          "description": "Wholesale SMS Gateway API for sending messages, tracking delivery status, and checking account balance."
        }
      }'></script>
    <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference"></script>
  </body>
</html>`;

    res.setHeader("Content-Type", "text/html");
    res.status(200).send(scalarHtml);
  },
};
