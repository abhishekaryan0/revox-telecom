import { ISupplierAdapter } from "./supplier.adapter.interface.js";
import { EjoinEimsAdapter } from "./ejoin-eims.adapter.js";
import { BulkSmsBdAdapter } from "./bulksmsbd.adapter.js";
import { GenericHttpAdapter } from "./generic-http.adapter.js";
import { SmppSupplierAdapter } from "./smpp-supplier.adapter.js";
import { LaafficAdapter } from "./laaffic.adapter.js";

const ejoinAdapter = new EjoinEimsAdapter();
const bulkSmsBdAdapter = new BulkSmsBdAdapter();
const genericAdapter = new GenericHttpAdapter();
const smppAdapter = new SmppSupplierAdapter();
const laafficAdapter = new LaafficAdapter();

export function getSupplierAdapter(
  supplierCodeOrType?: string | null,
  metadata?: any,
  protocol?: string | null
): ISupplierAdapter {
  const code = (supplierCodeOrType || "").toLowerCase();
  const adapterType = metadata?.adapterType ? String(metadata.adapterType).toLowerCase() : "";
  const proto = String(protocol || "").toUpperCase();

  if (proto === "SMPP" || adapterType === "smpp") {
    return smppAdapter;
  }

  if (code.includes("ejoin") || code.includes("eims") || adapterType === "ejoin-eims") {
    return ejoinAdapter;
  }

  if (code.includes("bulksms") || code.includes("bd") || adapterType === "bulksmsbd") {
    return bulkSmsBdAdapter;
  }

  if (code.includes("laaffic") || adapterType === "laaffic") {
    return laafficAdapter;
  }

  return genericAdapter;
}

export function isBulkSmsBdSupplier(
  supplierCodeOrType?: string | null,
  metadata?: any,
  supplierName?: string | null
): boolean {
  const code = (supplierCodeOrType || "").toLowerCase();
  const name = (supplierName || "").toLowerCase();
  const adapterType = metadata?.adapterType ? String(metadata.adapterType).toLowerCase() : "";
  return code.includes("bulksms") || name.includes("bulksmsbd") || adapterType === "bulksmsbd";
}
