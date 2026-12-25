/**
 * The spending page: what the collection cost, by shop, category and avatar.
 *
 * Every chart is a table with a bar drawn in it, so a figure is always there
 * to read beside its bar, and every row is a way back to the things it
 * counts.
 */

import { TagIcon } from "@primer/octicons-react";
import { useId, useState } from "react";

import { label, language, t, tn } from "../../src/i18n/index.js";
import type { ViewProps } from "../../src/plugin-host/panel.js";
import { ui } from "../../src/ui/kit.js";
import { useRead } from "./parts.js";
import { AVATARS } from "./roster.js";
import { PRODUCTS, type Sum, spendingOf, sumsBy, sumsByAvatar, total } from "./spending.js";

const { Blankslate, Button, InlineMessage, PageHead, Spinner } = ui;

/** How many bars a chart starts with. */
const FEW = 8;

/** An amount as this language writes yen. */
function money(amount: number): string {
  return new Intl.NumberFormat(language(), { style: "currency", currency: "JPY", currencyDisplay: "narrowSymbol" }).format(amount);
}

export default function Spending({ api, generation, onOpen, onShow }: ViewProps): React.JSX.Element {
  const { value, problem } = useRead(() => spendingOf(api), [api, generation]);
  if (problem) return <InlineMessage variant="critical">{problem}</InlineMessage>;
  if (!value) return <Spinner aria-label={t("Adding it up")} />;

  const { products, slots } = value;
  const priced = products.filter(({ price }) => price !== undefined);
  const silent = products.length - priced.length;
  const unpriced = (): void => onShow({ properties: PRODUCTS, fields: [{ field: "price", value: null }] });
  if (priced.length === 0) return <NoPrices />;

  const free = priced.filter(({ price }) => price === 0).length;
  const shops = sumsBy(products, "vendor");
  const dearest = priced
    .map(({ id, name, price = 0 }) => ({ key: id, name, yen: price, products: 1 }))
    .sort((a, b) => b.yen - a.yen || a.name.localeCompare(b.name))
    .slice(0, FEW);

  return (
    <div>
      <PageHead title={label("spending")} detail={t("At the price each listing shows, or the one you typed over it.")} />
      <dl className="vrc-tiles">
        <Tile name={t("In all")} value={money(total(products))}>
          {silent === 0 ? (
            t("Every product has a price.")
          ) : (
            <>
              {tn(silent, "{n} product has no price and is not in this.", "{n} products have no price and are not in this.")}{" "}
              <button type="button" className="yk-link" onClick={unpriced}>
                {t("Show them")}
              </button>
            </>
          )}
        </Tile>
        <Tile name={t("Products")} value={products.length.toLocaleString(language())}>
          {free > 0 && tn(free, "{n} of them free", "{n} of them free")}
        </Tile>
        <Tile name={t("Shops")} value={shops.length.toLocaleString(language())} />
        <Tile name={t("A product, on average")} value={money(Math.round(total(priced) / priced.length))} />
      </dl>
      <div className="vrc-charts">
        <Bars name={t("By shop")} rows={shops} onChoose={(key) => onShow({ fields: [{ field: "vendor", value: key }] })} />
        <Bars
          name={t("By category")}
          rows={sumsBy(products, "category")}
          onChoose={(key) => onShow({ fields: [{ field: "category", value: key }] })}
        />
        <Bars
          name={t("By avatar")}
          note={t("What fits several avatars is counted for each of them.")}
          rows={sumsByAvatar(products, slots)}
          onChoose={(key) => onShow({ terms: [{ vocab: AVATARS, term: key }] })}
        />
        <Bars name={t("What cost most")} rows={dearest} single onChoose={onOpen} />
      </div>
    </div>
  );
}

function Tile({
  name,
  value,
  children,
}: {
  readonly name: string;
  readonly value: string;
  readonly children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{value}</dd>
      {children && <dd className="vrc-quiet">{children}</dd>}
    </div>
  );
}

function Bars({
  name,
  note,
  rows,
  single = false,
  onChoose,
}: {
  readonly name: string;
  readonly note?: string;
  readonly rows: readonly Sum[];
  /** Each row is one product, so counting them says nothing. */
  readonly single?: boolean;
  readonly onChoose: (key: string) => void;
}): React.JSX.Element | null {
  const [all, setAll] = useState(false);
  const heading = useId();
  const most = Math.max(...rows.map((row) => row.yen), 1);
  if (rows.length === 0) return null;
  return (
    <section className="vrc-chart" aria-labelledby={heading}>
      <h3 id={heading}>{name}</h3>
      {note && <p className="vrc-quiet">{note}</p>}
      <table aria-labelledby={heading}>
        <tbody>
          {(all ? rows : rows.slice(0, FEW)).map((row) => (
            <tr key={row.key}>
              <th scope="row">
                <button type="button" className="yk-link" title={row.name} onClick={() => onChoose(row.key)}>
                  {row.name}
                </button>
              </th>
              <td>
                <span className="vrc-bar" style={{ "--share": row.yen / most } as React.CSSProperties}>
                  {money(row.yen)}
                </span>
              </td>
              {!single && <td className="vrc-quiet">{tn(row.products, "{n} product", "{n} products")}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {!all && rows.length > FEW && (
        <Button size="small" variant="invisible" onClick={() => setAll(true)}>
          {t("Show all {n}", { n: rows.length })}
        </Button>
      )}
    </section>
  );
}

function NoPrices(): React.JSX.Element {
  return (
    <Blankslate>
      <Blankslate.Visual>
        <TagIcon size={24} />
      </Blankslate.Visual>
      <Blankslate.Heading>{t("No prices yet")}</Blankslate.Heading>
      <Blankslate.Description>
        {t("Prices come with the Booth listings: run Fetch Booth listings from the library's menu, or type one on a product's page.")}
      </Blankslate.Description>
    </Blankslate>
  );
}
