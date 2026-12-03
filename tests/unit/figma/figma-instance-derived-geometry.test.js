import { expect, it } from "vitest";
import { decodeFigmaVector } from "../../../src/canvas/figma/figma-vector.js";
import { expandInstances } from "../../../src/canvas/figma/figma-instances.js";

it("applies derived child fill and stroke geometry without mutating the master", () => {
  const guid = localID => ({ sessionID: 1, localID });
  const master = { guid: guid(1), type: "COMPONENT" };
  const child = { guid: guid(2), parentIndex: { guid: master.guid }, type: "RECTANGLE", fillGeometry: "master" };
  const instance = { guid: guid(3), type: "INSTANCE", symbolData: { symbolID: master.guid },
    derivedSymbolData: [{ guidPath: { guids: [child.guid] }, fillGeometry: "derived-fill", strokeGeometry: "derived-stroke" }] };
  const expanded = expandInstances([master, child, instance]);
  const copy = expanded.find(node => node.parentIndex?.guid.localID === 3);
  expect(copy.fillGeometry).toBe("derived-fill");
  expect(copy.strokeGeometry).toBe("derived-stroke");
  expect(child.fillGeometry).toBe("master");
});

it("combines occurrence scales, keeps host geometry and scopes native snapshots to their nested instance", () => {
  const guid = localID => ({ sessionID: 3, localID });
  const node = (id, parent, type, extra = {}) => ({ guid: guid(id), type,
    parentIndex: { guid: guid(parent), position: String(id) }, ...extra });
  const nested = (id, x) => node(id, 21, "INSTANCE", {
    name: "Nested" + id, size: { x: 10, y: 6 }, transform: { m02: x, m12: 0 },
    symbolData: { symbolID: guid(11), uniformScaleFactor: 0.5 },
    stackHorizontalPadding: 3,
  });
  const path = (...ids) => ({ guids: ids.map(guid) });
  const records = [node(11, 1, "SYMBOL"), node(12, 11, "RECTANGLE", {
    size: { x: 16, y: 8 }, transform: { m02: 6, m12: 4 }, cornerRadius: 4, fillGeometry: [{ commandsBlob: 0 }],
  }), node(21, 1, "SYMBOL"), nested(22, 0), nested(23, 12), node(31, 1, "INSTANCE", {
    size: { x: 17, y: 4 }, symbolData: { symbolID: guid(21), uniformScaleFactor: 0.5,
      symbolOverrides: [{ guidPath: path(21), size: { x: 34, y: 8 } },
        { guidPath: path(22), parameterConsumptionMap: { entries: [{ variableField: "STACK_PADDING_LEFT",
          variableData: { value: { alias: { guid: guid(41) } } } }] } }] },
    derivedSymbolData: [{ guidPath: path(22), size: { x: 6.5, y: 4 } },
      { guidPath: path(22, 12), transform: { m02: 4, m12: 1 }, fillGeometry: [{ commandsBlob: 1 }] }],
  }), node(41, 1, "VARIABLE", { variableDataValues: { entries: [{ variableData: { value: { floatValue: 8 } } }] } })];
  const expanded = expandInstances(records), host = expanded.find(n => n.guid.localID === 31);
  const children = n => expanded.filter(c => c.parentIndex?.guid.sessionID === n.guid.sessionID && c.parentIndex.guid.localID === n.guid.localID);
  const [first, second] = children(host);
  expect(host.size).toEqual({ x: 17, y: 4 });
  expect(first).toMatchObject({ size: { x: 6.5, y: 4 }, stackHorizontalPadding: 4 });
  expect(second).toMatchObject({ size: { x: 5, y: 3 }, stackHorizontalPadding: 1.5 });
  expect(children(first)[0]).toMatchObject({ size: { x: 4, y: 2 }, transform: { m02: 4, m12: 1 }, cornerRadius: 1 });
  expect(children(second)[0]).toMatchObject({ size: { x: 4, y: 2 }, transform: { m02: 1.5, m12: 1 } });
  const line = x => {
    const bytes = new Uint8Array(18);
    bytes[0] = 1; bytes[9] = 2;
    new DataView(bytes.buffer).setFloat32(10, x, true);
    return bytes;
  };
  const blobs = [line(16), line(3)];
  expect(decodeFigmaVector(children(first)[0], blobs)).toBe("M0 0 L3 0");
  expect(decodeFigmaVector(children(second)[0], blobs)).toBe("M0 0 L4 0");
  expect(records[1].size.x).toBe(16);
});
