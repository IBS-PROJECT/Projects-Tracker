import { getStore } from "@netlify/blobs";
import { createHash, randomUUID } from "node:crypto";

export const config = { path: "/api" };

const STAGES = ["Planning", "Developing", "Automation", "Testing", "Deployment"];
const STAGE_STATUS = ["todo", "active", "done"];
const STAGE_LABEL = { todo: "Not started", active: "In progress", done: "Done" };

const sha = (s) => createHash("sha256").update("tracker::" + s).digest("hex");
const json = (d, s = 200) =>
  new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json" } });
const str = (v, n = 500) => String(v ?? "").trim().slice(0, n);
const todayISO = () => new Date().toISOString().slice(0, 10);
const adminName = () => process.env.ADMIN_NAME || "Admin";

async function writeLog(st, user, action, detail = "") {
  const t = Date.now();
  await st.setJSON(`logs/${String(t).padStart(15, "0")}-${randomUUID().slice(0, 6)}`, { t, user, action, detail });
}

async function auth(st, name, code) {
  if (!name || !code) return null;
  const an = adminName();
  const ac = process.env.ADMIN_CODE || "admin123";
  if (name.toLowerCase() === an.toLowerCase() && code === ac) return { name: an, role: "admin" };
  const u = await st.get(`users/${name.toLowerCase()}`, { type: "json" });
  if (!u) return null;
  // Newer users store the code itself (so the admin can view it); older users only have a hash.
  if ((u.code && u.code === code) || (!u.code && u.hash === sha(code))) return { name: u.name, role: "user" };
  return null;
}

async function listAll(st, prefix) {
  const { blobs } = await st.list({ prefix });
  const items = await Promise.all(blobs.map((b) => st.get(b.key, { type: "json" })));
  return items.filter(Boolean);
}

// Normalise the 5 stages. Accepts {Planning:"done"} or {Planning:{status:"done"}}.
// Remembers who changed each stage and on what date.
function cleanStages(input, old = {}, who) {
  const out = {};
  for (const s of STAGES) {
    const raw = input?.[s];
    const v = raw && typeof raw === "object" ? raw.status : raw;
    const status = STAGE_STATUS.includes(v) ? v : "todo";
    const prev = old?.[s] || { status: "todo" };
    out[s] = status === prev.status ? { ...prev, status } : { status, on: todayISO(), by: who };
  }
  return out;
}

async function handler(req) {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const st = getStore({ name: "project-tracker", consistency: "strong" });
  let b = {};
  try { b = await req.json(); } catch {}

  const user = await auth(st, str(b.name, 80), str(b.code, 120));

  if (b.action === "login") {
    if (!user) {
      await writeLog(st, str(b.name, 80) || "unknown", "LOGIN_FAILED", "Wrong name or access code");
      return json({ error: "Name or access code is incorrect." }, 401);
    }
    await writeLog(st, user.name, "LOGIN");
    return json({ user });
  }
  if (!user) return json({ error: "Please log in again." }, 401);
  const isAdmin = user.role === "admin";
  const view = (p) => (isAdmin ? p : { ...p, credentials: "", hasCredentials: !!p.credentials });

  switch (b.action) {
    case "data": {
      const projects = await listAll(st, "projects/");
      projects.sort((a, c) => (c.updatedAt || 0) - (a.updatedAt || 0));
      return json({ projects: projects.map(view) });
    }

    case "save": {
      const p = b.project || {};
      const progress = Math.max(0, Math.min(100, Math.round(Number(p.progress) || 0)));
      const clean = {
        name: str(p.name, 120),
        client: str(p.client, 120),
        type: p.type === "Client Automation" ? "Client Automation" : "Internal Automation",
        start: str(p.start, 10),
        end: str(p.end, 10),
        progress,
        onlineDate: str(p.onlineDate, 10),
        link: str(p.link, 300),
        credentials: str(p.credentials, 1500),
        notes: str(p.notes, 1500),
        members: [...new Set(String(p.members || "").split(",").map((m) => str(m, 60)).filter(Boolean))].slice(0, 20),
      };
      if (!clean.name || !clean.client || !clean.start || !clean.end)
        return json({ error: "Project name, client, start date and end date are required." }, 400);
      if (!clean.members.some((m) => m.toLowerCase() === user.name.toLowerCase())) clean.members.push(user.name);

      const now = Date.now();
      if (p.id) {
        const old = await st.get(`projects/${p.id}`, { type: "json" });
        if (!old) return json({ error: "Project not found." }, 404);
        if (!isAdmin && !clean.credentials) clean.credentials = old.credentials || "";
        clean.stages = cleanStages(p.stages ?? old.stages, old.stages, user.name);
        const changes = [];
        for (const k of Object.keys(clean)) {
          if (k === "stages") {
            for (const s of STAGES) {
              const a = old.stages?.[s]?.status || "todo", c = clean.stages[s].status;
              if (a !== c) changes.push(`${s}: ${STAGE_LABEL[a]} → ${STAGE_LABEL[c]}`);
            }
          } else if (JSON.stringify(old[k]) !== JSON.stringify(clean[k])) {
            if (k === "progress") changes.push(`progress ${old.progress}% → ${clean.progress}%`);
            else if (k === "credentials") changes.push("credentials updated");
            else changes.push(`${k} updated`);
          }
        }
        const next = { ...old, ...clean, updatedAt: now, updatedBy: user.name };
        await st.setJSON(`projects/${p.id}`, next);
        await writeLog(st, user.name, "PROJECT_UPDATED", `${clean.name}: ${changes.join(", ") || "no changes"}`);
        return json({ project: view(next) });
      }
      clean.stages = cleanStages(p.stages, {}, user.name);
      const id = randomUUID();
      const next = { id, ...clean, createdAt: now, createdBy: user.name, updatedAt: now, updatedBy: user.name };
      await st.setJSON(`projects/${id}`, next);
      await writeLog(st, user.name, "PROJECT_CREATED", `${clean.name} (client: ${clean.client}, ${clean.type})`);
      return json({ project: view(next) });
    }

    case "delete": {
      if (!isAdmin) return json({ error: "Only admins can delete projects." }, 403);
      const old = await st.get(`projects/${b.id}`, { type: "json" });
      if (!old) return json({ error: "Project not found." }, 404);
      await st.delete(`projects/${b.id}`);
      await writeLog(st, user.name, "PROJECT_DELETED", old.name);
      return json({ ok: true });
    }

    case "users": {
      if (!isAdmin) return json({ error: "Admins only." }, 403);
      const users = (await listAll(st, "users/"))
        .map((u) => ({ name: u.name, code: u.code || null, createdAt: u.createdAt, updatedAt: u.updatedAt || u.createdAt }))
        .sort((a, c) => a.name.localeCompare(c.name));
      return json({ users });
    }

    case "addUser": {
      if (!isAdmin) return json({ error: "Admins only." }, 403);
      const n = str(b.newName, 60), c = str(b.newCode, 120);
      if (!n || c.length < 4) return json({ error: "Enter a name and an access code of at least 4 characters." }, 400);
      if (n.toLowerCase() === adminName().toLowerCase())
        return json({ error: "That name is reserved for the admin." }, 400);
      const existed = await st.get(`users/${n.toLowerCase()}`, { type: "json" });
      const now = Date.now();
      await st.setJSON(`users/${n.toLowerCase()}`, { name: n, code: c, hash: sha(c), createdAt: existed?.createdAt || now, updatedAt: now });
      await writeLog(st, user.name, existed ? "USER_CODE_RESET" : "USER_ADDED", n);
      return json({ ok: true });
    }

    case "updateUser": {
      if (!isAdmin) return json({ error: "Admins only." }, 403);
      const oldName = str(b.targetName, 60);
      const newName = str(b.newName, 60) || oldName;
      const newCode = str(b.newCode, 120);
      const old = await st.get(`users/${oldName.toLowerCase()}`, { type: "json" });
      if (!old) return json({ error: "User not found." }, 404);
      if (newCode && newCode.length < 4) return json({ error: "Access code must be at least 4 characters." }, 400);
      if (newName.toLowerCase() === adminName().toLowerCase())
        return json({ error: "That name is reserved for the admin." }, 400);
      const renamed = newName !== old.name;
      const keyChanged = newName.toLowerCase() !== oldName.toLowerCase();
      if (keyChanged && (await st.get(`users/${newName.toLowerCase()}`, { type: "json" })))
        return json({ error: `A user named ${newName} already exists.` }, 400);

      const codeChanged = !!newCode && newCode !== old.code;
      const next = {
        name: newName,
        code: newCode || old.code || "",
        hash: newCode ? sha(newCode) : old.hash,
        createdAt: old.createdAt,
        updatedAt: Date.now(),
      };
      await st.setJSON(`users/${newName.toLowerCase()}`, next);
      if (keyChanged) await st.delete(`users/${oldName.toLowerCase()}`);

      // Keep project team lists in step with a rename.
      if (renamed) {
        const { blobs } = await st.list({ prefix: "projects/" });
        for (const bl of blobs) {
          const pr = await st.get(bl.key, { type: "json" });
          if (!pr?.members?.some((m) => m.toLowerCase() === old.name.toLowerCase())) continue;
          pr.members = pr.members.map((m) => (m.toLowerCase() === old.name.toLowerCase() ? newName : m));
          await st.setJSON(bl.key, pr);
        }
      }
      const what = [renamed && `renamed ${old.name} → ${newName}`, codeChanged && "access code changed"].filter(Boolean);
      await writeLog(st, user.name, "USER_UPDATED", `${newName}: ${what.join(", ") || "no changes"}`);
      return json({ ok: true });
    }

    case "removeUser": {
      if (!isAdmin) return json({ error: "Admins only." }, 403);
      const n = str(b.targetName, 60);
      await st.delete(`users/${n.toLowerCase()}`);
      await writeLog(st, user.name, "USER_REMOVED", n);
      return json({ ok: true });
    }

    case "logs": {
      if (!isAdmin) return json({ error: "Admins only." }, 403);
      const { blobs } = await st.list({ prefix: "logs/" });
      const keys = blobs.map((x) => x.key).sort().reverse().slice(0, 400);
      const logs = (await Promise.all(keys.map((k) => st.get(k, { type: "json" })))).filter(Boolean);
      return json({ logs });
    }
  }
  return json({ error: "Unknown action." }, 400);
}

export default async (req) => {
  try {
    return await handler(req);
  } catch (e) {
    console.error("API error:", e);
    return json({ error: "Backend error: " + (e?.message || String(e)) }, 500);
  }
};
