var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// .wrangler/tmp/pages-6OKhfE/functionsWorker-0.9479763293737222.mjs
var __defProp2 = Object.defineProperty;
var __name2 = /* @__PURE__ */ __name((target, value) => __defProp2(target, "name", { value, configurable: true }), "__name");
function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" }
  });
}
__name(json, "json");
__name2(json, "json");
function dbFromEnv(env) {
  const db = env.DB ?? env.INVENTARIO_DB ?? env.inventario_paez;
  if (!db || typeof db.prepare !== "function") {
    throw new Error("D1 binding not found.");
  }
  return db;
}
__name(dbFromEnv, "dbFromEnv");
__name2(dbFromEnv, "dbFromEnv");
function uuid() {
  return typeof crypto?.randomUUID === "function" ? crypto.randomUUID() : (Date.now().toString(36) + Math.random().toString(36).slice(2, 10)).toUpperCase();
}
__name(uuid, "uuid");
__name2(uuid, "uuid");
function clampInt(n) {
  const v = Number(n);
  return Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
}
__name(clampInt, "clampInt");
__name2(clampInt, "clampInt");
function normalizeMapFromBody(body) {
  const out = {};
  if (body && typeof body === "object") {
    if (body.withdrawals && typeof body.withdrawals === "object") {
      for (const colour of Object.keys(body.withdrawals)) {
        const sizes = body.withdrawals[colour] || {};
        for (const size of Object.keys(sizes)) {
          const q = clampInt(sizes[size]);
          if (!q) continue;
          if (!out[colour]) out[colour] = {};
          out[colour][size] = (out[colour][size] || 0) + q;
        }
      }
    }
    if (Array.isArray(body.lines)) {
      for (const ln of body.lines) {
        const colour = String(ln?.color || "");
        const size = String(ln?.size || "");
        const q = clampInt(ln?.qty);
        if (!colour || !size || !q) continue;
        if (!out[colour]) out[colour] = {};
        out[colour][size] = (out[colour][size] || 0) + q;
      }
    }
  }
  return out;
}
__name(normalizeMapFromBody, "normalizeMapFromBody");
__name2(normalizeMapFromBody, "normalizeMapFromBody");
async function getQuantitiesMap(DB, itemId) {
  const rows = await DB.prepare(
    `SELECT colour AS colour, size,
            COALESCE(local_qty,0)  AS local_qty,
            COALESCE(online_qty,0) AS online_qty
     FROM quantities WHERE item_id=? ORDER BY colour,size`
  ).bind(itemId).all().then((r) => r.results || []);
  const map = {};
  for (const r of rows) {
    const c = String(r.colour || "");
    const s = String(r.size || "");
    if (!map[c]) map[c] = {};
    map[c][s] = { local: Number(r.local_qty || 0), online: Number(r.online_qty || 0) };
  }
  return map;
}
__name(getQuantitiesMap, "getQuantitiesMap");
__name2(getQuantitiesMap, "getQuantitiesMap");
function computeAllWithdrawals(qMap, side) {
  const out = {};
  for (const c of Object.keys(qMap)) {
    for (const s of Object.keys(qMap[c])) {
      const v = clampInt(qMap[c][s][side] || 0);
      if (!v) continue;
      if (!out[c]) out[c] = {};
      out[c][s] = v;
    }
  }
  return out;
}
__name(computeAllWithdrawals, "computeAllWithdrawals");
__name2(computeAllWithdrawals, "computeAllWithdrawals");
function flattenMap(map) {
  const arr = [];
  for (const c of Object.keys(map)) {
    for (const s of Object.keys(map[c])) {
      const qty = clampInt(map[c][s]);
      if (qty) arr.push({ color: c, size: s, qty });
    }
  }
  return arr;
}
__name(flattenMap, "flattenMap");
__name2(flattenMap, "flattenMap");
async function onRequestPost({ request, params, env }) {
  try {
    const DB = dbFromEnv(env);
    const id = Number(params?.id);
    if (!Number.isFinite(id) || id <= 0) return json({ ok: false, error: "invalid id" }, 400);
    const body = await request.json().catch(() => ({}));
    const side = String(body?.side || "").toLowerCase();
    const retirarTodo = Boolean(body?.retirarTodo || body?.all);
    if (side !== "local" && side !== "online") return json({ ok: false, error: "invalid side" }, 400);
    let item;
    try {
      item = await DB.prepare(
        "SELECT id, name, code, corte, COALESCE(surtidos_local,0) AS surtidos_local FROM items WHERE id = ?"
      ).bind(id).first();
    } catch {
      item = await DB.prepare("SELECT id, name, code, corte FROM items WHERE id = ?").bind(id).first();
      item.surtidos_local = 0;
    }
    if (!item) return json({ ok: false, error: "item not found" }, 404);
    const stockMap = await getQuantitiesMap(DB, id);
    const reqMap = retirarTodo ? computeAllWithdrawals(stockMap, side) : normalizeMapFromBody(body);
    const hasAny = Object.keys(reqMap).length && Object.values(reqMap).some((m) => Object.keys(m).length);
    if (!retirarTodo && !hasAny) return json({ ok: false, error: "no withdrawals provided" }, 400);
    let surtidosToWithdraw = 0;
    if (side === "local") {
      if (retirarTodo) {
        surtidosToWithdraw = clampInt(item.surtidos_local || 0);
      } else if (body?.surtidos !== void 0) {
        surtidosToWithdraw = clampInt(body.surtidos);
        if (surtidosToWithdraw > clampInt(item.surtidos_local || 0)) {
          return json({ ok: false, error: "surtidos insufficient" }, 400);
        }
      }
    }
    for (const c of Object.keys(reqMap)) {
      for (const s of Object.keys(reqMap[c] || {})) {
        const want = clampInt(reqMap[c][s]);
        if (!want) continue;
        const have = clampInt(stockMap?.[c]?.[s]?.[side] || 0);
        if (want > have) {
          return json({ ok: false, error: `Stock insuficiente para ${c} ${s} (${side})` }, 400);
        }
      }
    }
    for (const c of Object.keys(reqMap)) {
      for (const s of Object.keys(reqMap[c] || {})) {
        const qty = clampInt(reqMap[c][s]);
        if (!qty) continue;
        const field = side === "local" ? "local_qty" : "online_qty";
        await DB.prepare(
          `UPDATE quantities SET ${field} = ${field} - ? WHERE item_id=? AND colour=? AND size=?`
        ).bind(qty, id, c, s).run();
      }
    }
    if (side === "local" && surtidosToWithdraw > 0) {
      try {
        await DB.prepare("UPDATE items SET surtidos_local = surtidos_local - ? WHERE id = ?").bind(surtidosToWithdraw, id).run();
      } catch {
      }
    }
    const batchId = uuid();
    const itemName = String(item.name || "");
    const itemCode = String(item.code || "");
    const itemCorte = String(item.corte || "");
    const itemLabel = String(item.label || "");
    let inserted = false;
    try {
      await DB.prepare(
        `INSERT INTO history_batches (batch_id, item_id, created_at, surtidos_local, item_name, item_code, item_corte, item_label)
         VALUES (?, ?, DATETIME('now'), ?, ?, ?, ?, ?)`
      ).bind(
        batchId,
        id,
        side === "local" ? surtidosToWithdraw : 0,
        itemName,
        itemCode,
        itemCorte,
        itemLabel
      ).run();
      inserted = true;
    } catch (e) {
    }
    if (!inserted) {
      await DB.prepare(
        "INSERT INTO history_batches (batch_id, item_id, created_at, surtidos_local) VALUES (?, ?, DATETIME('now'), ?)"
      ).bind(batchId, id, side === "local" ? surtidosToWithdraw : 0).run();
    }
    const flat = flattenMap(reqMap);
    for (const ln of flat) {
      await DB.prepare(
        "INSERT INTO history_withdrawals (batch_id, side, color, size, qty) VALUES (?, ?, ?, ?, ?)"
      ).bind(batchId, side, ln.color, ln.size, ln.qty).run();
    }
    return json({ ok: true, batch_id: batchId, removed: { side, items: flat, ...side === "local" ? { surtidos: surtidosToWithdraw } : {} } });
  } catch (err) {
    return json({ ok: false, error: String(err) }, 500);
  }
}
__name(onRequestPost, "onRequestPost");
__name2(onRequestPost, "onRequestPost");
function json2(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" }
  });
}
__name(json2, "json2");
__name2(json2, "json");
function dbFromEnv2(env) {
  const db = env.DB ?? env.INVENTARIO_DB ?? env.inventario_paez;
  if (!db || typeof db.prepare !== "function") {
    throw new Error(
      'D1 binding not found. Configur\xE1 [[d1_databases]] con binding = "DB" (o INVENTARIO_DB / inventario_paez).'
    );
  }
  return db;
}
__name(dbFromEnv2, "dbFromEnv2");
__name2(dbFromEnv2, "dbFromEnv");
function labelOf(v) {
  const l = String(v || "").trim().toUpperCase();
  if (l === "STOCK") return "STOCK";
  if (l.startsWith("REPO") || l === "REPOSICION" || l === "REPOSICI\xD3N") return "REPOSICION";
  return "NUEVO";
}
__name(labelOf, "labelOf");
__name2(labelOf, "labelOf");
async function buildFromDB(env) {
  const DB = dbFromEnv2(env);
  const items = (await DB.prepare(
    "SELECT id,name,code,corte,label,colours,sizes FROM items ORDER BY UPPER(name)"
  ).all()).results || [];
  if (!items.length) {
    return {
      generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      local: { NUEVO: [], REPOSICION: [], STOCK: [] },
      online: { NUEVO: [], REPOSICION: [], STOCK: [] }
    };
  }
  const qrows = (await DB.prepare(
    `SELECT item_id, colour AS colour, size,
            COALESCE(local_qty,0)  AS local,
            COALESCE(online_qty,0) AS online
     FROM quantities ORDER BY item_id, colour, size`
  ).all()).results || [];
  const blocks = /* @__PURE__ */ new Map();
  for (const it of items) {
    let storedColours = [];
    let storedSizes = [];
    try {
      if (it.colours) {
        const parsed = JSON.parse(it.colours);
        if (Array.isArray(parsed)) storedColours = parsed.map((c) => String(c || "").trim()).filter(Boolean);
      }
    } catch {
    }
    try {
      if (it.sizes) {
        const parsed = JSON.parse(it.sizes);
        if (Array.isArray(parsed)) storedSizes = parsed.map((s) => String(s || "").trim()).filter(Boolean);
      }
    } catch {
    }
    blocks.set(it.id, {
      name: it.name || "",
      code: it.code || "",
      corte: it.corte || "",
      label: labelOf(it.label),
      storedColours,
      storedSizes,
      sizes: /* @__PURE__ */ new Set(),
      colours: /* @__PURE__ */ new Set(),
      qLocal: {},
      qOnline: {}
    });
  }
  for (const r of qrows) {
    if (!blocks.has(r.item_id)) continue;
    const b = blocks.get(r.item_id);
    const c = String(r.colour || "");
    const s = String(r.size || "");
    b.sizes.add(s);
    b.colours.add(c);
    if (!b.qLocal[c]) b.qLocal[c] = {};
    if (!b.qOnline[c]) b.qOnline[c] = {};
    b.qLocal[c][s] = Number(r.local || 0);
    b.qOnline[c][s] = Number(r.online || 0);
  }
  const result = {
    generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    local: { NUEVO: [], REPOSICION: [], STOCK: [] },
    online: { NUEVO: [], REPOSICION: [], STOCK: [] }
  };
  for (const b of blocks.values()) {
    const colours = [...b.storedColours];
    for (const c of b.colours) {
      if (!colours.includes(c)) colours.push(c);
    }
    const sizes = [...b.storedSizes];
    for (const s of b.sizes) {
      if (!sizes.includes(s)) sizes.push(s);
    }
    let sumLocal = 0;
    colours.forEach((c) => sizes.forEach((sz) => sumLocal += Number(b.qLocal?.[c]?.[sz] || 0)));
    if (sumLocal > 0) {
      const q = {};
      for (const c of colours) {
        q[c] = {};
        for (const s of sizes) q[c][s] = Number(b.qLocal?.[c]?.[s] || 0);
      }
      result.local[b.label].push({ name: b.name, code: b.code, corte: b.corte, label: b.label, sizes, colours, q });
    }
    let sumOn = 0;
    colours.forEach((c) => sizes.forEach((sz) => sumOn += Number(b.qOnline?.[c]?.[sz] || 0)));
    if (sumOn > 0) {
      const q = {};
      for (const c of colours) {
        q[c] = {};
        for (const s of sizes) q[c][s] = Number(b.qOnline?.[c]?.[s] || 0);
      }
      result.online[b.label].push({ name: b.name, code: b.code, corte: b.corte, label: b.label, sizes, colours, q });
    }
  }
  return result;
}
__name(buildFromDB, "buildFromDB");
__name2(buildFromDB, "buildFromDB");
async function postToScript(env, payload) {
  if (!env.SHEETS_WEBAPP_URL || !env.SHEETS_SECRET) {
    throw new Error("SHEETS_WEBAPP_URL o SHEETS_SECRET no configurados.");
  }
  const res = await fetch(env.SHEETS_WEBAPP_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ secret: env.SHEETS_SECRET, ...payload })
  });
  const text = await res.text();
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    j = null;
  }
  return { ok: res.ok && j?.ok === true, status: res.status, body: text };
}
__name(postToScript, "postToScript");
__name2(postToScript, "postToScript");
async function onRequestGet({ env }) {
  try {
    const data = await buildFromDB(env);
    return json2({ ok: true, ...data });
  } catch (err) {
    return json2({ ok: false, error: String(err) }, 500);
  }
}
__name(onRequestGet, "onRequestGet");
__name2(onRequestGet, "onRequestGet");
async function onRequestPost2({ env }) {
  try {
    const data = await buildFromDB(env);
    const pushed = await postToScript(env, data);
    if (!pushed.ok) {
      return json2({ ok: false, status: pushed.status, body: pushed.body }, 500);
    }
    return json2({ ok: true });
  } catch (err) {
    return json2({ ok: false, error: String(err) }, 500);
  }
}
__name(onRequestPost2, "onRequestPost2");
__name2(onRequestPost2, "onRequestPost");
var json3 = /* @__PURE__ */ __name2((obj, status = 200) => new Response(JSON.stringify(obj), {
  status,
  headers: { "content-type": "application/json; charset=utf-8" }
}), "json");
function dbFromEnv3(env) {
  const db = env.INVENTARIO_DB ?? env.inventario_paez;
  if (!db || typeof db.prepare !== "function") {
    throw new Error("D1 binding not found. Expected INVENTARIO_DB or inventario_paez.");
  }
  return db;
}
__name(dbFromEnv3, "dbFromEnv3");
__name2(dbFromEnv3, "dbFromEnv");
async function onRequestGet2({ env, request }) {
  const db = dbFromEnv3(env);
  const url = new URL(request.url);
  const articulo = url.searchParams.get("articulo") || "";
  const corte = url.searchParams.get("corte") || "";
  const nombre = url.searchParams.get("nombre") || "";
  if (!articulo || !nombre) return json3({ found: false });
  const row = await db.prepare(
    `SELECT id
       FROM items
      WHERE code = ?
        AND ( (? = '' AND (corte IS NULL OR corte = '')) OR corte = ? )
        AND UPPER(name) = UPPER(?)
      LIMIT 1`
  ).bind(articulo, corte, corte, nombre).first();
  if (row?.id) return json3({ found: true, id: row.id });
  return json3({ found: false });
}
__name(onRequestGet2, "onRequestGet2");
__name2(onRequestGet2, "onRequestGet");
function json4(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" }
  });
}
__name(json4, "json4");
__name2(json4, "json");
function dbFromEnv4(env) {
  const db = env.DB ?? env.INVENTARIO_DB ?? env.inventario_paez;
  if (!db || typeof db.prepare !== "function") {
    throw new Error("D1 binding not found.");
  }
  return db;
}
__name(dbFromEnv4, "dbFromEnv4");
__name2(dbFromEnv4, "dbFromEnv");
function normLabel(raw) {
  const l = String(raw || "").trim().toUpperCase();
  if (l === "STOCK") return "STOCK";
  if (l.startsWith("REPO") || l === "REPOSICION" || l === "REPOSICI\xD3N") return "REPOSICION";
  return "NUEVO";
}
__name(normLabel, "normLabel");
__name2(normLabel, "normLabel");
function clampInt2(n) {
  const v = Number(n);
  return Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
}
__name(clampInt2, "clampInt2");
__name2(clampInt2, "clampInt");
async function onRequestGet3({ params, env }) {
  try {
    const DB = dbFromEnv4(env);
    const batchId = String(params?.id || "").trim();
    if (!batchId) return json4({ ok: false, error: "invalid batchId" }, 400);
    let head;
    try {
      head = await DB.prepare(
        `SELECT hb.batch_id, hb.created_at, COALESCE(hb.surtidos_local,0) AS surtidos_local,
                hb.item_id AS hb_item_id,
                COALESCE(i.name,  hb.item_name ) AS item_name,
                COALESCE(i.code,  hb.item_code ) AS item_code,
                COALESCE(i.corte, hb.item_corte) AS item_corte,
                COALESCE(i.label, hb.item_label) AS item_label
         FROM history_batches hb
         LEFT JOIN items i ON i.id = hb.item_id
         WHERE hb.batch_id = ?`
      ).bind(batchId).first();
    } catch (err) {
      head = await DB.prepare(
        `SELECT hb.batch_id, hb.created_at, COALESCE(hb.surtidos_local,0) AS surtidos_local,
                hb.item_id AS hb_item_id,
                COALESCE(i.name, '')  AS item_name,
                COALESCE(i.code, '')  AS item_code,
                COALESCE(i.corte, '') AS item_corte,
                i.label AS item_label
         FROM history_batches hb
         LEFT JOIN items i ON i.id = hb.item_id
         WHERE hb.batch_id = ?`
      ).bind(batchId).first();
    }
    if (!head) return json4({ ok: false, error: "not found" }, 404);
    const lines = await DB.prepare(
      `SELECT side, color, size, qty
       FROM history_withdrawals
       WHERE batch_id = ?
       ORDER BY side, color, size`
    ).bind(batchId).all().then((r) => r.results || []);
    const localMap = {};
    const onlineMap = {};
    const colourSet = /* @__PURE__ */ new Set();
    const sizeSet = /* @__PURE__ */ new Set();
    let totalLocal = 0;
    let totalOnline = 0;
    for (const ln of lines) {
      const side = String(ln.side || "").toLowerCase();
      const colour = String(ln.color || "");
      const size = String(ln.size || "");
      const qty = clampInt2(ln.qty);
      if (!qty) continue;
      colourSet.add(colour);
      sizeSet.add(size);
      if (side === "local") {
        if (!localMap[colour]) localMap[colour] = {};
        localMap[colour][size] = (localMap[colour][size] || 0) + qty;
        totalLocal += qty;
      } else if (side === "online") {
        if (!onlineMap[colour]) onlineMap[colour] = {};
        onlineMap[colour][size] = (onlineMap[colour][size] || 0) + qty;
        totalOnline += qty;
      }
    }
    let canonicalColours = [];
    let canonicalSizes = [];
    const itemId = head.hb_item_id;
    if (itemId) {
      try {
        const itemRow = await DB.prepare("SELECT colours, sizes FROM items WHERE id = ?").bind(itemId).first();
        if (itemRow) {
          if (itemRow.colours) {
            try {
              const arr = JSON.parse(itemRow.colours);
              if (Array.isArray(arr)) canonicalColours = arr.map((c) => String(c || "").trim()).filter(Boolean);
            } catch {
            }
          }
          if (itemRow.sizes) {
            try {
              const arr = JSON.parse(itemRow.sizes);
              if (Array.isArray(arr)) canonicalSizes = arr.map((s) => String(s || "").trim()).filter(Boolean);
            } catch {
            }
          }
        }
      } catch {
      }
    }
    const orderedColours = [...canonicalColours];
    for (const c of colourSet) {
      if (!orderedColours.includes(c)) orderedColours.push(c);
    }
    const orderedSizes = [...canonicalSizes];
    for (const s of sizeSet) {
      if (!orderedSizes.includes(s)) orderedSizes.push(s);
    }
    return json4({
      ok: true,
      batch: {
        id: head.batch_id,
        created_at: head.created_at,
        surtidos_local: clampInt2(head.surtidos_local),
        item: {
          id: head.hb_item_id || null,
          name: head.item_name || "",
          code: head.item_code || "",
          corte: head.item_corte || "",
          label: normLabel(head.item_label)
        }
      },
      local: {
        quantities: localMap,
        total: totalLocal,
        ...clampInt2(head.surtidos_local) > 0 ? { surtidos: clampInt2(head.surtidos_local) } : {}
      },
      online: {
        quantities: onlineMap,
        total: totalOnline
      },
      totals: {
        local: totalLocal,
        online: totalOnline,
        grand: totalLocal + totalOnline
      },
      order: {
        colours: orderedColours,
        sizes: orderedSizes
      }
    });
  } catch (err) {
    return json4({ ok: false, error: String(err) }, 500);
  }
}
__name(onRequestGet3, "onRequestGet3");
__name2(onRequestGet3, "onRequestGet");
async function onRequestDelete({ params, env }) {
  try {
    const DB = dbFromEnv4(env);
    const batchId = String(params?.id || "").trim();
    if (!batchId) return json4({ ok: false, error: "invalid batchId" }, 400);
    await DB.prepare("DELETE FROM history_withdrawals WHERE batch_id=?").bind(batchId).run();
    await DB.prepare("DELETE FROM history_batches WHERE batch_id=?").bind(batchId).run();
    return json4({ ok: true });
  } catch (err) {
    return json4({ ok: false, error: String(err) }, 500);
  }
}
__name(onRequestDelete, "onRequestDelete");
__name2(onRequestDelete, "onRequestDelete");
function json5(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" }
  });
}
__name(json5, "json5");
__name2(json5, "json");
function dbFromEnv5(env) {
  const db = env.DB ?? env.INVENTARIO_DB ?? env.inventario_paez;
  if (!db || typeof db.prepare !== "function") {
    throw new Error("D1 binding not found.");
  }
  return db;
}
__name(dbFromEnv5, "dbFromEnv5");
__name2(dbFromEnv5, "dbFromEnv");
function classifyLabel(raw) {
  const l = String(raw || "").trim().toUpperCase();
  if (l === "STOCK") return "STOCK";
  if (l.startsWith("REPO") || l === "REPOSICION" || l === "REPOSICI\xD3N") return "REPOSICION";
  return "NUEVO";
}
__name(classifyLabel, "classifyLabel");
__name2(classifyLabel, "classifyLabel");
function clampInt3(n) {
  const v = Number(n);
  return Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
}
__name(clampInt3, "clampInt3");
__name2(clampInt3, "clampInt");
async function onRequestGet4({ params, env }) {
  try {
    const id = Number(params?.id);
    if (!Number.isFinite(id) || id <= 0) return json5({ ok: false, error: "invalid id" }, 400);
    const DB = dbFromEnv5(env);
    let item;
    try {
      item = await DB.prepare(
        "SELECT id,name,code,corte,label,colours,sizes,surtidos_local FROM items WHERE id=?"
      ).bind(id).first();
    } catch {
      item = await DB.prepare(
        "SELECT id,name,code,corte,label,colours,sizes FROM items WHERE id=?"
      ).bind(id).first();
      item.surtidos_local = 0;
    }
    if (!item) return json5({ ok: false, error: "not found" }, 404);
    const rows = await DB.prepare(
      `SELECT colour AS color, size,
              COALESCE(local_qty,0)  AS local_qty,
              COALESCE(online_qty,0) AS online_qty
       FROM quantities WHERE item_id=? ORDER BY colour,size`
    ).bind(id).all().then((r) => r.results || []);
    const quantities = {};
    const sizeSet = /* @__PURE__ */ new Set();
    const colorSet = /* @__PURE__ */ new Set();
    for (const r of rows) {
      const c = String(r.color || "");
      const s = String(r.size || "");
      colorSet.add(c);
      sizeSet.add(s);
      if (!quantities[c]) quantities[c] = {};
      quantities[c][s] = { local: Number(r.local_qty || 0), online: Number(r.online_qty || 0) };
    }
    let storedColours = [];
    let storedSizes = [];
    try {
      if (item.colours) {
        const parsed = JSON.parse(item.colours);
        if (Array.isArray(parsed)) storedColours = parsed.map((s) => String(s || "").trim()).filter(Boolean);
      }
    } catch {
    }
    try {
      if (item.sizes) {
        const parsed = JSON.parse(item.sizes);
        if (Array.isArray(parsed)) storedSizes = parsed.map((s) => String(s || "").trim()).filter(Boolean);
      }
    } catch {
    }
    const coloursList = [...storedColours];
    for (const c of colorSet) {
      if (!coloursList.includes(c)) coloursList.push(c);
    }
    const sizesList = [...storedSizes];
    for (const s of sizeSet) {
      if (!sizesList.includes(s)) sizesList.push(s);
    }
    return json5({
      ok: true,
      item: {
        id: item.id,
        name: item.name,
        code: item.code,
        corte: item.corte,
        label: classifyLabel(item.label),
        sizes: sizesList,
        colours: coloursList,
        surtidos_local: Number(item.surtidos_local || 0)
      },
      quantities
    });
  } catch (err) {
    return json5({ ok: false, error: String(err) }, 500);
  }
}
__name(onRequestGet4, "onRequestGet4");
__name2(onRequestGet4, "onRequestGet");
async function onRequestPut({ request, params, env }) {
  try {
    const id = Number(params?.id);
    if (!Number.isFinite(id) || id <= 0) return json5({ ok: false, error: "invalid id" }, 400);
    const DB = dbFromEnv5(env);
    let body = {};
    try {
      body = await request.json();
    } catch {
    }
    const cur = await DB.prepare("SELECT name,code,corte,label,colours,sizes FROM items WHERE id=?").bind(id).first();
    if (!cur) return json5({ ok: false, error: "not found" }, 404);
    const next = {
      name: body.name ?? cur.name,
      code: body.code ?? cur.code,
      corte: body.corte ?? cur.corte,
      label: body.label != null ? classifyLabel(body.label) : cur.label,
      colours: cur.colours,
      sizes: cur.sizes
    };
    if (Array.isArray(body.colours)) {
      const arr = body.colours.map((c) => String(c || "").trim()).filter(Boolean);
      next.colours = JSON.stringify(arr);
    }
    if (Array.isArray(body.sizes)) {
      const arr = body.sizes.map((s) => String(s || "").trim()).filter(Boolean);
      next.sizes = JSON.stringify(arr);
    }
    await DB.prepare(
      "UPDATE items SET name=?,code=?,corte=?,label=?,colours=?,sizes=? WHERE id=?"
    ).bind(next.name, next.code, next.corte, next.label, next.colours, next.sizes, id).run();
    if (Object.prototype.hasOwnProperty.call(body, "surtidos_local")) {
      const v = clampInt3(body.surtidos_local);
      try {
        await DB.prepare("UPDATE items SET surtidos_local=? WHERE id=?").bind(v, id).run();
      } catch {
      }
    }
    const target = {};
    if (body.quantities && typeof body.quantities === "object") {
      for (const colour of Object.keys(body.quantities)) {
        const sz = body.quantities[colour] || {};
        for (const size of Object.keys(sz)) {
          const o = sz[size] || {};
          if (!target[colour]) target[colour] = {};
          target[colour][size] = {
            local: o.local != null ? clampInt3(o.local) : void 0,
            online: o.online != null ? clampInt3(o.online) : void 0
          };
        }
      }
    }
    if (body.local && typeof body.local === "object") {
      for (const colour of Object.keys(body.local)) {
        const sz = body.local[colour] || {};
        for (const size of Object.keys(sz)) {
          const v = clampInt3(sz[size]);
          if (!target[colour]) target[colour] = {};
          target[colour][size] = target[colour][size] || {};
          target[colour][size].local = v;
        }
      }
    }
    if (body.online && typeof body.online === "object") {
      for (const colour of Object.keys(body.online)) {
        const sz = body.online[colour] || {};
        for (const size of Object.keys(sz)) {
          const v = clampInt3(sz[size]);
          if (!target[colour]) target[colour] = {};
          target[colour][size] = target[colour][size] || {};
          target[colour][size].online = v;
        }
      }
    }
    const anyQty = Object.keys(target).length && Object.values(target).some((v) => Object.keys(v).length);
    if (!anyQty) return json5({ ok: true });
    for (const colour of Object.keys(target)) {
      const szMap = target[colour] || {};
      for (const size of Object.keys(szMap)) {
        const part = szMap[size] || {};
        const exists = await DB.prepare(
          "SELECT local_qty,online_qty FROM quantities WHERE item_id=? AND colour=? AND size=?"
        ).bind(id, colour, size).first();
        if (exists) {
          const newLocal = part.local != null ? part.local : Number(exists.local_qty || 0);
          const newOnline = part.online != null ? part.online : Number(exists.online_qty || 0);
          await DB.prepare(
            "UPDATE quantities SET local_qty=?, online_qty=? WHERE item_id=? AND colour=? AND size=?"
          ).bind(newLocal, newOnline, id, colour, size).run();
        } else {
          const insLocal = part.local != null ? part.local : 0;
          const insOnline = part.online != null ? part.online : 0;
          await DB.prepare(
            "INSERT INTO quantities (item_id, colour, size, local_qty, online_qty) VALUES (?, ?, ?, ?, ?)"
          ).bind(id, colour, size, insLocal, insOnline).run();
        }
      }
    }
    return json5({ ok: true });
  } catch (err) {
    return json5({ ok: false, error: String(err) }, 500);
  }
}
__name(onRequestPut, "onRequestPut");
__name2(onRequestPut, "onRequestPut");
async function onRequestDelete2({ params, env }) {
  try {
    const id = Number(params?.id);
    if (!Number.isFinite(id) || id <= 0) return json5({ ok: false, error: "invalid id" }, 400);
    const DB = dbFromEnv5(env);
    let canDetach = false;
    try {
      await DB.prepare("SELECT item_name FROM history_batches LIMIT 1").first();
      canDetach = true;
    } catch {
    }
    if (canDetach) {
      try {
        await DB.prepare("UPDATE history_batches SET item_id = NULL WHERE item_id = ?").bind(id).run();
      } catch {
      }
    }
    const ts = Date.now().toString(36);
    const dummy = `__deleted_${id}_${ts}`;
    try {
      await DB.prepare("UPDATE quantities SET local_qty=0, online_qty=0 WHERE item_id=?").bind(id).run();
    } catch {
    }
    try {
      await DB.prepare(
        "UPDATE items SET name=?, code=?, corte=?, label=?, surtidos_local=0 WHERE id=?"
      ).bind(dummy, dummy, "", "DELETED", id).run();
    } catch (err) {
      try {
        await DB.prepare("DELETE FROM quantities WHERE item_id=?").bind(id).run();
      } catch {
      }
      try {
        await DB.prepare("DELETE FROM items WHERE id=?").bind(id).run();
      } catch {
      }
    }
    return json5({ ok: true });
  } catch (err) {
    return json5({ ok: false, error: String(err) }, 500);
  }
}
__name(onRequestDelete2, "onRequestDelete2");
__name2(onRequestDelete2, "onRequestDelete");
var json6 = /* @__PURE__ */ __name2((obj, status = 200) => new Response(JSON.stringify(obj), {
  status,
  headers: { "content-type": "application/json; charset=utf-8" }
}), "json");
function dbFromEnv6(env) {
  const db = env.INVENTARIO_DB ?? env.inventario_paez;
  if (!db || typeof db.prepare !== "function") {
    throw new Error("D1 binding not found. Expected INVENTARIO_DB or inventario_paez.");
  }
  return db;
}
__name(dbFromEnv6, "dbFromEnv6");
__name2(dbFromEnv6, "dbFromEnv");
var normKey = /* @__PURE__ */ __name2((a, c, n) => `${String(a || "").trim()}|||${String(c || "").trim()}|||${String(n || "").trim().toUpperCase()}`, "normKey");
async function onRequestPut2({ env, params, request }) {
  const db = dbFromEnv6(env);
  const batchId = params.id;
  let body;
  try {
    body = await request.json();
  } catch {
    return json6({ error: "JSON inv\xE1lido" }, 400);
  }
  const rows = Array.isArray(body?.rows) ? body.rows : [];
  const range = typeof body?.range === "string" ? body.range : void 0;
  if (!rows.length) return json6({ error: "No hay filas para actualizar" }, 400);
  const seen = /* @__PURE__ */ new Set();
  const dups = [];
  for (const r of rows) {
    const key = normKey(r.articulo, r.corte, r.nombre);
    if (seen.has(key)) dups.push({ articulo: r.articulo, corte: r.corte || "", nombre: r.nombre });
    else seen.add(key);
  }
  if (dups.length) return json6({ error: "Duplicados detectados", duplicates: dups }, 400);
  const stmts = [];
  if (typeof range === "string") {
    stmts.push(db.prepare(`UPDATE weekly_batches SET range_title = ? WHERE id = ?`).bind(range, batchId));
  }
  stmts.push(db.prepare(`DELETE FROM weekly_rows WHERE batch_id = ?`).bind(batchId));
  for (const r of rows) {
    stmts.push(
      db.prepare(
        `INSERT INTO weekly_rows
         (batch_id, dia, articulo, corte, nombre, clase, piso, local, online, repo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        batchId,
        String(r.dia || ""),
        String(r.articulo || ""),
        String(r.corte || ""),
        String(r.nombre || ""),
        String(r.clase || ""),
        String(r.piso || ""),
        String(r.local || ""),
        String(r.online || ""),
        r.repo ? 1 : 0
      )
    );
  }
  try {
    await db.batch(stmts);
    return json6({ ok: true });
  } catch (e) {
    return json6({ error: String(e?.message || e) }, 500);
  }
}
__name(onRequestPut2, "onRequestPut2");
__name2(onRequestPut2, "onRequestPut");
async function onRequestDelete3({ env, params }) {
  const db = dbFromEnv6(env);
  const batchId = params.id;
  try {
    await db.prepare(`DELETE FROM weekly_batches WHERE id = ?`).bind(batchId).run();
    return json6({ ok: true });
  } catch (e) {
    return json6({ error: String(e?.message || e) }, 500);
  }
}
__name(onRequestDelete3, "onRequestDelete3");
__name2(onRequestDelete3, "onRequestDelete");
function json7(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" }
  });
}
__name(json7, "json7");
__name2(json7, "json");
function dbFromEnv7(env) {
  const db = env.DB ?? env.INVENTARIO_DB ?? env.inventario_paez;
  if (!db || typeof db.prepare !== "function") {
    throw new Error("D1 binding not found.");
  }
  return db;
}
__name(dbFromEnv7, "dbFromEnv7");
__name2(dbFromEnv7, "dbFromEnv");
function parseIntSafe(v, def) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : def;
}
__name(parseIntSafe, "parseIntSafe");
__name2(parseIntSafe, "parseIntSafe");
function parseQuery(url) {
  const u = new URL(url);
  const q = (u.searchParams.get("q") || "").trim();
  const itemId = u.searchParams.get("itemId");
  const side = (u.searchParams.get("side") || "").toLowerCase();
  const from = (u.searchParams.get("from") || "").trim();
  const to = (u.searchParams.get("to") || "").trim();
  const page = parseIntSafe(u.searchParams.get("page"), 1);
  const limit = parseIntSafe(u.searchParams.get("limit"), 20);
  return { q, itemId: itemId ? Number(itemId) : null, side, from, to, page, limit };
}
__name(parseQuery, "parseQuery");
__name2(parseQuery, "parseQuery");
function buildFilters({ q, itemId, side, from, to }) {
  const where = [];
  const binds = [];
  if (q) {
    const like = `%${q.toLowerCase()}%`;
    where.push("(LOWER(COALESCE(i.name, hb.item_name)) LIKE ? OR LOWER(COALESCE(i.code, hb.item_code)) LIKE ? OR LOWER(COALESCE(i.corte, hb.item_corte)) LIKE ?)");
    binds.push(like, like, like);
  }
  if (itemId && Number.isFinite(itemId)) {
    where.push("hb.item_id = ?");
    binds.push(itemId);
  }
  if (from) {
    where.push("date(hb.created_at) >= date(?)");
    binds.push(from);
  }
  if (to) {
    where.push("date(hb.created_at) <= date(?)");
    binds.push(to);
  }
  if (side === "local" || side === "online") {
    where.push("EXISTS (SELECT 1 FROM history_withdrawals hw2 WHERE hw2.batch_id = hb.batch_id AND hw2.side = ?)");
    binds.push(side);
  }
  const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
  return { whereSql, binds };
}
__name(buildFilters, "buildFilters");
__name2(buildFilters, "buildFilters");
async function onRequestGet5({ request, env }) {
  try {
    const DB = dbFromEnv7(env);
    const { q, itemId, side, from, to, page, limit } = parseQuery(request.url);
    const { whereSql, binds } = buildFilters({ q, itemId, side, from, to });
    const offset = (page - 1) * limit;
    const listSQL = `
      SELECT hb.batch_id, hb.created_at, hb.surtidos_local,
             hb.item_id AS hb_item_id,
             COALESCE(i.name, hb.item_name) AS item_name,
             COALESCE(i.code, hb.item_code) AS item_code,
             COALESCE(i.corte, hb.item_corte) AS item_corte,
             COALESCE(SUM(CASE WHEN hw.side='local'  THEN hw.qty END), 0) AS local_qty,
             COALESCE(SUM(CASE WHEN hw.side='online' THEN hw.qty END), 0) AS online_qty,
             COALESCE(SUM(hw.qty), 0) AS total_qty
      FROM history_batches hb
      LEFT JOIN items i ON i.id = hb.item_id
      LEFT JOIN history_withdrawals hw ON hw.batch_id = hb.batch_id
      ${whereSql}
      GROUP BY hb.batch_id
      ORDER BY hb.created_at DESC
      LIMIT ? OFFSET ?;
    `;
    let rows;
    try {
      rows = (await DB.prepare(listSQL).bind(...binds, limit, offset).all()).results || [];
    } catch (err) {
      const listSQL2 = `
        SELECT hb.batch_id, hb.created_at, hb.surtidos_local,
               hb.item_id AS item_id,
               COALESCE(i.name, '') AS item_name,
               COALESCE(i.code, '') AS item_code,
               COALESCE(i.corte, '') AS item_corte,
               COALESCE(SUM(CASE WHEN hw.side='local'  THEN hw.qty END), 0) AS local_qty,
               COALESCE(SUM(CASE WHEN hw.side='online' THEN hw.qty END), 0) AS online_qty,
               COALESCE(SUM(hw.qty), 0) AS total_qty
        FROM history_batches hb
        LEFT JOIN items i ON i.id = hb.item_id
        LEFT JOIN history_withdrawals hw ON hw.batch_id = hb.batch_id
        ${whereSql}
        GROUP BY hb.batch_id
        ORDER BY hb.created_at DESC
        LIMIT ? OFFSET ?;
      `;
      rows = (await DB.prepare(listSQL2).bind(...binds, limit, offset).all()).results || [];
    }
    const items = rows.map((r) => ({
      batch_id: r.batch_id,
      created_at: r.created_at,
      surtidos_local: Number(r.surtidos_local || 0),
      item: {
        id: r.hb_item_id ?? r.item_id ?? null,
        name: r.item_name || "",
        code: r.item_code || "",
        corte: r.item_corte || ""
      },
      local_qty: Number(r.local_qty || 0),
      online_qty: Number(r.online_qty || 0),
      total_qty: Number(r.total_qty || 0)
    }));
    let tot;
    try {
      const countSQL = `
        SELECT COUNT(*) AS total
        FROM (
          SELECT hb.batch_id
          FROM history_batches hb
          LEFT JOIN items i ON i.id = hb.item_id
          ${whereSql}
          GROUP BY hb.batch_id
        ) t;
      `;
      tot = (await DB.prepare(countSQL).bind(...binds).first())?.total || 0;
    } catch (err) {
      const countSQL2 = `
        SELECT COUNT(*) AS total
        FROM (
          SELECT hb.batch_id
          FROM history_batches hb
          LEFT JOIN items i ON i.id = hb.item_id
          ${whereSql}
          GROUP BY hb.batch_id
        ) t;
      `;
      tot = (await DB.prepare(countSQL2).bind(...binds).first())?.total || 0;
    }
    let srow;
    try {
      const summarySQL = `
        SELECT
          COUNT(DISTINCT hb.batch_id) AS totalBatches,
          COALESCE(SUM(CASE WHEN hw.side='local'  THEN hw.qty END), 0) AS sumLocal,
          COALESCE(SUM(CASE WHEN hw.side='online' THEN hw.qty END), 0) AS sumOnline,
          COALESCE(SUM(hw.qty), 0) AS sumTotal
        FROM history_batches hb
        LEFT JOIN items i ON i.id = hb.item_id
        LEFT JOIN history_withdrawals hw ON hw.batch_id = hb.batch_id
        ${whereSql};
      `;
      srow = await DB.prepare(summarySQL).bind(...binds).first();
    } catch (err) {
      const summarySQL2 = `
        SELECT
          COUNT(DISTINCT hb.batch_id) AS totalBatches,
          COALESCE(SUM(CASE WHEN hw.side='local'  THEN hw.qty END), 0) AS sumLocal,
          COALESCE(SUM(CASE WHEN hw.side='online' THEN hw.qty END), 0) AS sumOnline,
          COALESCE(SUM(hw.qty), 0) AS sumTotal
        FROM history_batches hb
        LEFT JOIN items i ON i.id = hb.item_id
        LEFT JOIN history_withdrawals hw ON hw.batch_id = hb.batch_id
        ${whereSql};
      `;
      srow = await DB.prepare(summarySQL2).bind(...binds).first();
    }
    return json7({
      items,
      page,
      limit,
      total: Number(tot || 0),
      summary: {
        totalBatches: Number(srow?.totalBatches || 0),
        sumLocal: Number(srow?.sumLocal || 0),
        sumOnline: Number(srow?.sumOnline || 0),
        sumTotal: Number(srow?.sumTotal || 0)
      },
      filters: { q, itemId, side, from, to }
    });
  } catch (err) {
    return json7({ ok: false, error: String(err) }, 500);
  }
}
__name(onRequestGet5, "onRequestGet5");
__name2(onRequestGet5, "onRequestGet");
function json8(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" }
  });
}
__name(json8, "json8");
__name2(json8, "json");
function dbFromEnv8(env) {
  const db = env.DB ?? env.INVENTARIO_DB ?? env.inventario_paez;
  if (!db || typeof db.prepare !== "function") {
    throw new Error(
      'D1 binding not found. Configur\xE1 [[d1_databases]] con binding = "DB" (o INVENTARIO_DB / inventario_paez) en wrangler.toml'
    );
  }
  return db;
}
__name(dbFromEnv8, "dbFromEnv8");
__name2(dbFromEnv8, "dbFromEnv");
function normLabel2(raw) {
  const l = String(raw || "").trim().toUpperCase();
  if (l === "STOCK") return "STOCK";
  if (l.startsWith("REPO") || l === "REPOSICION" || l === "REPOSICI\xD3N") return "REPOSICION";
  return "NUEVO";
}
__name(normLabel2, "normLabel2");
__name2(normLabel2, "normLabel");
function parseIntSafe2(v, def) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : def;
}
__name(parseIntSafe2, "parseIntSafe2");
__name2(parseIntSafe2, "parseIntSafe");
function parseQuery2(url) {
  const u = new URL(url);
  const q = u.searchParams.get("q") || "";
  const labelRaw = u.searchParams.get("label");
  const label = labelRaw ? normLabel2(labelRaw) : null;
  const page = parseIntSafe2(u.searchParams.get("page"), 1);
  const limit = parseIntSafe2(u.searchParams.get("limit"), 50);
  const sort = (u.searchParams.get("sort") || "name").toLowerCase();
  const dir = (u.searchParams.get("dir") || "asc").toLowerCase();
  return { q, label, page, limit, sort, dir };
}
__name(parseQuery2, "parseQuery2");
__name2(parseQuery2, "parseQuery");
function buildFilters2({ q, label }) {
  const where = [];
  const binds = [];
  if (q && q.trim()) {
    const like = `%${q.trim().toLowerCase()}%`;
    where.push(
      "(LOWER(i.name) LIKE ? OR LOWER(i.code) LIKE ? OR LOWER(i.corte) LIKE ? OR LOWER(i.label) LIKE ?)"
    );
    binds.push(like, like, like, like);
  }
  if (label) {
    where.push("UPPER(TRIM(i.label)) = ?");
    binds.push(label);
  }
  where.push("UPPER(TRIM(i.label)) != 'DELETED'");
  const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
  return { whereSql, binds };
}
__name(buildFilters2, "buildFilters2");
__name2(buildFilters2, "buildFilters");
function buildOrder(sort, dir) {
  const direction = dir === "desc" ? "DESC" : "ASC";
  switch (sort) {
    case "code":
      return `ORDER BY UPPER(i.code) ${direction}, UPPER(i.name) ASC`;
    case "label":
      return `ORDER BY UPPER(i.label) ${direction}, UPPER(i.name) ASC`;
    case "local":
      return `ORDER BY local_total ${direction}, online_total ${direction}, UPPER(i.name) ASC`;
    case "online":
      return `ORDER BY online_total ${direction}, local_total ${direction}, UPPER(i.name) ASC`;
    case "total":
      return `ORDER BY (local_total + online_total) ${direction}, UPPER(i.name) ASC`;
    case "name":
    default:
      return `ORDER BY UPPER(i.name) ${direction}`;
  }
}
__name(buildOrder, "buildOrder");
__name2(buildOrder, "buildOrder");
async function onRequestGet6({ request, env }) {
  try {
    const DB = dbFromEnv8(env);
    const { q, label, page, limit, sort, dir } = parseQuery2(request.url);
    const { whereSql, binds } = buildFilters2({ q, label });
    const orderSql = buildOrder(sort, dir);
    const offset = (page - 1) * limit;
    const listSQL = `
      SELECT
        i.id,
        i.name,
        i.code,
        i.corte,
        UPPER(TRIM(i.label)) AS label,
        COALESCE(SUM(q.local_qty), 0)  AS local_total,
        COALESCE(SUM(q.online_qty), 0) AS online_total
      FROM items i
      LEFT JOIN quantities q ON q.item_id = i.id
      ${whereSql}
      GROUP BY i.id
      ${orderSql}
      LIMIT ? OFFSET ?;
    `;
    const listRes = await DB.prepare(listSQL).bind(...binds, limit, offset).all();
    const items = (listRes.results || []).map((r) => ({
      id: r.id,
      name: r.name,
      code: r.code,
      corte: r.corte,
      label: normLabel2(r.label),
      local_total: Number(r.local_total || 0),
      online_total: Number(r.online_total || 0)
    }));
    const totalItemsSQL = `
      SELECT COUNT(*) AS cnt
      FROM (
        SELECT i.id
        FROM items i
        ${whereSql}
        GROUP BY i.id
      ) t;
    `;
    const totalItems = (await DB.prepare(totalItemsSQL).bind(...binds).first())?.cnt || 0;
    const sumsSQL = `
      SELECT
        COALESCE(SUM(q.local_qty), 0)  AS stockLocal,
        COALESCE(SUM(q.online_qty), 0) AS stockOnline
      FROM items i
      LEFT JOIN quantities q ON q.item_id = i.id
      ${whereSql};
    `;
    const sumsRow = await DB.prepare(sumsSQL).bind(...binds).first();
    const stockLocal = Number(sumsRow?.stockLocal || 0);
    const stockOnline = Number(sumsRow?.stockOnline || 0);
    const stockTotal = stockLocal + stockOnline;
    const labelsSQL = `
      SELECT
        SUM(CASE WHEN UPPER(TRIM(i.label)) = 'NUEVO'       THEN 1 ELSE 0 END) AS nuevo,
        SUM(CASE WHEN UPPER(TRIM(i.label)) = 'REPOSICION'  THEN 1 ELSE 0 END) AS reposicion,
        SUM(CASE WHEN UPPER(TRIM(i.label)) = 'STOCK'       THEN 1 ELSE 0 END) AS stock
      FROM (
        SELECT i.id, i.label
        FROM items i
        ${whereSql}
        GROUP BY i.id
      ) i;
    `;
    const lbls = await DB.prepare(labelsSQL).bind(...binds).first();
    const countSQL = `
      SELECT COUNT(*) AS totalRows
      FROM (
        SELECT i.id
        FROM items i
        ${whereSql}
        GROUP BY i.id
      ) t;
    `;
    const totalRows = (await DB.prepare(countSQL).bind(...binds).first())?.totalRows || 0;
    return json8({
      items,
      page,
      limit,
      total: totalRows,
      summary: {
        totalItems: Number(totalItems || 0),
        stockLocal,
        stockOnline,
        stockTotal,
        labels: {
          NUEVO: Number(lbls?.nuevo || 0),
          REPOSICION: Number(lbls?.reposicion || 0),
          STOCK: Number(lbls?.stock || 0)
        }
      },
      filters: { q, label, sort, dir }
    });
  } catch (err) {
    return json8({ ok: false, error: String(err) }, 500);
  }
}
__name(onRequestGet6, "onRequestGet6");
__name2(onRequestGet6, "onRequestGet");
async function onRequestPost3({ request, env }) {
  try {
    const DB = dbFromEnv8(env);
    let body = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }
    const name = String(body.name || "").trim();
    const code = String(body.code || "").trim();
    const corte = String(body.corte || "").trim();
    const label = normLabel2(body.label);
    const merge = Boolean(body.merge);
    let coloursArr = [];
    let sizesArr = [];
    if (Array.isArray(body.colours)) {
      coloursArr = body.colours.map((c) => String(c || "").trim()).filter(Boolean);
    }
    if (Array.isArray(body.sizes)) {
      sizesArr = body.sizes.map((s) => String(s || "").trim()).filter(Boolean);
    }
    const coloursJson = JSON.stringify(coloursArr);
    const sizesJson = JSON.stringify(sizesArr);
    let surtidosVal = 0;
    if (body.surtidos !== void 0) {
      const n = Number(body.surtidos);
      surtidosVal = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    }
    if (!name) return json8({ ok: false, error: "name required" }, 400);
    const dupNameRow = await DB.prepare(
      "SELECT id FROM items WHERE UPPER(name) = UPPER(?)"
    ).bind(name).first();
    const dupCodeRow = await DB.prepare(
      "SELECT id FROM items WHERE UPPER(code) = UPPER(?) AND UPPER(IFNULL(corte,'')) = UPPER(IFNULL(?, ''))"
    ).bind(code, corte).first();
    let itemId;
    if ((dupNameRow || dupCodeRow) && !merge) {
      const existing = dupNameRow?.id || dupCodeRow?.id;
      return json8({ ok: false, error: "duplicate", existingId: existing }, 409);
    }
    const dupRow = dupNameRow || dupCodeRow;
    if (dupRow && merge) {
      itemId = dupRow.id;
      const updates = [];
      const binds = [];
      if (body.label) {
        updates.push("label = ?");
        binds.push(label);
      }
      if (coloursArr.length) {
        updates.push("colours = ?");
        binds.push(coloursJson);
      }
      if (sizesArr.length) {
        updates.push("sizes = ?");
        binds.push(sizesJson);
      }
      if (body.surtidos !== void 0) {
        updates.push("surtidos_local = ?");
        binds.push(surtidosVal);
      }
      if (updates.length) {
        await DB.prepare(`UPDATE items SET ${updates.join(", ")} WHERE id = ?`).bind(...binds, itemId).run();
      }
    } else {
      const ins = await DB.prepare(
        "INSERT INTO items (name, code, corte, label, colours, sizes, surtidos_local) VALUES (?, ?, ?, ?, ?, ?, ?)"
      ).bind(name, code, corte, label, coloursJson, sizesJson, surtidosVal).run();
      itemId = ins?.meta?.last_row_id;
    }
    const isDup = Boolean(dupRow) && merge;
    if (itemId && body.quantities && typeof body.quantities === "object") {
      for (const colour of Object.keys(body.quantities)) {
        const sizesMap = body.quantities[colour] || {};
        for (const size of Object.keys(sizesMap)) {
          const o = sizesMap[size] || {};
          const local = Number(o.local ?? 0);
          const online = Number(o.online ?? 0);
          const exists = await DB.prepare(
            "SELECT 1 FROM quantities WHERE item_id = ? AND colour = ? AND size = ?"
          ).bind(itemId, colour, size).first();
          if (exists && merge) {
            await DB.prepare(
              "UPDATE quantities SET local_qty = local_qty + ?, online_qty = online_qty + ? WHERE item_id = ? AND colour = ? AND size = ?"
            ).bind(local, online, itemId, colour, size).run();
          } else if (exists && !merge) {
            await DB.prepare(
              "UPDATE quantities SET local_qty = ?, online_qty = ? WHERE item_id = ? AND colour = ? AND size = ?"
            ).bind(local, online, itemId, colour, size).run();
          } else {
            await DB.prepare(
              "INSERT INTO quantities (item_id, colour, size, local_qty, online_qty) VALUES (?, ?, ?, ?, ?)"
            ).bind(itemId, colour, size, local, online).run();
          }
        }
      }
    }
    return json8({ ok: true, id: itemId }, isDup ? 200 : 201);
  } catch (err) {
    return json8({ ok: false, error: String(err) }, 500);
  }
}
__name(onRequestPost3, "onRequestPost3");
__name2(onRequestPost3, "onRequestPost");
var json9 = /* @__PURE__ */ __name2((obj, status = 200) => new Response(JSON.stringify(obj), {
  status,
  headers: { "content-type": "application/json; charset=utf-8" }
}), "json");
function dbFromEnv9(env) {
  const db = env.INVENTARIO_DB ?? env.inventario_paez;
  if (!db || typeof db.prepare !== "function") {
    throw new Error("D1 binding not found. Expected INVENTARIO_DB or inventario_paez.");
  }
  return db;
}
__name(dbFromEnv9, "dbFromEnv9");
__name2(dbFromEnv9, "dbFromEnv");
var normKey2 = /* @__PURE__ */ __name2((a, c, n) => `${String(a || "").trim()}|||${String(c || "").trim()}|||${String(n || "").trim().toUpperCase()}`, "normKey");
async function onRequestGet7({ env }) {
  const db = dbFromEnv9(env);
  const batch = await db.prepare(
    `SELECT id, range_title, created_at
       FROM weekly_batches
   ORDER BY datetime(created_at) DESC
      LIMIT 1`
  ).first();
  if (!batch) return json9({ ok: true, batch: null, rows: [] });
  const rows = (await db.prepare(
    `SELECT id, dia, articulo, corte, nombre, clase, piso, local, online, repo
       FROM weekly_rows
      WHERE batch_id = ?
   ORDER BY id`
  ).bind(batch.id).all()).results || [];
  return json9({ ok: true, batch, rows });
}
__name(onRequestGet7, "onRequestGet7");
__name2(onRequestGet7, "onRequestGet");
async function onRequestPost4({ env, request }) {
  const db = dbFromEnv9(env);
  let body;
  try {
    body = await request.json();
  } catch {
    return json9({ error: "JSON inv\xE1lido" }, 400);
  }
  const range = String(body?.range || "").trim();
  const rows = Array.isArray(body?.rows) ? body.rows : [];
  if (!rows.length) return json9({ error: "No hay filas para guardar" }, 400);
  const seen = /* @__PURE__ */ new Set();
  const dups = [];
  for (const r of rows) {
    const key = normKey2(r.articulo, r.corte, r.nombre);
    if (seen.has(key)) dups.push({ articulo: r.articulo, corte: r.corte || "", nombre: r.nombre });
    else seen.add(key);
  }
  if (dups.length) return json9({ error: "Duplicados detectados", duplicates: dups }, 400);
  let batchId;
  try {
    if (globalThis.crypto?.randomUUID) batchId = globalThis.crypto.randomUUID();
  } catch {
  }
  if (!batchId) batchId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const stmts = [];
  stmts.push(db.prepare(`INSERT INTO weekly_batches (id, range_title) VALUES (?, ?)`).bind(batchId, range));
  for (const r of rows) {
    stmts.push(
      db.prepare(
        `INSERT INTO weekly_rows
         (batch_id, dia, articulo, corte, nombre, clase, piso, local, online, repo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        batchId,
        String(r.dia || ""),
        String(r.articulo || ""),
        String(r.corte || ""),
        String(r.nombre || ""),
        String(r.clase || ""),
        String(r.piso || ""),
        String(r.local || ""),
        String(r.online || ""),
        r.repo ? 1 : 0
      )
    );
  }
  try {
    await db.batch(stmts);
    return json9({ ok: true, batchId });
  } catch (e) {
    return json9({ error: String(e?.message || e) }, 500);
  }
}
__name(onRequestPost4, "onRequestPost4");
__name2(onRequestPost4, "onRequestPost");
var routes = [
  {
    routePath: "/api/items/:id/withdraw",
    mountPath: "/api/items/:id/withdraw",
    method: "POST",
    middlewares: [],
    modules: [onRequestPost]
  },
  {
    routePath: "/api/export/sheets",
    mountPath: "/api/export",
    method: "GET",
    middlewares: [],
    modules: [onRequestGet]
  },
  {
    routePath: "/api/export/sheets",
    mountPath: "/api/export",
    method: "POST",
    middlewares: [],
    modules: [onRequestPost2]
  },
  {
    routePath: "/api/items/lookup",
    mountPath: "/api/items",
    method: "GET",
    middlewares: [],
    modules: [onRequestGet2]
  },
  {
    routePath: "/api/history/:id",
    mountPath: "/api/history",
    method: "DELETE",
    middlewares: [],
    modules: [onRequestDelete]
  },
  {
    routePath: "/api/history/:id",
    mountPath: "/api/history",
    method: "GET",
    middlewares: [],
    modules: [onRequestGet3]
  },
  {
    routePath: "/api/items/:id",
    mountPath: "/api/items/:id",
    method: "DELETE",
    middlewares: [],
    modules: [onRequestDelete2]
  },
  {
    routePath: "/api/items/:id",
    mountPath: "/api/items/:id",
    method: "GET",
    middlewares: [],
    modules: [onRequestGet4]
  },
  {
    routePath: "/api/items/:id",
    mountPath: "/api/items/:id",
    method: "PUT",
    middlewares: [],
    modules: [onRequestPut]
  },
  {
    routePath: "/api/weekly/:id",
    mountPath: "/api/weekly",
    method: "DELETE",
    middlewares: [],
    modules: [onRequestDelete3]
  },
  {
    routePath: "/api/weekly/:id",
    mountPath: "/api/weekly",
    method: "PUT",
    middlewares: [],
    modules: [onRequestPut2]
  },
  {
    routePath: "/api/history",
    mountPath: "/api/history",
    method: "GET",
    middlewares: [],
    modules: [onRequestGet5]
  },
  {
    routePath: "/api/items",
    mountPath: "/api/items",
    method: "GET",
    middlewares: [],
    modules: [onRequestGet6]
  },
  {
    routePath: "/api/items",
    mountPath: "/api/items",
    method: "POST",
    middlewares: [],
    modules: [onRequestPost3]
  },
  {
    routePath: "/api/weekly",
    mountPath: "/api/weekly",
    method: "GET",
    middlewares: [],
    modules: [onRequestGet7]
  },
  {
    routePath: "/api/weekly",
    mountPath: "/api/weekly",
    method: "POST",
    middlewares: [],
    modules: [onRequestPost4]
  }
];
function lexer(str) {
  var tokens = [];
  var i = 0;
  while (i < str.length) {
    var char = str[i];
    if (char === "*" || char === "+" || char === "?") {
      tokens.push({ type: "MODIFIER", index: i, value: str[i++] });
      continue;
    }
    if (char === "\\") {
      tokens.push({ type: "ESCAPED_CHAR", index: i++, value: str[i++] });
      continue;
    }
    if (char === "{") {
      tokens.push({ type: "OPEN", index: i, value: str[i++] });
      continue;
    }
    if (char === "}") {
      tokens.push({ type: "CLOSE", index: i, value: str[i++] });
      continue;
    }
    if (char === ":") {
      var name = "";
      var j = i + 1;
      while (j < str.length) {
        var code = str.charCodeAt(j);
        if (
          // `0-9`
          code >= 48 && code <= 57 || // `A-Z`
          code >= 65 && code <= 90 || // `a-z`
          code >= 97 && code <= 122 || // `_`
          code === 95
        ) {
          name += str[j++];
          continue;
        }
        break;
      }
      if (!name)
        throw new TypeError("Missing parameter name at ".concat(i));
      tokens.push({ type: "NAME", index: i, value: name });
      i = j;
      continue;
    }
    if (char === "(") {
      var count = 1;
      var pattern = "";
      var j = i + 1;
      if (str[j] === "?") {
        throw new TypeError('Pattern cannot start with "?" at '.concat(j));
      }
      while (j < str.length) {
        if (str[j] === "\\") {
          pattern += str[j++] + str[j++];
          continue;
        }
        if (str[j] === ")") {
          count--;
          if (count === 0) {
            j++;
            break;
          }
        } else if (str[j] === "(") {
          count++;
          if (str[j + 1] !== "?") {
            throw new TypeError("Capturing groups are not allowed at ".concat(j));
          }
        }
        pattern += str[j++];
      }
      if (count)
        throw new TypeError("Unbalanced pattern at ".concat(i));
      if (!pattern)
        throw new TypeError("Missing pattern at ".concat(i));
      tokens.push({ type: "PATTERN", index: i, value: pattern });
      i = j;
      continue;
    }
    tokens.push({ type: "CHAR", index: i, value: str[i++] });
  }
  tokens.push({ type: "END", index: i, value: "" });
  return tokens;
}
__name(lexer, "lexer");
__name2(lexer, "lexer");
function parse(str, options) {
  if (options === void 0) {
    options = {};
  }
  var tokens = lexer(str);
  var _a = options.prefixes, prefixes = _a === void 0 ? "./" : _a, _b = options.delimiter, delimiter = _b === void 0 ? "/#?" : _b;
  var result = [];
  var key = 0;
  var i = 0;
  var path = "";
  var tryConsume = /* @__PURE__ */ __name2(function(type) {
    if (i < tokens.length && tokens[i].type === type)
      return tokens[i++].value;
  }, "tryConsume");
  var mustConsume = /* @__PURE__ */ __name2(function(type) {
    var value2 = tryConsume(type);
    if (value2 !== void 0)
      return value2;
    var _a2 = tokens[i], nextType = _a2.type, index = _a2.index;
    throw new TypeError("Unexpected ".concat(nextType, " at ").concat(index, ", expected ").concat(type));
  }, "mustConsume");
  var consumeText = /* @__PURE__ */ __name2(function() {
    var result2 = "";
    var value2;
    while (value2 = tryConsume("CHAR") || tryConsume("ESCAPED_CHAR")) {
      result2 += value2;
    }
    return result2;
  }, "consumeText");
  var isSafe = /* @__PURE__ */ __name2(function(value2) {
    for (var _i = 0, delimiter_1 = delimiter; _i < delimiter_1.length; _i++) {
      var char2 = delimiter_1[_i];
      if (value2.indexOf(char2) > -1)
        return true;
    }
    return false;
  }, "isSafe");
  var safePattern = /* @__PURE__ */ __name2(function(prefix2) {
    var prev = result[result.length - 1];
    var prevText = prefix2 || (prev && typeof prev === "string" ? prev : "");
    if (prev && !prevText) {
      throw new TypeError('Must have text between two parameters, missing text after "'.concat(prev.name, '"'));
    }
    if (!prevText || isSafe(prevText))
      return "[^".concat(escapeString(delimiter), "]+?");
    return "(?:(?!".concat(escapeString(prevText), ")[^").concat(escapeString(delimiter), "])+?");
  }, "safePattern");
  while (i < tokens.length) {
    var char = tryConsume("CHAR");
    var name = tryConsume("NAME");
    var pattern = tryConsume("PATTERN");
    if (name || pattern) {
      var prefix = char || "";
      if (prefixes.indexOf(prefix) === -1) {
        path += prefix;
        prefix = "";
      }
      if (path) {
        result.push(path);
        path = "";
      }
      result.push({
        name: name || key++,
        prefix,
        suffix: "",
        pattern: pattern || safePattern(prefix),
        modifier: tryConsume("MODIFIER") || ""
      });
      continue;
    }
    var value = char || tryConsume("ESCAPED_CHAR");
    if (value) {
      path += value;
      continue;
    }
    if (path) {
      result.push(path);
      path = "";
    }
    var open = tryConsume("OPEN");
    if (open) {
      var prefix = consumeText();
      var name_1 = tryConsume("NAME") || "";
      var pattern_1 = tryConsume("PATTERN") || "";
      var suffix = consumeText();
      mustConsume("CLOSE");
      result.push({
        name: name_1 || (pattern_1 ? key++ : ""),
        pattern: name_1 && !pattern_1 ? safePattern(prefix) : pattern_1,
        prefix,
        suffix,
        modifier: tryConsume("MODIFIER") || ""
      });
      continue;
    }
    mustConsume("END");
  }
  return result;
}
__name(parse, "parse");
__name2(parse, "parse");
function match(str, options) {
  var keys = [];
  var re = pathToRegexp(str, keys, options);
  return regexpToFunction(re, keys, options);
}
__name(match, "match");
__name2(match, "match");
function regexpToFunction(re, keys, options) {
  if (options === void 0) {
    options = {};
  }
  var _a = options.decode, decode = _a === void 0 ? function(x) {
    return x;
  } : _a;
  return function(pathname) {
    var m = re.exec(pathname);
    if (!m)
      return false;
    var path = m[0], index = m.index;
    var params = /* @__PURE__ */ Object.create(null);
    var _loop_1 = /* @__PURE__ */ __name2(function(i2) {
      if (m[i2] === void 0)
        return "continue";
      var key = keys[i2 - 1];
      if (key.modifier === "*" || key.modifier === "+") {
        params[key.name] = m[i2].split(key.prefix + key.suffix).map(function(value) {
          return decode(value, key);
        });
      } else {
        params[key.name] = decode(m[i2], key);
      }
    }, "_loop_1");
    for (var i = 1; i < m.length; i++) {
      _loop_1(i);
    }
    return { path, index, params };
  };
}
__name(regexpToFunction, "regexpToFunction");
__name2(regexpToFunction, "regexpToFunction");
function escapeString(str) {
  return str.replace(/([.+*?=^!:${}()[\]|/\\])/g, "\\$1");
}
__name(escapeString, "escapeString");
__name2(escapeString, "escapeString");
function flags(options) {
  return options && options.sensitive ? "" : "i";
}
__name(flags, "flags");
__name2(flags, "flags");
function regexpToRegexp(path, keys) {
  if (!keys)
    return path;
  var groupsRegex = /\((?:\?<(.*?)>)?(?!\?)/g;
  var index = 0;
  var execResult = groupsRegex.exec(path.source);
  while (execResult) {
    keys.push({
      // Use parenthesized substring match if available, index otherwise
      name: execResult[1] || index++,
      prefix: "",
      suffix: "",
      modifier: "",
      pattern: ""
    });
    execResult = groupsRegex.exec(path.source);
  }
  return path;
}
__name(regexpToRegexp, "regexpToRegexp");
__name2(regexpToRegexp, "regexpToRegexp");
function arrayToRegexp(paths, keys, options) {
  var parts = paths.map(function(path) {
    return pathToRegexp(path, keys, options).source;
  });
  return new RegExp("(?:".concat(parts.join("|"), ")"), flags(options));
}
__name(arrayToRegexp, "arrayToRegexp");
__name2(arrayToRegexp, "arrayToRegexp");
function stringToRegexp(path, keys, options) {
  return tokensToRegexp(parse(path, options), keys, options);
}
__name(stringToRegexp, "stringToRegexp");
__name2(stringToRegexp, "stringToRegexp");
function tokensToRegexp(tokens, keys, options) {
  if (options === void 0) {
    options = {};
  }
  var _a = options.strict, strict = _a === void 0 ? false : _a, _b = options.start, start = _b === void 0 ? true : _b, _c = options.end, end = _c === void 0 ? true : _c, _d = options.encode, encode = _d === void 0 ? function(x) {
    return x;
  } : _d, _e = options.delimiter, delimiter = _e === void 0 ? "/#?" : _e, _f = options.endsWith, endsWith = _f === void 0 ? "" : _f;
  var endsWithRe = "[".concat(escapeString(endsWith), "]|$");
  var delimiterRe = "[".concat(escapeString(delimiter), "]");
  var route = start ? "^" : "";
  for (var _i = 0, tokens_1 = tokens; _i < tokens_1.length; _i++) {
    var token = tokens_1[_i];
    if (typeof token === "string") {
      route += escapeString(encode(token));
    } else {
      var prefix = escapeString(encode(token.prefix));
      var suffix = escapeString(encode(token.suffix));
      if (token.pattern) {
        if (keys)
          keys.push(token);
        if (prefix || suffix) {
          if (token.modifier === "+" || token.modifier === "*") {
            var mod = token.modifier === "*" ? "?" : "";
            route += "(?:".concat(prefix, "((?:").concat(token.pattern, ")(?:").concat(suffix).concat(prefix, "(?:").concat(token.pattern, "))*)").concat(suffix, ")").concat(mod);
          } else {
            route += "(?:".concat(prefix, "(").concat(token.pattern, ")").concat(suffix, ")").concat(token.modifier);
          }
        } else {
          if (token.modifier === "+" || token.modifier === "*") {
            throw new TypeError('Can not repeat "'.concat(token.name, '" without a prefix and suffix'));
          }
          route += "(".concat(token.pattern, ")").concat(token.modifier);
        }
      } else {
        route += "(?:".concat(prefix).concat(suffix, ")").concat(token.modifier);
      }
    }
  }
  if (end) {
    if (!strict)
      route += "".concat(delimiterRe, "?");
    route += !options.endsWith ? "$" : "(?=".concat(endsWithRe, ")");
  } else {
    var endToken = tokens[tokens.length - 1];
    var isEndDelimited = typeof endToken === "string" ? delimiterRe.indexOf(endToken[endToken.length - 1]) > -1 : endToken === void 0;
    if (!strict) {
      route += "(?:".concat(delimiterRe, "(?=").concat(endsWithRe, "))?");
    }
    if (!isEndDelimited) {
      route += "(?=".concat(delimiterRe, "|").concat(endsWithRe, ")");
    }
  }
  return new RegExp(route, flags(options));
}
__name(tokensToRegexp, "tokensToRegexp");
__name2(tokensToRegexp, "tokensToRegexp");
function pathToRegexp(path, keys, options) {
  if (path instanceof RegExp)
    return regexpToRegexp(path, keys);
  if (Array.isArray(path))
    return arrayToRegexp(path, keys, options);
  return stringToRegexp(path, keys, options);
}
__name(pathToRegexp, "pathToRegexp");
__name2(pathToRegexp, "pathToRegexp");
var escapeRegex = /[.+?^${}()|[\]\\]/g;
function* executeRequest(request) {
  const requestPath = new URL(request.url).pathname;
  for (const route of [...routes].reverse()) {
    if (route.method && route.method !== request.method) {
      continue;
    }
    const routeMatcher = match(route.routePath.replace(escapeRegex, "\\$&"), {
      end: false
    });
    const mountMatcher = match(route.mountPath.replace(escapeRegex, "\\$&"), {
      end: false
    });
    const matchResult = routeMatcher(requestPath);
    const mountMatchResult = mountMatcher(requestPath);
    if (matchResult && mountMatchResult) {
      for (const handler of route.middlewares.flat()) {
        yield {
          handler,
          params: matchResult.params,
          path: mountMatchResult.path
        };
      }
    }
  }
  for (const route of routes) {
    if (route.method && route.method !== request.method) {
      continue;
    }
    const routeMatcher = match(route.routePath.replace(escapeRegex, "\\$&"), {
      end: true
    });
    const mountMatcher = match(route.mountPath.replace(escapeRegex, "\\$&"), {
      end: false
    });
    const matchResult = routeMatcher(requestPath);
    const mountMatchResult = mountMatcher(requestPath);
    if (matchResult && mountMatchResult && route.modules.length) {
      for (const handler of route.modules.flat()) {
        yield {
          handler,
          params: matchResult.params,
          path: matchResult.path
        };
      }
      break;
    }
  }
}
__name(executeRequest, "executeRequest");
__name2(executeRequest, "executeRequest");
var pages_template_worker_default = {
  async fetch(originalRequest, env, workerContext) {
    let request = originalRequest;
    const handlerIterator = executeRequest(request);
    let data = {};
    let isFailOpen = false;
    const next = /* @__PURE__ */ __name2(async (input, init) => {
      if (input !== void 0) {
        let url = input;
        if (typeof input === "string") {
          url = new URL(input, request.url).toString();
        }
        request = new Request(url, init);
      }
      const result = handlerIterator.next();
      if (result.done === false) {
        const { handler, params, path } = result.value;
        const context = {
          request: new Request(request.clone()),
          functionPath: path,
          next,
          params,
          get data() {
            return data;
          },
          set data(value) {
            if (typeof value !== "object" || value === null) {
              throw new Error("context.data must be an object");
            }
            data = value;
          },
          env,
          waitUntil: workerContext.waitUntil.bind(workerContext),
          passThroughOnException: /* @__PURE__ */ __name2(() => {
            isFailOpen = true;
          }, "passThroughOnException")
        };
        const response = await handler(context);
        if (!(response instanceof Response)) {
          throw new Error("Your Pages function should return a Response");
        }
        return cloneResponse(response);
      } else if ("ASSETS") {
        const response = await env["ASSETS"].fetch(request);
        return cloneResponse(response);
      } else {
        const response = await fetch(request);
        return cloneResponse(response);
      }
    }, "next");
    try {
      return await next();
    } catch (error) {
      if (isFailOpen) {
        const response = await env["ASSETS"].fetch(request);
        return cloneResponse(response);
      }
      throw error;
    }
  }
};
var cloneResponse = /* @__PURE__ */ __name2((response) => (
  // https://fetch.spec.whatwg.org/#null-body-status
  new Response(
    [101, 204, 205, 304].includes(response.status) ? null : response.body,
    response
  )
), "cloneResponse");
var drainBody = /* @__PURE__ */ __name2(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
__name2(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name2(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    return Response.json(error, {
      status: 500,
      headers: { "MF-Experimental-Error-Stack": "true" }
    });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = pages_template_worker_default;
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
__name2(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
__name2(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");
__name2(__facade_invoke__, "__facade_invoke__");
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  static {
    __name(this, "___Facade_ScheduledController__");
  }
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  static {
    __name2(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name2(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name2(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
__name2(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name2((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name2((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
__name2(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;

// ../Users/vapaz/AppData/Roaming/npm/node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody2 = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default2 = drainBody2;

// ../Users/vapaz/AppData/Roaming/npm/node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError2(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError2(e.cause)
  };
}
__name(reduceError2, "reduceError");
var jsonError2 = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError2(e);
    return Response.json(error, {
      status: 500,
      headers: { "MF-Experimental-Error-Stack": "true" }
    });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default2 = jsonError2;

// .wrangler/tmp/bundle-87Uvs7/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__2 = [
  middleware_ensure_req_body_drained_default2,
  middleware_miniflare3_json_error_default2
];
var middleware_insertion_facade_default2 = middleware_loader_entry_default;

// ../Users/vapaz/AppData/Roaming/npm/node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__2 = [];
function __facade_register__2(...args) {
  __facade_middleware__2.push(...args.flat());
}
__name(__facade_register__2, "__facade_register__");
function __facade_invokeChain__2(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__2(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__2, "__facade_invokeChain__");
function __facade_invoke__2(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__2(request, env, ctx, dispatch, [
    ...__facade_middleware__2,
    finalMiddleware
  ]);
}
__name(__facade_invoke__2, "__facade_invoke__");

// .wrangler/tmp/bundle-87Uvs7/middleware-loader.entry.ts
var __Facade_ScheduledController__2 = class ___Facade_ScheduledController__2 {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__2)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler2(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__2 === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__2.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__2) {
    __facade_register__2(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__2(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__2(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler2, "wrapExportedHandler");
function wrapWorkerEntrypoint2(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__2 === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__2.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__2) {
    __facade_register__2(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__2(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__2(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint2, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY2;
if (typeof middleware_insertion_facade_default2 === "object") {
  WRAPPED_ENTRY2 = wrapExportedHandler2(middleware_insertion_facade_default2);
} else if (typeof middleware_insertion_facade_default2 === "function") {
  WRAPPED_ENTRY2 = wrapWorkerEntrypoint2(middleware_insertion_facade_default2);
}
var middleware_loader_entry_default2 = WRAPPED_ENTRY2;
export {
  __INTERNAL_WRANGLER_MIDDLEWARE__2 as __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default2 as default
};
//# sourceMappingURL=functionsWorker-0.9479763293737222.js.map
