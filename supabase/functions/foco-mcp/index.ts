// Foco MCP: conector MCP (Streamable HTTP, sem estado) para o Foco do Filipe.
// URL: https://tsebpbfkaomqytqhsziq.supabase.co/functions/v1/foco-mcp/<chave>
// A chave fica só com o Filipe; aqui guardamos apenas o SHA-256 dela.
import { createClient } from "npm:@supabase/supabase-js@2";
import * as L from "./logic.ts";

const KEY_SHA256 = "6148ad9317cf744204b2010c2d100e83d05e08030ae67781c581b65dd8ce0c8a";
const UID = "3524c6a7-5b54-4bda-8162-f308bca143b0"; // Filipe
const URL = Deno.env.get("SUPABASE_URL")!;
function secretKey(): string {
  try { const k = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}"); if (k && k.default) return k.default; } catch (_) { /* */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}
const db = createClient(URL, secretKey(), { auth: { persistSession: false, autoRefreshToken: false } });

const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, mcp-protocol-version, mcp-session-id, authorization", "Access-Control-Allow-Methods": "POST, GET, OPTIONS" };

async function sha256(s: string) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join(""); }
function eq(a: string, b: string) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }

// ---------- dados ----------
async function loadPersonal() {
  const { data, error } = await db.from("personal").select("data,updated").eq("user_id", UID).maybeSingle();
  if (error) throw new Error("Não consegui ler o Foco: " + error.message);
  if (!data) throw new Error("Não achei os dados do Foco.");
  return { blob: data.data as L.Blob, updated: Number(data.updated) };
}
async function loadShared() {
  const [p, t] = await Promise.all([db.from("sprojects").select("data"), db.from("stasks").select("data")]);
  if (p.error || t.error) throw new Error("Não consegui ler os projetos compartilhados.");
  return { projects: (p.data || []).map((r: any) => r.data).filter((x: any) => x && x.id), tasks: (t.data || []).map((r: any) => r.data).filter((x: any) => x && x.id) };
}
async function loadAll() {
  const [me, sh] = await Promise.all([loadPersonal(), loadShared()]);
  const P = L.projList(me.blob, sh.projects);
  const shIds = new Set(sh.projects.map((p: any) => String(p.id)));
  const own = (me.blob.tasks || []).filter((t: any) => t && t.id && !(t.p && shIds.has(t.p)));
  return { me, sh, P, shIds, T: [...own, ...sh.tasks] as L.Task[] };
}

// Escreve o blob pessoal só se ninguém mudou desde a leitura (guarda em "updated").
async function writePersonal(mut: (b: L.Blob) => string) {
  for (let n = 0; n < 4; n++) {
    const { blob, updated } = await loadPersonal();
    L.assertReal(blob);
    const before = blob.tasks.length, beforeP = blob.projects.length;
    const msg = mut(blob);
    if (blob.tasks.length < before || blob.projects.length < beforeP) throw new Error("Mudança recusada: removeria itens. Nada foi alterado.");
    const nu = Math.max(Date.now(), updated + 1);
    blob.updated = nu;
    const { data, error } = await db.from("personal").update({ data: blob, updated: nu, updated_at: new Date().toISOString() }).eq("user_id", UID).eq("updated", updated).select("updated");
    if (error) throw new Error("Não consegui salvar no Foco: " + error.message);
    if (data && data.length === 1) return msg;
    await new Promise((r) => setTimeout(r, 300 + Math.random() * 500));
  }
  throw new Error("O Foco estava sendo editado em outro aparelho ao mesmo tempo. Nada foi alterado; tente de novo.");
}
async function writeSharedTask(t: L.Task) {
  t.mt = Date.now(); t.mb = UID;
  const { error } = await db.from("stasks").upsert({ id: t.id, project_id: t.p || null, data: t, updated_by: UID, updated_at: new Date().toISOString() });
  if (error) throw new Error("Não consegui salvar no projeto compartilhado: " + error.message);
}
async function sharedTask(id: string) {
  const { data, error } = await db.from("stasks").select("data").eq("id", id).maybeSingle();
  if (error) throw new Error("Não consegui ler a tarefa: " + error.message);
  return data ? data.data as L.Task : null;
}

// ---------- ferramentas ----------
const S = (props: Record<string, unknown>, req: string[] = []) => ({ type: "object", properties: props, required: req, additionalProperties: false });
const dia = { type: "string", description: 'Dia: AAAA-MM-DD, "hoje" ou "amanhã" (fuso de Salvador).' };
const urgencia = { type: "integer", minimum: 0, maximum: 3, description: "Urgência: 0 nenhuma, 1 pouco urgente (!), 2 urgente (!!), 3 muito urgente (!!!)." };
const lista = { type: "string", enum: ["entrada", "proxima", "aguardando", "algum_dia"], description: "Lista: entrada (caixa de entrada), proxima (próxima ação), aguardando, algum_dia." };

const TOOLS = [
  { name: "resumo_do_dia", description: "Resumo do Foco para hoje (ou outro dia): tarefas na agenda do dia, atrasadas e prazos que vencem. Bom ponto de partida.", inputSchema: S({ dia }), annotations: { readOnlyHint: true } },
  { name: "listar_tarefas", description: "Lista tarefas do Foco (pessoais e dos projetos compartilhados) com filtros. Cada linha começa com o id entre colchetes, usado pelas outras ferramentas. Sem filtro de projeto, esconde tarefas de projetos pausados ou concluídos.", inputSchema: S({ dia: { ...dia, description: dia.description + " Filtra pela agenda (campo dia planejado)." }, de: { type: "string", description: "Agenda a partir deste dia (AAAA-MM-DD ou hoje)." }, ate: { type: "string", description: "Agenda até este dia." }, projeto: { type: "string", description: "Nome ou id do projeto." }, status: { type: "string", enum: ["abertas", "feitas", "todas"], description: "Padrão: abertas." }, lista, busca: { type: "string", description: "Texto no título ou nas notas." }, atrasadas: { type: "boolean", description: "Só tarefas com prazo ou agenda no passado e ainda abertas." }, limite: { type: "integer", minimum: 1, maximum: 200, description: "Padrão 60." } }), annotations: { readOnlyHint: true } },
  { name: "ver_tarefa", description: "Mostra uma tarefa completa: notas, checklist, datas e projeto.", inputSchema: S({ id: { type: "string" } }, ["id"]), annotations: { readOnlyHint: true } },
  { name: "listar_projetos", description: "Lista os projetos do Foco (pessoais e compartilhados com a equipe), com id, prioridade e quantas tarefas abertas cada um tem.", inputSchema: S({ incluir_concluidos: { type: "boolean", description: "Inclui projetos concluídos. Padrão: não." } }), annotations: { readOnlyHint: true } },
  { name: "criar_tarefa", description: "Cria uma tarefa no Foco. Sem projeto e sem dia, ela vai para a caixa de entrada. Em projeto compartilhado, a equipe vê a tarefa.", inputSchema: S({ titulo: { type: "string" }, projeto: { type: "string", description: "Nome ou id do projeto (opcional)." }, dia: { ...dia, description: "Dia na agenda (opcional)." }, prazo: { ...dia, description: "Prazo final (opcional)." }, urgencia, lista, notas: { type: "string" }, responsavel: { type: "string", description: "Nome do responsável (opcional)." } }, ["titulo"]), annotations: { readOnlyHint: false, destructiveHint: false } },
  { name: "concluir_tarefa", description: "Marca uma tarefa como feita (ou reabre, com reabrir=true).", inputSchema: S({ id: { type: "string" }, reabrir: { type: "boolean" } }, ["id"]), annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true } },
  { name: "atualizar_tarefa", description: 'Muda uma tarefa: título, notas, dia na agenda, prazo, urgência, lista, responsável ou status (a_fazer, fazendo, standby). Para tirar da agenda ou tirar o prazo, mande "" no campo.', inputSchema: S({ id: { type: "string" }, titulo: { type: "string" }, notas: { type: "string", description: "Substitui as notas." }, dia, prazo: dia, urgencia, lista, responsavel: { type: "string" }, status: { type: "string", enum: ["a_fazer", "fazendo", "standby"] } }, ["id"]), annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true } },
];

const txt = (s: string, err = false) => ({ content: [{ type: "text", text: s }], isError: err });

async function call(name: string, a: any): Promise<string> {
  a = a && typeof a === "object" ? a : {};
  if (name === "resumo_do_dia") {
    const { P, T } = await loadAll();
    const d = L.parseDay(a.dia ?? "hoje") || L.today();
    const ag = L.filterTasks(T, P, { dia: d });
    const late = L.filterTasks(T, P, { atrasadas: true }).filter((t) => !ag.includes(t));
    const due = L.filterTasks(T, P, {}).filter((t) => t.due && t.due >= d && t.due <= L.addDays(d, 2) && !ag.includes(t));
    const doneDay = T.filter((t) => t.c === "done" && t.pl === d).length;
    const sec = (h: string, X: L.Task[]) => `${h} (${X.length})\n` + (X.length ? X.slice(0, 40).map((t) => "- " + L.fmtTask(t, P)).join("\n") : "- nada");
    return [`Foco · ${d}${d === L.today() ? " (hoje)" : ""} · ${doneDay} feitas na agenda do dia`, sec("Na agenda", ag), sec("Atrasadas", late), sec("Prazos até " + L.addDays(d, 2), due)].join("\n\n");
  }
  if (name === "listar_tarefas") {
    const { P, T } = await loadAll();
    const X = L.filterTasks(T, P, a);
    const lim = Math.min(200, Math.max(1, +a.limite || 60));
    return X.length ? `${X.length} tarefa(s)${X.length > lim ? `, mostrando ${lim}` : ""}:\n` + X.slice(0, lim).map((t) => "- " + L.fmtTask(t, P)).join("\n") : "Nenhuma tarefa com esses filtros.";
  }
  if (name === "ver_tarefa") {
    const { P, T } = await loadAll();
    const t = T.find((x) => x.id === String(a.id || ""));
    if (!t) throw new Error("Tarefa não encontrada. Use listar_tarefas para ver os ids.");
    const out = [L.fmtTask(t, P)];
    if (t.n) out.push("Notas:\n" + t.n);
    if (Array.isArray(t.cl) && t.cl.length) out.push("Checklist:\n" + t.cl.map((x: any) => `- [${x.d ? "x" : " "}] ${x.t}`).join("\n"));
    if (Array.isArray(t.lk) && t.lk.length) out.push("Links:\n" + t.lk.map((x: any) => `- ${x.n || x.u}: ${x.u}`).join("\n"));
    out.push(`Criada em ${new Date(+t.cr || 0).toISOString().slice(0, 10)}${t.dn ? `, feita em ${new Date(+t.dn).toISOString().slice(0, 10)}` : ""}`);
    return out.join("\n\n");
  }
  if (name === "listar_projetos") {
    const { P, T } = await loadAll();
    const X = P.filter((p) => a.incluir_concluidos || !p.done).sort((x, y) => +x.done - +y.done || +x.paused - +y.paused || y.pr - x.pr || x.name.localeCompare(y.name));
    if (!X.length) return "Nenhum projeto.";
    return X.map((p) => { const open = T.filter((t) => t.p === p.id && t.c !== "done").length; return `- [${p.id}] ${p.name}${p.shared ? " · compartilhado" : " · pessoal"}${p.pr ? " · prioridade " + "!".repeat(p.pr) : ""}${p.paused ? " · PAUSADO" : ""}${p.done ? " · CONCLUÍDO" : ""} · ${open} aberta(s)${p.outcome ? " · resultado: " + p.outcome : ""}`; }).join("\n");
  }
  if (name === "criar_tarefa") {
    const { P, T } = await loadAll();
    const pj = a.projeto ? L.findProject(P, a.projeto) : null;
    if (pj && pj.done) throw new Error(`O projeto ${pj.name} está concluído. Reabra no app ou escolha outro.`);
    if (pj && pj.shared) {
      const t = L.makeTask(a, pj.id, T.filter((x) => x.p === pj.id));
      await writeSharedTask(t);
      return "Criada no projeto compartilhado:\n- " + L.fmtTask(t, P);
    }
    let made: L.Task | null = null;
    await writePersonal((b) => { const t = L.makeTask(a, pj ? pj.id : null, b.tasks); b.tasks.push(t); made = t; return ""; });
    return "Criada:\n- " + L.fmtTask(made!, P);
  }
  if (name === "concluir_tarefa" || name === "atualizar_tarefa") {
    const id = String(a.id || "");
    const { P, shIds } = await loadAll();
    const apply = (t: L.Task, T: L.Task[]) => name === "concluir_tarefa" ? (L.setDone(t, !a.reabrir, T), [a.reabrir ? "reaberta" : "concluída"]) : L.applyPatch(t, a, T);
    const st = await sharedTask(id);
    if (st && st.p && shIds.has(st.p)) {
      const { data } = await db.from("stasks").select("data").eq("project_id", st.p);
      const ch = apply(st, (data || []).map((r: any) => r.data).filter((x: any) => x && x.id !== st.id));
      await writeSharedTask(st);
      return `Pronto (${ch.join(", ")}):\n- ` + L.fmtTask(st, P);
    }
    let res: L.Task | null = null, ch: string[] = [];
    await writePersonal((b) => { const t = b.tasks.find((x: any) => x && x.id === id); if (!t) throw new Error("Tarefa não encontrada. Use listar_tarefas para ver os ids."); ch = apply(t, b.tasks); res = t; return ""; });
    return `Pronto (${ch.join(", ")}):\n- ` + L.fmtTask(res!, P);
  }
  throw new Error("Ferramenta desconhecida: " + name);
}

// ---------- protocolo ----------
const json = (b: unknown, s = 200, h: Record<string, string> = {}) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json", ...h } });
const nf = () => new Response("Not found", { status: 404, headers: cors });

async function rpc(m: any): Promise<any | null> {
  const id = m && "id" in m ? m.id : undefined;
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id, result });
  const err = (code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
  if (!m || m.jsonrpc !== "2.0" || typeof m.method !== "string") return err(-32600, "Invalid Request");
  if (id === undefined) return null; // notificação
  switch (m.method) {
    case "initialize": {
      const v = m.params && VERSIONS.includes(m.params.protocolVersion) ? m.params.protocolVersion : VERSIONS[0];
      return ok({ protocolVersion: v, capabilities: { tools: { listChanged: false } }, serverInfo: { name: "foco", title: "Foco", version: "1.0.0" }, instructions: "Foco é o app de organização do Filipe (tarefas, agenda, projetos). Datas no fuso de Salvador. Comece com resumo_do_dia ou listar_tarefas; use os ids entre colchetes para mudar uma tarefa. Não há como apagar tarefas por aqui." });
    }
    case "ping": return ok({});
    case "tools/list": return ok({ tools: TOOLS });
    case "tools/call": {
      const name = m.params && m.params.name;
      if (!TOOLS.some((t) => t.name === name)) return err(-32602, "Unknown tool: " + name);
      try { return ok(txt(await call(name, m.params.arguments))); } catch (e) { return ok(txt(String((e as Error)?.message || e), true)); }
    }
    case "resources/list": return ok({ resources: [] });
    case "prompts/list": return ok({ prompts: [] });
    default: return err(-32601, "Method not found");
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  const seg = new globalThis.URL(req.url).pathname.split("/").filter(Boolean);
  const i = seg.indexOf("foco-mcp");
  const key = i >= 0 ? seg[i + 1] || "" : "";
  // Sem a chave certa, responde como se nada existisse (e não pede login).
  if (!key || !eq(await sha256(key), KEY_SHA256) || seg.length > i + 2) return nf();
  if (req.method === "GET") return new Response("Method not allowed", { status: 405, headers: { ...cors, Allow: "POST" } });
  if (req.method === "DELETE") return new Response(null, { status: 405, headers: cors });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: cors });
  let body: any;
  try { body = await req.json(); } catch { return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400); }
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map(rpc))).filter(Boolean);
    return out.length ? json(out) : new Response(null, { status: 202, headers: cors });
  }
  const r = await rpc(body);
  return r ? json(r) : new Response(null, { status: 202, headers: cors });
});
