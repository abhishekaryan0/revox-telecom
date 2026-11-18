import { prisma } from "../src/lib/prisma.js";

async function main() {
  console.log("Seeding wholesale switching, destination and routing rules...");

  // 1. Mobile Countries
  const nepal = await prisma.mobileCountry.upsert({
    where: { iso2: "NP" },
    update: {},
    create: {
      countryName: "Nepal",
      iso2: "NP",
      iso3: "NPL",
      callingCode: "977",
      mcc: "429",
      status: "ACTIVE",
    },
  });

  const bangladesh = await prisma.mobileCountry.upsert({
    where: { iso2: "BD" },
    update: {},
    create: {
      countryName: "Bangladesh",
      iso2: "BD",
      iso3: "BGD",
      callingCode: "880",
      mcc: "470",
      status: "ACTIVE",
    },
  });

  // 2. Mobile Networks
  const ncell = await prisma.mobileNetwork.upsert({
    where: { mcc_mnc: { mcc: "429", mnc: "02" } },
    update: {},
    create: {
      mobileCountryId: nepal.id,
      operatorName: "Ncell Axiata",
      networkName: "Ncell Nepal",
      mcc: "429",
      mnc: "02",
      status: "ACTIVE",
    },
  });

  const ntc = await prisma.mobileNetwork.upsert({
    where: { mcc_mnc: { mcc: "429", mnc: "01" } },
    update: {},
    create: {
      mobileCountryId: nepal.id,
      operatorName: "Nepal Telecom (NTC)",
      networkName: "Namaste Mobile",
      mcc: "429",
      mnc: "01",
      status: "ACTIVE",
    },
  });

  // 3. Prefixes
  const prefixes = [
    { countryId: nepal.id, networkId: ncell.id, prefix: "977980" },
    { countryId: nepal.id, networkId: ncell.id, prefix: "977981" },
    { countryId: nepal.id, networkId: ncell.id, prefix: "977982" },
    { countryId: nepal.id, networkId: ntc.id, prefix: "977984" },
    { countryId: nepal.id, networkId: ntc.id, prefix: "977985" },
    { countryId: nepal.id, networkId: ntc.id, prefix: "977986" },
  ];

  for (const p of prefixes) {
    await prisma.mobileNumberPrefix.upsert({
      where: { prefix: p.prefix },
      update: {},
      create: {
        mobileCountryId: p.countryId,
        mobileNetworkId: p.networkId,
        prefix: p.prefix,
        numberLengthMin: 13,
        numberLengthMax: 13,
        verificationStatus: "VERIFIED",
      },
    });
  }

  // 4. Failover Policy
  const existingFailover = await prisma.failoverPolicy.findFirst({ where: { isDefault: true } });
  if (!existingFailover) {
    await prisma.failoverPolicy.create({
      data: {
        name: "Default Wholesale Circuit Breaker",
        enabled: true,
        maxAttempts: 3,
        connectionTimeoutMs: 3500,
        responseTimeoutMs: 5000,
        retryableErrorCodes: "504,502,503,429,TIMEOUT,ESME_RSYSERR,ESME_RTHROTTLED",
        nonRetryableErrorCodes: "400,401,403,ESME_RINVDSTADR,ESME_RINVSNDADR",
        failoverCooldownSec: 60,
        maxFailoverDepth: 2,
        isDefault: true,
      },
    });
  }

  // 5. Suppliers
  const ejoin = await prisma.supplier.findFirst({ where: { code: "SUP-EJOIN-EIMS" } });
  const bulksms = await prisma.supplier.findFirst({ where: { code: "SUP-BULKSMS-BD" } });

  if (ejoin) {
    // 6. Route Group
    const existingGroup = await prisma.routeGroup.findUnique({ where: { groupCode: "RG-SA-TIER1" } });
    let rg = existingGroup;
    if (!rg) {
      rg = await prisma.routeGroup.create({
        data: {
          groupCode: "RG-SA-TIER1",
          name: "South Asia Carrier Tier-1 Group",
          description: "High-priority wholesale aggregation group for Nepal and South Asia traffic with auto-failover",
          destinationCountry: "NP",
          strategy: "PRIORITY_FAILOVER",
          status: "ACTIVE",
          defaultFallback: bulksms ? bulksms.id : null,
        },
      });

      // Add members
      await prisma.routeGroupMember.create({
        data: {
          routeGroupId: rg.id,
          supplierId: ejoin.id,
          priorityOrder: 1,
          trafficWeight: 80,
          supplierCostReference: 0.0092,
          tpsLimit: 250,
          enabled: true,
          failoverEligible: true,
          healthStatus: "HEALTHY",
        },
      });

      if (bulksms) {
        await prisma.routeGroupMember.create({
          data: {
            routeGroupId: rg.id,
            supplierId: bulksms.id,
            priorityOrder: 2,
            trafficWeight: 20,
            supplierCostReference: 0.0098,
            tpsLimit: 150,
            enabled: true,
            failoverEligible: true,
            healthStatus: "HEALTHY",
          },
        });
      }
    }

    // 7. Routing Rules
    const existingRule1 = await prisma.routingRule.findUnique({ where: { ruleCode: "RR-NP-PREM" } });
    if (!existingRule1) {
      await prisma.routingRule.create({
        data: {
          ruleCode: "RR-NP-PREM",
          name: "Nepal Direct Premium Route",
          description: "Primary wholesale route for Nepal prefix (+977) via EJOIN EIMS direct gateway",
          policyType: "PREFIX_BASED",
          targetSupplierId: ejoin.id,
          priority: 1,
          supplierBaseCost: 0.0092,
          customerSellingRate: 0.0145,
          grossMargin: 0.0053,
          currency: "USD",
          tpsCeiling: 250,
          status: "ACTIVE",
          conditions: {
            create: [
              {
                conditionType: "PREFIX",
                operator: "STARTS_WITH",
                value: "977",
                logicGate: "AND",
              },
            ],
          },
        },
      });
    }

    const existingRule2 = await prisma.routingRule.findUnique({ where: { ruleCode: "RR-SA-LCR" } });
    if (!existingRule2 && rg) {
      await prisma.routingRule.create({
        data: {
          ruleCode: "RR-SA-LCR",
          name: "South Asia LCR Tier-1 Group Route",
          description: "Lowest-Cost Routing with multi-carrier priority failover across South Asia group",
          policyType: "COUNTRY_BASED",
          targetRouteGroupId: rg.id,
          priority: 2,
          supplierBaseCost: 0.0085,
          customerSellingRate: 0.0135,
          grossMargin: 0.0050,
          currency: "USD",
          tpsCeiling: 200,
          status: "ACTIVE",
          conditions: {
            create: [
              {
                conditionType: "COUNTRY",
                operator: "EQUALS",
                value: "NP",
                logicGate: "AND",
              },
            ],
          },
        },
      });
    }
  }

  console.log("Wholesale switching seeding completed successfully!");
}

main()
  .catch((e) => {
    console.error("Seed error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
