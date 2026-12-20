import assert from "assert";
import { prisma } from "../src/lib/prisma.js";
import { parseListQuery } from "../src/common/pagination/pagination.validation.js";
import { buildPaginationMeta } from "../src/common/pagination/pagination.util.js";
import { customerService } from "../src/modules/customer/customer.service.js";
import { supplierService } from "../src/modules/supplier/supplier.service.js";
import { monitoringService } from "../src/modules/monitoring/monitoring.service.js";
import { invoiceService } from "../src/modules/invoice/invoice.service.js";
import { smppService } from "../src/modules/smpp/smpp.service.js";
import { ipWhitelistService } from "../src/modules/ip-whitelist/ip-whitelist.service.js";

function assertThrowsSync(fn: () => unknown, label: string) {
  let threw = false;
  try {
    fn();
  } catch {
    threw = true;
  }
  assert(threw, `Expected ${label} to throw`);
}

async function main() {
  console.log("1. Testing parseListQuery validation & buildPaginationMeta...");
  const defaults = parseListQuery({});
  assert.strictEqual(defaults.page, 1);
  assert.strictEqual(defaults.limit, 25);
  assert.strictEqual(defaults.skip, 0);
  assert.strictEqual(defaults.sortOrder, "desc");

  assertThrowsSync(() => parseListQuery({ page: 0 }), "page=0");
  assertThrowsSync(() => parseListQuery({ page: -1 }), "page=-1");
  assertThrowsSync(() => parseListQuery({ limit: 0 }), "limit=0");
  assertThrowsSync(() => parseListQuery({ limit: 101 }), "limit=101");
  assertThrowsSync(
    () => parseListQuery({ sortBy: "passwordHash" }, { allowedSortFields: ["createdAt", "name"] }),
    "unsupported sortBy"
  );

  const meta = buildPaginationMeta(2, 25, 120);
  assert.strictEqual(meta.total, 120);
  assert.strictEqual(meta.totalRecords, 120);
  assert.strictEqual(meta.totalPages, 5);
  assert.strictEqual(meta.hasNextPage, true);
  assert.strictEqual(meta.hasPreviousPage, true);
  console.log("   parseListQuery & buildPaginationMeta passed.");

  console.log("2. Testing paginated service endpoints against PostgreSQL...");
  const checks = await Promise.all([
    customerService.list({ page: 1, limit: 10, status: "ALL", connectionType: "ALL", sortBy: "createdAt", sortOrder: "desc" }),
    customerService.listAllMessages({ page: 1, limit: 10 }),
    customerService.listAllTransactions({ page: 1, limit: 10 }),
    customerService.listAllWallets({ page: 1, limit: 10 }),
    customerService.listAllApiCredentials({ page: 1, limit: 10 }),
    customerService.listAllRates({ page: 1, limit: 10 }),
    supplierService.list({ page: 1, limit: 10, protocol: "ALL", status: "ALL", sortBy: "createdAt", sortOrder: "desc" }),
    supplierService.listAllRates({ page: 1, limit: 10 }),
    monitoringService.getApiLogs({ page: 1, limit: 10 }),
    monitoringService.getSmppLogs({ page: 1, limit: 10 }),
    monitoringService.getSupplierRequestLogs({ page: 1, limit: 10 }),
    monitoringService.getSystemEvents({ page: 1, limit: 10 }),
    monitoringService.getAuditLogs({ page: 1, limit: 10 }),
    invoiceService.listInvoices({ page: 1, limit: 10, status: "ALL" }),
    smppService.listAccounts({ page: 1, limit: 10 }),
    ipWhitelistService.listRules({ page: 1, limit: 10, status: "ALL", protocol: "ALL" }),
  ]);

  const names = [
    "customerService.list",
    "customerService.listAllMessages",
    "customerService.listAllTransactions",
    "customerService.listAllWallets",
    "customerService.listAllApiCredentials",
    "customerService.listAllRates",
    "supplierService.list",
    "supplierService.listAllRates",
    "monitoringService.getApiLogs",
    "monitoringService.getSmppLogs",
    "monitoringService.getSupplierRequestLogs",
    "monitoringService.getSystemEvents",
    "monitoringService.getAuditLogs",
    "invoiceService.listInvoices",
    "smppService.listAccounts",
    "ipWhitelistService.listRules",
  ];

  checks.forEach((res: any, idx) => {
    const p = res.pagination;
    assert(p, `${names[idx]} missing pagination`);
    assert(typeof p.totalRecords === "number", `${names[idx]} missing totalRecords`);
    assert(typeof p.totalPages === "number", `${names[idx]} missing totalPages`);
    assert(typeof p.hasNextPage === "boolean", `${names[idx]} missing hasNextPage`);
    assert(typeof p.hasPreviousPage === "boolean", `${names[idx]} missing hasPreviousPage`);
    console.log(`   [OK] ${names[idx]} -> totalRecords=${p.totalRecords}, totalPages=${p.totalPages}`);
  });

  // Verify Ming_SMKT & Ming_DMKT suppliers exist
  const mingSearch = await supplierService.list({
    page: 1,
    limit: 10,
    search: "Ming_",
    protocol: "ALL",
    status: "ALL",
    sortBy: "createdAt",
    sortOrder: "desc",
  });
  const codes = mingSearch.items.map((s: any) => s.code);
  assert(codes.includes("MING_SMKT") && codes.includes("MING_DMKT"), `Expected MING_SMKT and MING_DMKT, got ${codes.join(", ")}`);
  console.log(`   [OK] Verified suppliers in DB: ${codes.join(", ")}`);

  console.log("ALL PAGINATION & SUPPLIER CHECKS PASSED.");
}

main()
  .catch((err) => {
    console.error("TEST FAILED:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
