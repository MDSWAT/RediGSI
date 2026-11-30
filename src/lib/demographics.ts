import type { Community } from "./types";

function reportedCount(value: unknown): number | undefined {
  if (typeof value === "number")
    return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  if (!/^(?:\d+|\d{1,3}(?:[,. ]\d{3})+)$/.test(text)) return undefined;
  const count = Number(text.replace(/[,. ]/g, ""));
  return Number.isSafeInteger(count) ? count : undefined;
}

export function localityPopulation(community: Community): number | undefined {
  return reportedCount(community.extra?.["Pop. totala"]);
}

export function romaCensusPopulation(community: Community): number | undefined {
  return reportedCount(community.extra?.["Romi recens."]);
}

export function demographicTotals(communities: Community[]) {
  let population = 0, populationRecords = 0, roma = 0, romaRecords = 0;
  for (const community of communities) {
    const total = localityPopulation(community);
    const census = romaCensusPopulation(community);
    if (total !== undefined) { population += total; populationRecords++; }
    if (census !== undefined) { roma += census; romaRecords++; }
  }
  return { population, populationRecords, roma, romaRecords };
}
