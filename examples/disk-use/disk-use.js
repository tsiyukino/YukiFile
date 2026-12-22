// What takes up the space. No page and no React here, so it can be tested alone.

/** How many objects are asked about at once. */
const PAGE = 500;

/**
 * The bytes at each known path: a file's own size, or a folder's files added up.
 *
 * Every file is added to the folders above it once, so the work grows with the
 * number of files and not with files times objects.
 */
export function sizesOf(entries, paths) {
  const sizes = new Map(paths.map((path) => [path, 0]));
  for (const entry of entries) {
    if (entry.size === null) continue;
    for (let at = entry.path; at !== ""; at = at.slice(0, Math.max(at.lastIndexOf("/"), 0))) {
      if (sizes.has(at)) sizes.set(at, sizes.get(at) + entry.size);
    }
  }
  return sizes;
}

/** Everything that holds nothing else: a grouping's size is that of its contents. */
async function leavesOf(api, field) {
  const rows = [];
  for (let offset = 0; ; offset += PAGE) {
    const page = await api.objectQuery({}, "name", offset, PAGE);
    if (page.ids.length > 0) rows.push(...(await api.objectSummaries(page.ids, [field], [])));
    if (page.ids.length === 0 || offset + page.ids.length >= page.total) break;
  }
  return rows.filter((row) => (row.children ?? 0) === 0);
}

/** Objects with their sizes, largest first, and what each value of `field` adds up to. */
export async function diskUse(api, field) {
  const [entries, known, rows] = await Promise.all([api.fsWalk(null), api.pathList(), leavesOf(api, field)]);
  const sizes = sizesOf(entries, known.map((at) => at.path));
  const of = new Map();
  for (const at of known) of.set(at.object, (of.get(at.object) ?? 0) + (sizes.get(at.path) ?? 0));

  const objects = rows.map((row) => ({ row, size: of.get(row.id) ?? 0 })).sort((a, b) => b.size - a.size);
  const groups = new Map();
  for (const { row, size } of objects) {
    const value = row.facets?.[field] ?? null;
    groups.set(value, (groups.get(value) ?? 0) + size);
  }
  return {
    total: objects.reduce((sum, object) => sum + object.size, 0),
    objects,
    groups: [...groups].map(([value, size]) => ({ value, size })).sort((a, b) => b.size - a.size),
  };
}
