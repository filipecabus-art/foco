// Foco MCP: regras puras sobre os dados do Foco (sem rede), para testar sem tocar no banco.
// Os campos seguem o index.html do Foco (norm/mk/setCol).

export type Task = Record<string, any>;
export type Blob = Record<string, any>;

export const COLN: Record<string, string> = { todo: "A fazer", doing: "Fazendo", hold: "Standby", done: "Feito" };
export const GLN: Record<string, string> = { in: "Caixa de entrada", next: "Próxima ação", wait: "Aguardando", some: "Algum dia" };
export const URN = ["sem urgência", "pouco urgente (!)", "urgente (!!)", "muito urgente (!!!)"];
const LIST_IN: Record<string, string> = { entrada: "in", proxima: "next", aguardando: "wait", algum_dia: "some" };
const COL_IN: Record<string, string> = { a_fazer: "todo", fazendo: "doing", standby: "hold" };

export const okD = (x: unknown) => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) && !isNaN(Date.parse(x + "T12:00:00Z"));
export const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);

// Dia de hoje no fuso do Filipe (America/Bahia, UTC-3, sem horário de verão)
export function today(now = Date.now()): string { return new Date(now - 3 * 3600e3).toISOString().slice(0, 10); }
export function addDays(d: string, n: number): string { const t = new Date(d + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }

// Aceita "hoje", "amanha", "ontem" ou AAAA-MM-DD; "" ou "nenhum" limpa.
export function parseDay(x: unknown, now = Date.now()): string | null | undefined {
  if (x === undefined || x === null) return undefined;
  const s = String(x).trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (s === "" || s === "nenhum" || s === "limpar" || s === "sem") return null;
  const t = today(now);
  if (s === "hoje") return t;
  if (s === "amanha") return addDays(t, 1);
  if (s === "ontem") return addDays(t, -1);
  if (okD(s)) return s;
  throw new Error(`Data inválida: "${x}". Use AAAA-MM-DD, "hoje" ou "amanhã".`);
}

export function isDemo(x: Blob): boolean {
  return !!x && ((Array.isArray(x.projects) && x.projects.some((p: any) => p && ((p.id === "p1" && p.name === "Lançar site pessoal") || (p.id === "p2" && p.name === "Viagem de fim de ano") || (p.id === "p3" && p.name === "Inglês fluente")))) ||
    (Array.isArray(x.goals) && x.goals.some((g: any) => g && g.id === "g1" && g.t === "Colocar o site pessoal no ar")));
}

// Confere que o blob é o de verdade antes de qualquer escrita.
export function assertReal(b: Blob) {
  if (!b || typeof b !== "object" || !Array.isArray(b.tasks) || !Array.isArray(b.projects)) throw new Error("Os dados do Foco vieram num formato inesperado. Nada foi alterado.");
  if (b.sample || isDemo(b)) throw new Error("Os dados do Foco no servidor parecem ser os de exemplo. Nada foi alterado.");
  if (b.tasks.length === 0 && b.projects.length === 0) throw new Error("Os dados do Foco no servidor estão vazios. Nada foi alterado.");
}

export type Proj = { id: string; name: string; shared: boolean; done: boolean; paused: boolean; pr: number; outcome: string };

export function projList(b: Blob, shared: any[]): Proj[] {
  const P: Proj[] = [];
  for (const p of (b.projects || [])) if (p && p.id && !p.sh) P.push({ id: String(p.id), name: String(p.name || "Projeto"), shared: false, done: !!p.dn, paused: !!p.pz, pr: +p.pr || 0, outcome: String(p.outcome || "") });
  for (const p of shared) if (p && p.id) P.push({ id: String(p.id), name: String(p.name || "Projeto"), shared: true, done: !!p.dn, paused: !!p.pz, pr: +p.pr || 0, outcome: String(p.outcome || "") });
  return P;
}

export function findProject(P: Proj[], q: unknown): Proj {
  const s = String(q || "").trim();
  if (!s) throw new Error("Informe o projeto.");
  const byId = P.find((p) => p.id === s);
  if (byId) return byId;
  const n = (x: string) => x.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const exact = P.filter((p) => n(p.name) === n(s));
  if (exact.length === 1) return exact[0];
  const part = P.filter((p) => n(p.name).includes(n(s)) && !p.done);
  if (part.length === 1) return part[0];
  if (part.length > 1 || exact.length > 1) throw new Error(`Mais de um projeto combina com "${s}": ${(exact.length ? exact : part).map((p) => `${p.name} [${p.id}]`).join("; ")}. Use o id.`);
  throw new Error(`Projeto "${s}" não encontrado. Use listar_projetos para ver os nomes.`);
}

export function status(t: Task): string { return t.c === "done" ? "done" : t.g === "wait" ? "wait" : (t.c || "todo"); }

export function fmtTask(t: Task, P: Proj[]): string {
  const p = t.p ? P.find((x) => x.id === t.p) : null;
  const bits = [`[${t.id}] ${t.t || "(sem título)"}`];
  bits.push(t.c === "done" ? "FEITA" : (COLN[t.c] || "A fazer"));
  if (p) bits.push(`projeto: ${p.name}${p.shared ? " (compartilhado)" : ""}`);
  bits.push(`lista: ${GLN[t.g] || "Próxima ação"}`);
  if (t.pl) bits.push(`agenda: ${t.pl}`);
  if (t.due) bits.push(`prazo: ${t.due}`);
  if (+t.ur) bits.push(URN[+t.ur]);
  if (t.rp) bits.push(`responsável: ${t.rp}`);
  if (t.who && t.g === "wait") bits.push(`aguardando: ${t.who}`);
  if (Array.isArray(t.cl) && t.cl.length) bits.push(`checklist ${t.cl.filter((x: any) => x && x.d).length}/${t.cl.length}`);
  return bits.join(" · ");
}

export type Filter = { dia?: string; de?: string; ate?: string; projeto?: string; status?: string; lista?: string; busca?: string; atrasadas?: boolean; limite?: number };

export function filterTasks(T: Task[], P: Proj[], f: Filter, now = Date.now()): Task[] {
  const td = today(now);
  const st = String(f.status || "abertas");
  const dia = f.dia !== undefined && f.dia !== "" ? parseDay(f.dia, now) : undefined;
  const de = f.de ? parseDay(f.de, now) : undefined, ate = f.ate ? parseDay(f.ate, now) : undefined;
  const pj = f.projeto ? findProject(P, f.projeto) : null;
  const gl = f.lista ? LIST_IN[String(f.lista)] : undefined;
  if (f.lista && !gl) throw new Error("lista deve ser entrada, proxima, aguardando ou algum_dia.");
  const q = String(f.busca || "").toLowerCase().trim();
  const hidden = new Set(P.filter((p) => p.paused || p.done).map((p) => p.id));
  const L = T.filter((t) => {
    if (!t || !t.id) return false;
    if (st === "abertas" && t.c === "done") return false;
    if (st === "feitas" && t.c !== "done") return false;
    if (dia !== undefined && (t.pl || null) !== dia) return false;
    if (de && !(t.pl && t.pl >= de)) return false;
    if (ate && !(t.pl && t.pl <= ate)) return false;
    if (pj && t.p !== pj.id) return false;
    if (!pj && !f.busca && t.p && hidden.has(t.p) && st !== "feitas") return false;
    if (gl && t.g !== gl) return false;
    if (f.atrasadas && !(t.c !== "done" && ((t.due && t.due < td) || (t.pl && t.pl < td)))) return false;
    if (q && !`${t.t} ${t.n || ""} ${t.rp || ""} ${t.who || ""}`.toLowerCase().includes(q)) return false;
    return true;
  });
  L.sort((a, b) => (a.c === "done" ? 1 : 0) - (b.c === "done" ? 1 : 0) || (+b.ur || 0) - (+a.ur || 0) || String(a.pl || "9").localeCompare(String(b.pl || "9")) || (+a.ao || 0) - (+b.ao || 0) || (+a.o || 0) - (+b.o || 0));
  return L;
}

// ---- mudanças (iguais às do app) ----
export function topO(T: Task[], c: string) { return Math.min(0, ...T.filter((t) => t.c === c).map((t) => +t.o || 0)) - 1; }
function endAo(T: Task[], day: string) { return Math.max(0, ...T.filter((t) => t.pl === day).map((t) => +t.ao || 0)) + 1; }

export function setDone(t: Task, done: boolean, T: Task[], now = Date.now()) {
  const was = t.c === "done";
  if (done) { t.c = "done"; if (!was) t.dn = now; if (t.g === "in" || t.g === "some") t.g = "next"; }
  else { t.c = "todo"; t.dn = 0; if (t.g === "in") t.g = "next"; }
  t.o = topO(T.filter((x) => x !== t), t.c);
}

export type NewTask = { titulo: string; notas?: string; dia?: string; prazo?: string; urgencia?: number; lista?: string; responsavel?: string };

export function makeTask(a: NewTask, projId: string | null, T: Task[], now = Date.now()): Task {
  const t = String(a.titulo || "").trim().slice(0, 300);
  if (!t) throw new Error("Informe o título da tarefa.");
  const pl = parseDay(a.dia, now) || "";
  const due = parseDay(a.prazo, now) || "";
  let g = a.lista ? LIST_IN[String(a.lista)] : (projId || pl ? "next" : "in");
  if (!g) throw new Error("lista deve ser entrada, proxima, aguardando ou algum_dia.");
  const ur = urg(a.urgencia);
  return { id: uid(), t, n: String(a.notas || "").slice(0, 20000), p: projId, g, c: "todo", u: null, i: null, ur: ur ?? 0, ctx: "", st: "", lk: [], cm: [], fl: [], due, who: "", rp: String(a.responsavel || "").trim().slice(0, 80), cl: [], pl, gl: "", ao: pl ? endAo(T, pl) : 0, o: topO(T, "todo"), cr: now, dn: 0 };
}

function urg(x: unknown): number | undefined {
  if (x === undefined || x === null || x === "") return undefined;
  const n = Math.round(Number(x));
  if (!(n >= 0 && n <= 3)) throw new Error("urgencia vai de 0 (nenhuma) a 3 (muito urgente).");
  return n;
}

export type Patch = { titulo?: string; notas?: string; dia?: string; prazo?: string; urgencia?: number; status?: string; lista?: string; responsavel?: string };

export function applyPatch(t: Task, a: Patch, T: Task[], now = Date.now()): string[] {
  const ch: string[] = [];
  if (a.titulo !== undefined) { const v = String(a.titulo).trim().slice(0, 300); if (!v) throw new Error("O título não pode ficar vazio."); t.t = v; ch.push("título"); }
  if (a.notas !== undefined) { t.n = String(a.notas).slice(0, 20000); ch.push("notas"); }
  if (a.dia !== undefined) { const v = parseDay(a.dia, now) || ""; if (v !== t.pl) { t.pl = v; t.ao = v ? endAo(T.filter((x) => x !== t), v) : 0; if (v && (t.g === "in" || t.g === "some")) t.g = "next"; } ch.push(v ? `agenda ${v}` : "tirada da agenda"); }
  if (a.prazo !== undefined) { const v = parseDay(a.prazo, now) || ""; t.due = v; ch.push(v ? `prazo ${v}` : "sem prazo"); }
  const u = urg(a.urgencia); if (u !== undefined) { t.ur = u; ch.push(URN[u]); }
  if (a.responsavel !== undefined) { t.rp = String(a.responsavel).trim().slice(0, 80); ch.push("responsável"); }
  if (a.lista !== undefined) { const g = LIST_IN[String(a.lista)]; if (!g) throw new Error("lista deve ser entrada, proxima, aguardando ou algum_dia."); t.g = g; if (g === "wait" && (t.c === "done" || t.c === "hold")) { t.c = "todo"; t.dn = 0; } ch.push(`lista ${GLN[g]}`); }
  if (a.status !== undefined) { const c = COL_IN[String(a.status)]; if (!c) throw new Error("status deve ser a_fazer, fazendo ou standby (para concluir use concluir_tarefa)."); if (t.g === "wait") t.g = "next"; t.c = c; t.dn = 0; if (t.g === "in") t.g = "next"; t.o = topO(T.filter((x) => x !== t), c); ch.push(COLN[c]); }
  if (!ch.length) throw new Error("Nada para mudar: informe ao menos um campo.");
  return ch;
}
