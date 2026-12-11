const FIG_MAGIC = new TextEncoder().encode("fig-kiwi");
const textEncoder = new TextEncoder();
class ByteWriter {
    // A growable byte buffer instead of an array of JS numbers: the writer
    // emits hundreds of thousands of bytes per document and array pushes plus
    // the final conversion dominated its profile.
    buffer = new Uint8Array(1024);
    length = 0;
    ensure(extra) {
        const needed = this.length + extra;
        if (needed <= this.buffer.length)
            return;
        let size = this.buffer.length * 2;
        while (size < needed)
            size *= 2;
        const next = new Uint8Array(size);
        next.set(this.buffer.subarray(0, this.length));
        this.buffer = next;
    }
    writeByte(value) {
        this.ensure(1);
        this.buffer[this.length++] = value & 0xff;
    }
    writeBytes(value) {
        this.ensure(value.length);
        this.buffer.set(value, this.length);
        this.length += value.length;
    }
    writeVarUint(value) {
        let remaining = value >>> 0;
        do {
            let byte = remaining & 0x7f;
            remaining >>>= 7;
            if (remaining !== 0)
                byte |= 0x80;
            this.writeByte(byte);
        } while (remaining !== 0);
    }
    writeVarInt(value) {
        this.writeVarUint(((value << 1) ^ (value >> 31)) >>> 0);
    }
    writeVarUint64(value) {
        let remaining = value;
        const mask = BigInt(0x7f);
        do {
            let byte = Number(remaining & mask);
            remaining >>= BigInt(7);
            if (remaining !== BigInt(0))
                byte |= 0x80;
            this.writeByte(byte);
        } while (remaining !== BigInt(0));
    }
    writeVarInt64(value) {
        this.writeVarUint64((value << BigInt(1)) ^ (value >> BigInt(63)));
    }
    writeVarFloat(value) {
        if (value === 0) {
            this.writeByte(0);
            return;
        }
        floatView[0] = value;
        let bits = intView[0];
        bits = (bits >>> 23) | (bits << 9);
        this.writeByte(bits);
        this.writeByte(bits >> 8);
        this.writeByte(bits >> 16);
        this.writeByte(bits >> 24);
    }
    writeString(value) {
        // UTF-8 needs at most 3 bytes per UTF-16 code unit. Encode straight
        // into the output buffer instead of allocating a temporary array and
        // copying it; the trailing NUL terminates the Kiwi string.
        const capacity = value.length * 3 + 1;
        this.ensure(capacity);
        const { written } = textEncoder.encodeInto(value, this.buffer.subarray(this.length, this.length + capacity - 1));
        this.length += written;
        this.buffer[this.length++] = 0;
    }
    toUint8Array() {
        return this.buffer.slice(0, this.length);
    }
}
// One scratch pair for every float written, instead of two typed arrays per value.
const floatView = new Float32Array(1);
const intView = new Int32Array(floatView.buffer);
// Enum names are looked up for every value; compile the name -> number table once.
const enumTables = new WeakMap();
function enumValueOf(definition, name) {
    let table = enumTables.get(definition);
    if (!table) {
        table = new Map(definition.fields.map((field) => [field.name, field.value]));
        enumTables.set(definition, table);
    }
    return table.get(name);
}

function writeSingle(writer, schema, type, value) {
    if (type === -1)
        writer.writeByte(value ? 1 : 0);
    else if (type === -2)
        writer.writeByte(Number(value));
    else if (type === -3)
        writer.writeVarInt(Number(value));
    else if (type === -4)
        writer.writeVarUint(Number(value));
    else if (type === -5)
        writer.writeVarFloat(Number(value));
    else if (type === -6)
        writer.writeString(String(value));
    else if (type === -7)
        writer.writeVarInt64(BigInt(value));
    else if (type === -8)
        writer.writeVarUint64(BigInt(value));
    else {
        const definition = schema.definitions[type];
        if (!definition)
            throw new Error(`fig-kiwi: bad type reference ${type}`);
        if (definition.kind === "ENUM") {
            const enumValue = typeof value === "string"
                ? enumValueOf(definition, value)
                : Number(value);
            if (enumValue === undefined || !Number.isFinite(enumValue)) {
                throw new Error(`fig-kiwi: invalid ${definition.name} enum value`);
            }
            writer.writeVarUint(enumValue);
            return;
        }
        writeDefinition(writer, schema, definition, value);
    }
}
function writeField(writer, schema, field, value) {
    if (!field.isArray) {
        writeSingle(writer, schema, field.type, value);
        return;
    }
    if (field.type === -2 && value instanceof Uint8Array) {
        writer.writeVarUint(value.byteLength);
        writer.writeBytes(value);
        return;
    }
    if (!Array.isArray(value)) {
        throw new Error(`fig-kiwi: ${field.name} must be an array`);
    }
    writer.writeVarUint(value.length);
    for (let index = 0; index < value.length; index += 1)
        writeSingle(writer, schema, field.type, value[index]);
}
function valueRecord(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new Error("fig-kiwi: expected an object value");
    }
    return value;
}
/** Complex type dispatch shared by the generic and generated encoders. */
function writeComplex(writer, schema, type, value) {
    const definition = schema.definitions[type];
    if (!definition)
        throw new Error(`fig-kiwi: bad type reference ${type}`);
    if (definition.kind === "ENUM") {
        const enumValue = typeof value === "string"
            ? enumValueOf(definition, value)
            : Number(value);
        if (enumValue === undefined || !Number.isFinite(enumValue)) {
            throw new Error(`fig-kiwi: invalid ${definition.name} enum value`);
        }
        writer.writeVarUint(enumValue);
        return;
    }
    writeDefinition(writer, schema, definition, value);
}

// One straight-line encoder per definition shape: the field order, tags and
// primitive writers are baked in, so no per-value type dispatch remains.
const compiledDefinitions = new WeakMap();

function compiledDefinition(definition) {
    let compiled = compiledDefinitions.get(definition);
    if (compiled) return compiled;
    const isStruct = definition.kind === "STRUCT";
    const lines = [];
    definition.fields.forEach((field, index) => {
        const read = `record[${JSON.stringify(field.name)}]`;
        if (field.isArray) {
            if (!isStruct) {
                lines.push(`if (${read} !== undefined && ${read} !== null) {`);
                lines.push(`writer.writeVarUint(${JSON.stringify(field.value) ?? "undefined"});`);
            } else {
                lines.push(`if (${read} === undefined) throw new Error("fig-kiwi: missing required " + ${JSON.stringify(`${definition.name}.${field.name}`)});`);
            }
            lines.push(`writeField(writer, schema, fields[${index}], ${read});`);
            if (!isStruct) lines.push("}");
            return;
        }
        if (isStruct) {
            lines.push(`if (${read} === undefined) throw new Error("fig-kiwi: missing required " + ${JSON.stringify(`${definition.name}.${field.name}`)});`);
        } else {
            lines.push(`if (${read} !== undefined && ${read} !== null) {`);
            lines.push(`writer.writeVarUint(${JSON.stringify(field.value) ?? "undefined"});`);
        }
        switch (field.type) {
            case -1: lines.push(`writer.writeByte(${read} ? 1 : 0);`); break;
            case -2: lines.push(`writer.writeByte(Number(${read}));`); break;
            case -3: lines.push(`writer.writeVarInt(Number(${read}));`); break;
            case -4: lines.push(`writer.writeVarUint(Number(${read}));`); break;
            case -5: lines.push(`writer.writeVarFloat(Number(${read}));`); break;
            case -6: lines.push(`writer.writeString(String(${read}));`); break;
            case -7: lines.push(`writer.writeVarInt64(BigInt(${read}));`); break;
            case -8: lines.push(`writer.writeVarUint64(BigInt(${read}));`); break;
            default: lines.push(`writeComplex(writer, schema, ${JSON.stringify(field.type)}, ${read});`); break;
        }
        if (!isStruct) lines.push("}");
    });
    if (!isStruct) lines.push("writer.writeVarUint(0);");
    // Every interpolated token above is a JSON literal; field names come from
    // a Figma schema, so they are quoted, never pasted as code.
    try {
        compiled = new Function("writer", "schema", "record", "fields", "writeField", "writeComplex",
            `"use strict";\n${lines.join("\n")}`);
    } catch {
        // A strict CSP can forbid generated functions; the generic loop stays.
        compiled = null;
    }
    compiledDefinitions.set(definition, compiled);
    return compiled;
}

function writeDefinitionGeneric(writer, schema, definition, record) {
    const fields = definition.fields;
    if (definition.kind === "STRUCT") {
        for (let index = 0; index < fields.length; index += 1) {
            const field = fields[index];
            const fieldValue = record[field.name];
            if (fieldValue === undefined)
                throw new Error(`fig-kiwi: missing required ${definition.name}.${field.name}`);
            writeField(writer, schema, field, fieldValue);
        }
        return;
    }
    for (let index = 0; index < fields.length; index += 1) {
        const field = fields[index];
        const fieldValue = record[field.name];
        if (fieldValue === undefined || fieldValue === null)
            continue;
        writer.writeVarUint(field.value);
        writeField(writer, schema, field, fieldValue);
    }
    writer.writeVarUint(0);
}

function writeDefinition(writer, schema, definition, value) {
    const record = valueRecord(value);
    const compiled = compiledDefinition(definition);
    if (!compiled) return writeDefinitionGeneric(writer, schema, definition, record);
    compiled(writer, schema, record, definition.fields, writeField, writeComplex);
}
export function encodeBinarySchema(schema) {
    const writer = new ByteWriter();
    writer.writeVarUint(schema.definitions.length);
    schema.definitions.forEach((definition) => {
        writer.writeString(definition.name);
        writer.writeByte(definition.kind === "ENUM" ? 0 : definition.kind === "STRUCT" ? 1 : 2);
        writer.writeVarUint(definition.fields.length);
        definition.fields.forEach((field) => {
            writer.writeString(field.name);
            writer.writeVarInt(field.type);
            writer.writeByte(field.isArray ? 1 : 0);
            writer.writeVarUint(field.value);
        });
    });
    return writer.toUint8Array();
}
export function encodeKiwiMessage(schema, rootType, message) {
    const definition = schema.definitions.find((item) => item.name === rootType);
    if (!definition || definition.kind !== "MESSAGE") {
        throw new Error(`fig-kiwi: schema has no message named ${rootType}`);
    }
    const writer = new ByteWriter();
    writeDefinition(writer, schema, definition, message);
    return writer.toUint8Array();
}
async function deflateRaw(bytes) {
    const source = new ReadableStream({
        start(controller) {
            controller.enqueue(bytes.slice());
            controller.close();
        },
    });
    const compressed = source.pipeThrough(new CompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(compressed).arrayBuffer());
}
export async function serializeFigContainer(container) {
    const schema = await deflateRaw(encodeBinarySchema(container.schema));
    const message = await deflateRaw(encodeKiwiMessage(container.schema, "Message", container.message));
    const bytes = new Uint8Array(FIG_MAGIC.length + 4 + 4 + schema.length + 4 + message.length);
    const view = new DataView(bytes.buffer);
    bytes.set(FIG_MAGIC, 0);
    let offset = FIG_MAGIC.length;
    view.setUint32(offset, container.version, true);
    offset += 4;
    view.setUint32(offset, schema.length, true);
    offset += 4;
    bytes.set(schema, offset);
    offset += schema.length;
    view.setUint32(offset, message.length, true);
    offset += 4;
    bytes.set(message, offset);
    return bytes;
}
