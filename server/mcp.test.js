import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createApplication } from "./index.js";

test("MCP edits survive restart and reject stale writes", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "drawdb-"));
  const databasePath = join(dir, "test.sqlite");
  const app = createApplication({ databasePath });
  const client = new Client({ name: "integration", version: "1" });
  t.after(async () => {
    await client.close();
    app.websocket.close();
    app.server.close();
    if (app.database.open) app.database.close();
    rmSync(dir, { recursive: true });
  });
  app.server.listen(0, "127.0.0.1");
  await once(app.server, "listening");
  const url = "http://127.0.0.1:" + app.server.address().port;
  assert.equal(
    (
      await fetch(url + "/api/diagrams", {
        headers: { Origin: "https://example.org" },
      })
    ).status,
    401,
  );
  await client.connect(
    new StdioClientTransport({
      command: "node",
      args: ["server/mcp.js"],
      env: { DRAWDB_URL: url },
    }),
  );
  async function call(name, args) {
    const response = await client.callTool({ name, arguments: args });
    assert.ok(!response.isError, response.content[0].text);
    return JSON.parse(response.content[0].text);
  }
  const { id } = await call("create_diagram", { name: "Store" });
  const args = {
    diagramId: id,
    version: 1,
    name: "customers",
    fields: [{ name: "id", type: "INTEGER", primary: true }],
  };
  const customer = await call("add_table", args);
  const stale = await client.callTool({
    name: "add_table",
    arguments: { ...args, name: "stale" },
  });
  assert.ok(stale.isError);
  const orders = await call("add_table", {
    ...args,
    version: customer.version,
    name: "orders",
    fields: [{ name: "customer_id", type: "INTEGER" }],
  });
  await call("add_relationship", {
    diagramId: id,
    version: orders.version,
    startTableId: orders.entity.id,
    startFieldId: orders.entity.fields[0].id,
    endTableId: customer.entity.id,
    endFieldId: customer.entity.fields[0].id,
  });
  const saved = await call("get_diagram", { diagramId: id });
  assert.equal(saved.document.references.length, 1);
  assert.equal(saved.document.tables.length, 2);
  app.database.close();
  const reopened = createApplication({ databasePath });
  try {
    assert.deepEqual(reopened.store.get(id), saved);
  } finally {
    reopened.database.close();
    reopened.websocket.close();
  }
});
