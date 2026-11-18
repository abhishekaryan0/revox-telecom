import { prisma } from "../../lib/prisma.js";

export interface DestinationResolutionResult {
  rawDestination: string;
  e164: string;
  countryName: string;
  countryIso2: string;
  countryIso3: string;
  callingCode: string;
  mcc: string;
  mnc: string | null;
  operatorName: string | null;
  networkName: string | null;
  confidence: "VERIFIED" | "PREFIX_ESTIMATE" | "UNKNOWN";
  prefixMatched: string | null;
}

// Built-in standard ITU-T E.164 calling codes and major operator prefix mappings for fallback
const KNOWN_CALLING_CODES: Array<{
  code: string;
  name: string;
  iso2: string;
  iso3: string;
  mcc: string;
}> = [
  { code: "977", name: "Nepal", iso2: "NP", iso3: "NPL", mcc: "429" },
  { code: "880", name: "Bangladesh", iso2: "BD", iso3: "BGD", mcc: "470" },
  { code: "91", name: "India", iso2: "IN", iso3: "IND", mcc: "404" },
  { code: "1", name: "United States / Canada", iso2: "US", iso3: "USA", mcc: "310" },
  { code: "44", name: "United Kingdom", iso2: "GB", iso3: "GBR", mcc: "234" },
  { code: "971", name: "United Arab Emirates", iso2: "AE", iso3: "ARE", mcc: "424" },
  { code: "65", name: "Singapore", iso2: "SG", iso3: "SGP", mcc: "525" },
];

const KNOWN_PREFIX_OPERATORS: Array<{
  prefix: string;
  operator: string;
  mcc: string;
  mnc: string;
  countryIso2: string;
}> = [
  // Nepal (+977)
  { prefix: "+977984", operator: "Nepal Telecom (NTC)", mcc: "429", mnc: "01", countryIso2: "NP" },
  { prefix: "+977985", operator: "Nepal Telecom Postpaid", mcc: "429", mnc: "01", countryIso2: "NP" },
  { prefix: "+977986", operator: "Nepal Telecom (NTC)", mcc: "429", mnc: "01", countryIso2: "NP" },
  { prefix: "+977980", operator: "Ncell Axiata", mcc: "429", mnc: "02", countryIso2: "NP" },
  { prefix: "+977981", operator: "Ncell Axiata", mcc: "429", mnc: "02", countryIso2: "NP" },
  { prefix: "+977982", operator: "Ncell Axiata", mcc: "429", mnc: "02", countryIso2: "NP" },
  { prefix: "+977988", operator: "Smart Telecom", mcc: "429", mnc: "04", countryIso2: "NP" },
  // Bangladesh (+880)
  { prefix: "+88017", operator: "Grameenphone", mcc: "470", mnc: "01", countryIso2: "BD" },
  { prefix: "+88013", operator: "Grameenphone", mcc: "470", mnc: "01", countryIso2: "BD" },
  { prefix: "+88018", operator: "Robi Axiata", mcc: "470", mnc: "02", countryIso2: "BD" },
  { prefix: "+88016", operator: "Robi Axiata (Airtel)", mcc: "470", mnc: "02", countryIso2: "BD" },
  { prefix: "+88019", operator: "Banglalink", mcc: "470", mnc: "03", countryIso2: "BD" },
  { prefix: "+88014", operator: "Banglalink", mcc: "470", mnc: "03", countryIso2: "BD" },
  { prefix: "+88015", operator: "Teletalk", mcc: "470", mnc: "04", countryIso2: "BD" },
  // India (+91)
  { prefix: "+9198", operator: "Airtel / Jio Major", mcc: "404", mnc: "10", countryIso2: "IN" },
  { prefix: "+9199", operator: "Vodafone Idea / Airtel", mcc: "404", mnc: "20", countryIso2: "IN" },
  { prefix: "+9170", operator: "Reliance Jio", mcc: "405", mnc: "840", countryIso2: "IN" },
];

export const destinationResolverService = {
  /**
   * Normalize any input phone string to E.164 (+<digits>)
   */
  normalizeE164(dest: string = ""): string {
    const trimmed = (dest || "").trim();
    if (!trimmed) return "";
    const digitsOnly = trimmed.replace(/[^0-9]/g, "");
    if (!digitsOnly) return "";
    // If original already started with +, restore +
    return `+${digitsOnly}`;
  },

  /**
   * Deterministically resolve country and mobile operator details
   */
  async resolve(destination: string): Promise<DestinationResolutionResult> {
    const e164 = this.normalizeE164(destination);
    const digits = e164.replace("+", "");

    // 1. Check DB for exact or longest prefix match in MobileNumberPrefix
    try {
      const dbPrefixes = await prisma.mobileNumberPrefix.findMany({
        where: {
          prefix: { in: this.generateCandidatePrefixes(e164) },
        },
        include: {
          country: true,
          network: true,
        },
        orderBy: { prefix: "desc" },
      });

      if (dbPrefixes.length > 0) {
        const match = dbPrefixes[0];
        if (match) {
          return {
            rawDestination: destination,
            e164,
            countryName: match.country.countryName,
            countryIso2: match.country.iso2,
            countryIso3: match.country.iso3,
            callingCode: match.country.callingCode,
            mcc: match.network?.mcc || match.country.mcc,
            mnc: match.network?.mnc || null,
            operatorName: match.network?.operatorName || null,
            networkName: match.network?.networkName || null,
            confidence: match.verificationStatus as any || "VERIFIED",
            prefixMatched: match.prefix,
          };
        }
      }
    } catch {
      // Fall through to built-in prefix tables
    }

    // 2. Check built-in prefix operators
    const matchedKnownPrefix = KNOWN_PREFIX_OPERATORS.find((kp) => e164.startsWith(kp.prefix));
    const callingCodeMatch = KNOWN_CALLING_CODES.find((c) => digits.startsWith(c.code));

    if (matchedKnownPrefix && callingCodeMatch) {
      return {
        rawDestination: destination,
        e164,
        countryName: callingCodeMatch.name,
        countryIso2: callingCodeMatch.iso2,
        countryIso3: callingCodeMatch.iso3,
        callingCode: callingCodeMatch.code,
        mcc: matchedKnownPrefix.mcc,
        mnc: matchedKnownPrefix.mnc,
        operatorName: matchedKnownPrefix.operator,
        networkName: matchedKnownPrefix.operator,
        confidence: "PREFIX_ESTIMATE",
        prefixMatched: matchedKnownPrefix.prefix,
      };
    }

    // 3. Fallback to calling code country
    if (callingCodeMatch) {
      return {
        rawDestination: destination,
        e164,
        countryName: callingCodeMatch.name,
        countryIso2: callingCodeMatch.iso2,
        countryIso3: callingCodeMatch.iso3,
        callingCode: callingCodeMatch.code,
        mcc: callingCodeMatch.mcc,
        mnc: null,
        operatorName: null,
        networkName: null,
        confidence: "PREFIX_ESTIMATE",
        prefixMatched: `+${callingCodeMatch.code}`,
      };
    }

    // 4. Default Unknown
    return {
      rawDestination: destination,
      e164,
      countryName: "International",
      countryIso2: "XX",
      countryIso3: "XXX",
      callingCode: "0",
      mcc: "000",
      mnc: null,
      operatorName: null,
      networkName: null,
      confidence: "UNKNOWN",
      prefixMatched: null,
    };
  },

  generateCandidatePrefixes(e164: string): string[] {
    const candidates: string[] = [];
    for (let len = e164.length; len >= 2; len--) {
      candidates.push(e164.slice(0, len));
    }
    return candidates;
  },

  async getCountries() {
    return prisma.mobileCountry.findMany({
      orderBy: { countryName: "asc" },
      include: {
        networks: true,
      },
    });
  },

  async getNetworks(countryId?: string) {
    const where = countryId ? { mobileCountryId: countryId } : {};
    return prisma.mobileNetwork.findMany({
      where,
      orderBy: { operatorName: "asc" },
      include: { country: true },
    });
  },

  async getPrefixes(limit = 100) {
    return prisma.mobileNumberPrefix.findMany({
      take: limit,
      orderBy: { prefix: "asc" },
      include: { country: true, network: true },
    });
  },
};
