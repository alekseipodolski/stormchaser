export interface Cell { readonly label: string; /** An address of a picture, also as data. */ readonly source: string }

const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');

/** The page of a sheet: pictures row by row, each 960 px wide with its label above it. */
export const sheetPage = (cells: readonly Cell[], columns: number) => `<!doctype html><meta charset="utf-8"><style>
body { margin: 0; background: #222; }
main { display: grid; grid-template-columns: repeat(${columns}, 960px); gap: 6px; width: max-content; padding: 6px; }
figure { margin: 0; } img { display: block; width: 100%; }
figcaption { padding: 6px 10px; font: 700 24px sans-serif; color: #fff; }
</style><main>${cells.map(({ label, source }) => `<figure><figcaption>${escape(label)}</figcaption><img src="${escape(source)}"></figure>`).join('')}</main>`;
