import { base64ToBytes } from "../../shared/base64.js";
import { decompressFigChunk } from "./fig-compression.js";
import { decodeBinarySchema } from "./fig-kiwi.js";
import { FIGMA_SCHEMA_DEFLATE_BASE64 } from "./figma-schema-data.js";
import { FIGMA_KIWI_VERSION } from "./fig-file.js";
let schemaPromise = null;
/**
 * The bundled OpenPencil schema predates the ordering metadata emitted by
 * current Figma desktop builds. Figma can decode the self-describing schema,
 * but needs this field to deterministically build a document from a complete
 * NODE_CHANGES message.
 */
function addNativeExportFields(schema) {
    const messageIndex = schema.definitions.findIndex((definition) => definition.name === "Message");
    if (messageIndex === -1) {
        throw new Error("Figma Kiwi schema has no Message definition");
    }
    const message = schema.definitions[messageIndex];
    if (message.fields.some((field) => field.name === "nodeChangeOrder")) {
        return schema;
    }
    // Reuse an existing definition, and a free field id: an older schema may
    // already use the id a newer one gave the ordering field.
    const existing = schema.definitions.findIndex((definition) => definition.name === "NodeChangeOrder");
    const nodeChangeOrderIndex = existing === -1 ? schema.definitions.length : existing;
    const freeValue = Math.max(0, ...message.fields.map((field) => field.value)) + 1;
    return {
        definitions: [
            ...schema.definitions.map((definition, index) => index === messageIndex
                ? {
                    ...definition,
                    fields: [
                        ...definition.fields,
                        {
                            name: "nodeChangeOrder",
                            type: nodeChangeOrderIndex,
                            isArray: false,
                            value: freeValue,
                        },
                    ],
                }
                : definition),
            {
                name: "NodeChangeOrder",
                kind: "ENUM",
                fields: [
                    { name: "GUID", type: 0, isArray: false, value: 0 },
                    { name: "PREORDER", type: 0, isArray: false, value: 1 },
                    { name: "TOPOLOGICAL", type: 0, isArray: false, value: 2 },
                ],
            },
        ],
    };
}
/**
 * Decode the full Figma Kiwi protocol once per process. Keeping the bundled
 * resource compressed avoids shipping the 68 KB binary schema as source data.
 */
export function loadFigmaSchema() {
    schemaPromise ??= decompressFigChunk(base64ToBytes(FIGMA_SCHEMA_DEFLATE_BASE64))
        .then(decodeBinarySchema)
        .then(addNativeExportFields);
    return schemaPromise;
}

/** Create the protocol template used when exporting a VOO document with no Figma source. */
export async function createFigmaExportTemplate(source = null, sceneDoc = null) {
    if (source) {
        const curved = sceneDoc?.nodes?.some(node => node.kind === "text" && node.textPath);
        const defs = source.schema?.definitions ?? [];
        const field = (type, name) => defs.find(d => d.name === type)?.fields.some(f => f.name === name);
        if (!curved || (field("NodeType", "TEXT_PATH") && field("NodeChange", "textPathStart"))) {
            if (!defs.some((definition) => definition.name === "Message")) return source;
            const schema = addNativeExportFields(source.schema);
            return schema === source.schema ? source : { ...source, schema };
        }
    }
    return {
        version: FIGMA_KIWI_VERSION,
        schema: await loadFigmaSchema(),
        message: {},
    };
}
