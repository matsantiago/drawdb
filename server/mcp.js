import { randomUUID } from "node:crypto";
import process from "node:process";
import { Buffer } from "node:buffer";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { DIAGRAM_ID_PATTERN } from "./protocol.js";

// Like DrawDB MCP, tools operate without an open tab. The editor API owns
// version checks, SQLite transactions and notifications to connected editors.
const server = new McpServer({ name: "drawdb", version: "1.0.0" });
const base = new URL(process.env.DRAWDB_URL || "http://127.0.0.1:4180");
const endpoint = new URL("/api/diagrams", base);
async function request(path = "", method = "GET", body) {
  const headers = { "Content-Type": "application/json" };
  if (process.env.DRAWDB_PASSWORD) {
    headers.Authorization =
      "Basic " +
      Buffer.from("drawdb:" + process.env.DRAWDB_PASSWORD).toString("base64");
  }
  const response = await fetch(endpoint + path, {
    method,
    headers,
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (response.status === 409)
    throw new Error(
      "Diagram changed. Read the current version before editing again.",
    );
  if (!response.ok)
    throw new Error("DrawDB request failed: " + response.status);
  return response.json();
}

function tool(name, description, inputSchema, action) {
  server.registerTool(name, { description, inputSchema }, async (args) => {
    const result = await action(args);
    return { content: [{ type: "text", text: JSON.stringify(result) }] };
  });
}
const name = z.string().trim().min(1).max(200);
const target = { diagramId: z.string().regex(DIAGRAM_ID_PATTERN) };
const edit = { ...target, version: z.number().int().positive() };
const field = z.object({
  name,
  type: name,
  primary: z.boolean().default(false),
  notNull: z.boolean().default(false),
  unique: z.boolean().default(false),
  comment: z.string().default(""),
  default: z.string().default(""),
});
const get = ({ diagramId }) => request("/" + diagramId);
function summary({ id, name, version }) {
  return { id, name, version, url: new URL("/diagrams/" + id, base).href };
}
function find(items, id) {
  const item = items.find((entry) => entry.id === id);
  if (!item) throw new Error("Unknown entity: " + id);
  return item;
}
function change(toolName, description, schema, mutate) {
  tool(toolName, description, { ...edit, ...schema }, async (args) => {
    const diagram = await get(args);
    if (diagram.version !== args.version)
      throw new Error("Stale version. Call get_diagram first.");
    const entity = mutate(diagram.document, args);
    const saved = await request("/" + diagram.id, "PUT", {
      name: diagram.name,
      document: diagram.document,
      baseVersion: diagram.version,
    });
    return { ...summary(saved), entity };
  });
}
tool("list_diagrams", "List saved diagrams and their versions.", {}, async () =>
  (await request()).diagrams.map(summary),
);
tool(
  "get_diagram",
  "Read the complete diagram including table and field IDs.",
  target,
  get,
);
tool(
  "create_diagram",
  "Create a persistent empty diagram.",
  {
    name,
    database: z
      .enum([
        "generic",
        "postgresql",
        "mysql",
        "sqlite",
        "mariadb",
        "transactsql",
        "oraclesql",
      ])
      .default("generic"),
  },
  async ({ name, database }) =>
    summary(
      await request("", "POST", {
        name,
        document: {
          database,
          tables: [],
          references: [],
          notes: [],
          areas: [],
          views: [],
          types: [],
          enums: [],
          sqlHeader: "",
          pan: { x: 0, y: 0 },
          zoom: 1,
        },
      }),
    ),
);

function makeField(input) {
  return {
    ...input,
    id: randomUUID(),
    check: "",
    unsigned: false,
    increment: false,
    notNull: input.primary || input.notNull,
  };
}
change(
  "add_table",
  "Add a table with typed columns.",
  {
    name,
    fields: z.array(field).min(1),
    x: z.number().optional(),
    y: z.number().optional(),
  },
  (doc, args) => {
    if (doc.tables.some((t) => t.name === args.name))
      throw new Error("Duplicate table");
    if (new Set(args.fields.map((f) => f.name)).size !== args.fields.length)
      throw new Error("Duplicate column");
    const table = {
      id: randomUUID(),
      name: args.name,
      fields: args.fields.map(makeField),
      x: args.x ?? (doc.tables.length % 4) * 360,
      y: args.y ?? Math.floor(doc.tables.length / 4) * 400,
      locked: false,
      collapsed: false,
      indices: [],
      uniqueConstraints: [],
      comment: "",
      color: "#175e7a",
    };
    doc.tables.push(table);
    return table;
  },
);
change(
  "add_field",
  "Append a column to an existing table.",
  { tableId: name, field },
  (doc, args) => {
    const table = find(doc.tables, args.tableId);
    if (table.fields.some((f) => f.name === args.field.name))
      throw new Error("Duplicate column");
    const next = makeField(args.field);
    table.fields.push(next);
    return next;
  },
);
change(
  "update_table",
  "Rename, annotate or move a table.",
  {
    tableId: name,
    name: name.optional(),
    comment: z.string().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
  },
  (doc, { tableId, name, comment, x, y }) => {
    const patch = Object.fromEntries(
      Object.entries({ name, comment, x, y }).filter(
        ([, v]) => v !== undefined,
      ),
    );
    const table = find(doc.tables, tableId);
    if (doc.tables.some((t) => t.id !== tableId && t.name === patch.name))
      throw new Error("Duplicate table");
    return Object.assign(table, patch);
  },
);
change(
  "add_relationship",
  "Connect a foreign key to a primary or unique column.",
  {
    startTableId: name,
    startFieldId: name,
    endTableId: name,
    endFieldId: name,
  },
  (doc, { startTableId, startFieldId, endTableId, endFieldId }) => {
    const from = find(doc.tables, startTableId);
    const to = find(doc.tables, endTableId);
    const source = find(from.fields, startFieldId);
    const dest = find(to.fields, endFieldId);
    if (!dest.primary && !dest.unique)
      throw new Error("Target must be primary or unique");
    if (
      doc.references.some(
        (r) => r.startFieldId === startFieldId && r.endFieldId === endFieldId,
      )
    )
      throw new Error("Duplicate relationship");
    const ref = {
      id: randomUUID(),
      name: "fk_" + from.name + "_" + source.name + "_" + to.name,
      startTableId,
      startFieldId,
      endTableId,
      endFieldId,
      fields: [{ startFieldId, endFieldId }],
      cardinality: "many_to_one",
      updateConstraint: "No action",
      deleteConstraint: "No action",
      color: "#175e7a",
    };
    doc.references.push(ref);
    return ref;
  },
);
await server.connect(new StdioServerTransport());
