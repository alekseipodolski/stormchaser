// WGSL allows a shader 8192 bytes of variables in the private address space: https://www.w3.org/TR/WGSL/#limits. Safari refuses a shader with
// more, and a part of the picture is missing. Chromium does not check it, so the variables are added up here.
export const privateLimit = 8192;

interface Layout { readonly size: number; readonly align: number }

/** Size of a type as WGSL lays it out, bytes. */
function layoutOf(type: string, structs: ReadonlyMap<string, readonly string[]>): Layout {
  const name = type.trim();
  if (/^(f32|i32|u32|bool)$/.test(name)) return { size: 4, align: 4 };
  const vector = /^vec([234])/.exec(name);
  if (vector) return { size: Number(vector[1]) * 4, align: vector[1] === '2' ? 8 : 16 };
  const matrix = /^mat([234])x([234])/.exec(name);
  if (matrix) return { size: Number(matrix[1]) * (matrix[2] === '2' ? 8 : 16), align: matrix[2] === '2' ? 8 : 16 };
  const list = /^array<\s*(.+?)\s*,\s*(\d+)u?\s*>$/.exec(name);
  if (list?.[1]) {
    const { size, align } = layoutOf(list[1], structs);
    return { size: Math.ceil(size / align) * align * Number(list[2]), align };
  }
  const members = structs.get(name);
  if (!members) throw new Error(`Unknown type ${name}`);
  let [end, largest] = [0, 4];
  for (const member of members) {
    const { size, align } = layoutOf(member, structs);
    end = Math.ceil(end / align) * align + size;
    largest = Math.max(largest, align);
  }
  return { size: Math.ceil(end / largest) * largest, align: largest };
}

/** Bytes of all private variables of a shader in WGSL. */
export function privateBytes(code: string): number {
  const structs = new Map([...code.matchAll(/struct\s+(\w+)\s*\{([^}]*)\}/g)].map(([, name = '', body = '']) =>
    [name, [...body.matchAll(/\w+\s*:\s*((?:array<[^\n]*>)|[^,\n]+)/g)].map(([, type = '']) => type)]));
  return [...code.matchAll(/var<private>\s*\w+\s*:\s*([^;=]+)/g)].reduce((sum, [, type = '']) => sum + layoutOf(type, structs).size, 0);
}
