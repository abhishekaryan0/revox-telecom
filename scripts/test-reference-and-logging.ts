import assert from "node:assert/strict";
import { prisma } from "../src/lib/prisma.js";
import { referenceService } from "../src/modules/reference/reference.service.js";
import { customerService } from "../src/modules/customer/customer.service.js";
import { logger } from "../src/utils/logger.js";

let passed = 0;
let total = 0;

async function test(name: string, fn: () => Promise<void> | void) {
  total++;
  try {
    await fn();
    passed++;
    console.log(` [PASS] ${total}. ${name}`);
  } catch (err: any) {
    console.error(` [FAIL] ${total}. ${name}:`, err?.message || err);
    throw err;
  }
}

async function run() {
  console.log("=======================================================================");
  console.log("  REVOXTELECOM: REFERENCE DATA, VALIDATION & LOGGER VERIFICATION       ");
  console.log("=======================================================================");

  try {
    await test("Database preservation: 230 countries and 2,679 networks intact", async () => {
      const cCount = await prisma.mobileCountry.count();
      const nCount = await prisma.mobileNetwork.count();
      assert.ok(cCount >= 230, `Expected >=230 countries, got ${cCount}`);
      assert.ok(nCount >= 2679, `Expected >=2679 networks, got ${nCount}`);
    });

    await test("Reference Currencies seeded (40 ISO 4217 currencies)", async () => {
      const currencies = await referenceService.listCurrencies();
      assert.ok(currencies.length >= 40);
      assert.ok(currencies.some((c) => c.code === "USD" && c.symbol === "$"));
      assert.ok(currencies.some((c) => c.code === "EUR" && c.symbol === "€"));
      assert.ok(currencies.some((c) => c.code === "BDT"));
      assert.ok(currencies.some((c) => c.code === "INR"));
    });

    await test("Reference Timezones seeded (>= 400 IANA timezones)", async () => {
      const zones = await referenceService.listTimezones();
      assert.ok(zones.length >= 400);
      assert.ok(zones.some((z) => z.identifier === "Asia/Kolkata"));
      assert.ok(zones.some((z) => z.identifier === "Asia/Dhaka"));
      assert.ok(zones.some((z) => z.identifier === "UTC"));
    });

    await test("Reference Languages seeded (>= 20 ISO 639 languages)", async () => {
      const langs = await referenceService.listLanguages();
      assert.ok(langs.length >= 20);
      assert.ok(langs.some((l) => l.code === "en" && l.name === "English"));
    });

    await test("Country calling code & dependent MCC/operators resolve from DB", async () => {
      const bdList = await referenceService.listCountries("Bangladesh");
      const bd = bdList.find((c) => c.iso2 === "BD");
      assert.ok(bd);
      const cc = await referenceService.getCountryCallingCode(bd.id);
      assert.equal(cc.callingCode, "880");
      assert.equal(cc.formattedCallingCode, "+880");

      const mccs = await referenceService.getCountryMccs(bd.id);
      assert.ok(mccs.includes("470"));

      const ops = await referenceService.getCountryOperators(bd.id, { mcc: "470" });
      assert.ok(ops.some((o) => o.mnc === "01"));
    });

    await test("Backend rejects invalid currency code ('EURO') on customer rate creation", async () => {
      const anyCust = await prisma.customer.findFirst();
      if (anyCust) {
        await assert.rejects(
          () =>
            customerService.setRate(anyCust.id, {
              country: "Bangladesh",
              prefix: "880",
              rate: 0.01,
              currency: "EURO",
            }),
          /Unsupported or inactive ISO 4217 currency code/
        );
      }
    });

    await test("Structured logger redacts sensitive fields (apiKey, password, authorization)", () => {
      const origInfo = console.info;
      let captured = "";
      console.info = (msg?: any) => {
        captured = String(msg);
      };
      try {
        logger.info("SecurityTest", "Checking redaction", {
          apiKey: "sk_live_secret_12345",
          password: "super_secret_password",
          authorization: "Bearer jwt_token_here",
          safeField: "visible_value",
        });
      } finally {
        console.info = origInfo;
      }
      assert.ok(captured.includes("[REDACTED]"));
      assert.equal(captured.includes("sk_live_secret_12345"), false);
      assert.equal(captured.includes("super_secret_password"), false);
      assert.equal(captured.includes("jwt_token_here"), false);
      assert.ok(captured.includes("visible_value"));
    });

    console.log("=======================================================================");
    console.log(`  ALL REFERENCE, VALIDATION & LOGGER TESTS PASSED! (${passed}/${total})`);
    console.log("=======================================================================");
  } finally {
    await prisma.$disconnect();
  }
}

run()
  .then(() => process.exit(0))
  .catch(() => process.exit(1));
