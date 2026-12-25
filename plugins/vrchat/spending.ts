/**
 * What the collection cost, and where the money went.
 *
 * Counted from the price each product shows: the one its listing says now, or
 * the one a person typed over it for a sale. A product with no price is
 * counted as one and never as free, and how many there are is said beside
 * every sum they are missing from.
 */

import { label, language } from "../../src/i18n/index.js";
import type { Api, ObjectId, Summary } from "../../src/plugin-host/commands.js";
import { yen } from "./booth.js";
import { productsOf } from "./projects.js";
import { type Slot, slotsOf } from "./wardrobe.js";

export interface Priced {
  readonly id: ObjectId;
  readonly name: string;
  /** Whole yen. Nothing when no one said. */
  readonly price: number | undefined;
  readonly vendor: string | undefined;
  readonly category: string | undefined;
}

/** One bar: what a shop, a category or an avatar took. */
export interface Sum {
  /** What to narrow the grid by. */
  readonly key: string;
  readonly name: string;
  readonly yen: number;
  readonly products: number;
}

export function pricedFrom({ id, name, facets = {} }: Summary): Priced {
  const price = yen(facets["price"]);
  return {
    id,
    name: name ?? "",
    price: price === undefined ? undefined : Number(price),
    vendor: facets["vendor"],
    category: facets["category"],
  };
}

/** An amount as this language writes yen. */
export function money(amount: number): string {
  return new Intl.NumberFormat(language(), { style: "currency", currency: "JPY", currencyDisplay: "narrowSymbol" }).format(amount);
}

export function total(products: readonly Priced[]): number {
  return products.reduce((sum, { price }) => sum + (price ?? 0), 0);
}

const byCost = (a: Sum, b: Sum): number => b.yen - a.yen || b.products - a.products || a.name.localeCompare(b.name);

/** Sums by what a product says under one field. One that says nothing is in none. */
export function sumsBy(products: readonly Priced[], field: "vendor" | "category"): Sum[] {
  const groups = new Map<string, Priced[]>();
  for (const product of products) {
    const key = product[field];
    if (key) groups.set(key, [...(groups.get(key) ?? []), product]);
  }
  return [...groups]
    .map(([key, held]) => ({ key, name: field === "category" ? label(key) : key, yen: total(held), products: held.length }))
    .sort(byCost);
}

/** Sums by avatar: everything on disk for it, and the avatar itself. */
export function sumsByAvatar(products: readonly Priced[], slots: readonly Slot[]): Sum[] {
  const at = new Map(products.map((product) => [product.id, product]));
  return slots
    .map(({ id, label: name, onDisk, base }) => {
      const held = [...new Set([...onDisk, ...(base === undefined ? [] : [base])])].flatMap((object) => at.get(object) ?? []);
      return { key: id, name, yen: total(held), products: held.length };
    })
    .filter((sum) => sum.products > 0)
    .sort(byCost);
}

export interface Spending {
  readonly products: readonly Priced[];
  readonly slots: readonly Slot[];
}

/** How many products are asked about at a time. */
const BATCH = 500;

export async function spendingOf(api: Api): Promise<Spending> {
  const [ids, slots] = await Promise.all([productsOf(api, PRODUCTS), slotsOf(api)]);
  const every = [...ids];
  const products: Priced[] = [];
  for (let next = 0; next < every.length; next += BATCH) {
    const rows = await api.objectSummaries(every.slice(next, next + BATCH), ["price", "vendor", "category"], []);
    products.push(...rows.map(pricedFrom));
  }
  return { products, slots };
}

/** What makes something a product here. */
export const PRODUCTS = ["vrchat", "booth"];
