// The page. An installed plugin is plain JavaScript, so `h` stands where JSX would.

import { h, label, sizeInWords, t, ui, useEffect, useState } from "/@yukifile/sdk.js";
import { diskUse } from "./disk-use.js";

const PLUGIN = "example.disk-use";
const { CardGrid, Heading, InlineMessage, PageHead, Spinner, Stack } = ui;

async function read(api) {
  const field = (await api.settingGet(`${PLUGIN}/field`)) || "category";
  const largest = Number(await api.settingGet(`${PLUGIN}/largest`)) || 12;
  return { field, largest, ...(await diskUse(api, field)) };
}

export default function DiskUse({ api, generation, onOpen, onShow }) {
  const [state, setState] = useState({});

  // `generation` changes when the library does.
  useEffect(() => {
    let live = true;
    read(api).then(
      (found) => live && setState({ found }),
      (error) => live && setState({ problem: String(error?.message ?? error) }),
    );
    return () => {
      live = false;
    };
  }, [api, generation]);

  const { found, problem } = state;
  if (problem) return h(InlineMessage, { variant: "critical" }, problem);
  if (!found) return h(Spinner, { "aria-label": t("Adding up the files") });

  return h(
    Stack,
    { gap: "spacious" },
    h(PageHead, {
      title: t("Disk use"),
      detail: t("{size} in {n} objects", { size: sizeInWords(found.total), n: found.objects.length }),
    }),
    h(Bars, { groups: found.groups, field: found.field, onShow }),
    h(
      "section",
      null,
      h(Heading, { as: "h2", variant: "small" }, t("The largest")),
      h(CardGrid, {
        api,
        size: "small",
        label: t("The largest"),
        rows: found.objects.slice(0, found.largest).map(({ row, size }) => ({ ...row, name: `${row.name ?? row.path} · ${sizeInWords(size)}` })),
        onChoose: (row) => onOpen(row.id),
      }),
    ),
  );
}

/** One bar for each value, against the largest. Pressing one shows it in the grid. */
function Bars({ groups, field, onShow }) {
  const widest = groups[0]?.size || 1;
  return h(
    "div",
    { style: { display: "grid", gap: 4 } },
    groups.map(({ value, size }) =>
      h(
        "button",
        {
          key: value ?? "",
          type: "button",
          onClick: () => onShow({ fields: [{ field, value }] }),
          style: ROW,
        },
        h("span", null, value === null ? t("Not grouped") : label(value)),
        h("span", { style: { ...BAR, width: `${(size / widest) * 100}%` } }),
        h("span", { style: { textAlign: "right" } }, sizeInWords(size)),
      ),
    ),
  );
}

// The theme's own variables, so the page follows light and dark.
const ROW = {
  display: "grid",
  gridTemplateColumns: "140px minmax(0, 1fr) 80px",
  alignItems: "center",
  gap: 12,
  padding: "6px 8px",
  border: 0,
  background: "none",
  color: "var(--fgColor-default)",
  font: "inherit",
  textAlign: "left",
  cursor: "pointer",
};
const BAR = { height: 12, minWidth: 2, borderRadius: 6, background: "var(--bgColor-accent-emphasis)" };
